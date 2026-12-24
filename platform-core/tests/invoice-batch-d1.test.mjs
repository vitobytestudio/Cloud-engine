import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import {
  listD1CompactInvoices, listD1InventoryLedger, recordD1InvoiceBatch, summarizeD1CompactInvoices,
  trendD1CompactInvoices, voidD1CompactInvoice,
} from '../database/invoice-batch-d1.js';
import { D1InvoiceBatchError } from '../database/invoice-batch-d1.js';

class Statement {
  constructor(db, sql, values = []) { this.db = db; this.sql = sql; this.values = values; }
  bind(...values) { return new Statement(this.db, this.sql, values); }
  first() { return this.db.prepare(this.sql).get(...this.values) ?? null; }
  all() { return { results: this.db.prepare(this.sql).all(...this.values) }; }
  run() { const result = this.db.prepare(this.sql).run(...this.values); return { meta: { changes: Number(result.changes) } }; }
}
class D1 {
  constructor(sqlite) { this.sqlite = sqlite; }
  prepare(sql) { return new Statement(this.sqlite, sql); }
  batch(statements) {
    this.sqlite.exec('BEGIN');
    try {
      const result = statements.map(statement => statement.run());
      this.lastBatchWriteRows = result.reduce((sum, row) => sum + Number(row?.meta?.changes || 0), 0);
      this.sqlite.exec('COMMIT');
      return result;
    } catch (error) {
      this.sqlite.exec('ROLLBACK');
      throw error;
    }
  }
}

const schema = await readFile(new URL('../database/tenant-shard.sql', import.meta.url), 'utf8');
const tenantId = 'tenant_alpha_0001';
const actorId = 'merchant_user_0001';
const occurrence = '2026-11-29T12:00:00.000Z';
const invoice = (invoiceId, type = 'sale') => ({
  invoiceId, type, occurredAt: occurrence, customerType: 'retail', supplierName: type === 'purchase' ? 'Supplier' : undefined,
  items: [
    { productId: 'product_0001', quantity: 2, unitPriceMinor: 300 },
    { productId: 'product_0002', quantity: 1, unitPriceMinor: 500 },
  ],
});
const input = (baseRevision, suffix, invoices) => ({
  baseRevision, batchId: `batch_${suffix}_0001`, requestId: `request_${suffix}_00000001`, invoices,
});

test('D1 compact invoice batches commit atomically, acknowledge exact retries, and support reports and returns', async () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  sqlite.exec(schema);
  const db = new D1(sqlite);
  sqlite.prepare('INSERT INTO tenant_state (tenant_id) VALUES (?)').run(tenantId);
  sqlite.prepare(`INSERT INTO products (tenant_id, product_id, name, retail_price_minor, cost_price_minor, stock_on_hand)
    VALUES (?, ?, ?, 500, 100, ?), (?, ?, ?, 600, 200, ?), (?, ?, ?, 700, NULL, ?)`)
    .run(tenantId, 'product_0001', 'One', 8, tenantId, 'product_0002', 'Two', 4,
      tenantId, 'product_0003', 'Three', 1);

  try {
    const batch = input(0, 'firstbatch', [invoice('sale_00000001')]);
    const committed = await recordD1InvoiceBatch(db, tenantId, actorId, batch);
    assert.deepEqual(committed, { duplicate: false, revision: 1, invoiceIds: ['sale_00000001'] });
    assert.equal(db.lastBatchWriteRows, 4,
      'one two-line sale updates the revision/fence row, two product rows, and one compact payload; no legacy header, line, movement, audit, or guard row is written');
    assert.match(sqlite.prepare('SELECT batch_write_token FROM tenant_state WHERE tenant_id = ?').get(tenantId).batch_write_token, /^[0-9a-f-]{36}$/u);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM tenant_batch_write_guards WHERE tenant_id = ?').get(tenantId).n, 0);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM tenant_invoice_batches WHERE tenant_id = ?').get(tenantId).n, 1);
    assert.equal(sqlite.prepare('SELECT invoice_number FROM tenant_invoice_numbers WHERE tenant_id = ? AND invoice_id = ?')
      .get(tenantId, 'sale_00000001').invoice_number, '001/2026',
    'the first compact sale receives a tenant-wide annual invoice number');
    assert.equal((await listD1CompactInvoices(db, tenantId))[0].invoice_number, '001/2026',
      'invoice list responses expose the assigned number without changing the internal ID');
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM sales WHERE tenant_id = ?').get(tenantId).n, 0,
      'new invoice headers are not duplicated into legacy normalized tables');
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM sale_items WHERE tenant_id = ?').get(tenantId).n, 0,
      'new invoice lines are compacted into the batch payload');
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM inventory_movements WHERE tenant_id = ?').get(tenantId).n, 0,
      'compact batch details replace per-line D1 movement rows');
    assert.equal((await listD1InventoryLedger(db, tenantId)).length, 2,
      'the logical inventory ledger reconstructs each compact invoice line');
    assert.equal(sqlite.prepare('SELECT stock_on_hand FROM products WHERE tenant_id = ? AND product_id = ?').get(tenantId, 'product_0001').stock_on_hand, 6);

    const retried = await recordD1InvoiceBatch(db, tenantId, actorId, batch);
    assert.equal(retried.duplicate, true);
    assert.equal(retried.revision, 1);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM inventory_movements WHERE tenant_id = ?').get(tenantId).n, 0,
      'retries do not create duplicate physical ledger rows');
    assert.equal((await listD1InventoryLedger(db, tenantId)).length, 2);

    await assert.rejects(recordD1InvoiceBatch(db, tenantId, actorId,
      input(0, 'stalebatch', [invoice('sale_00000002')])), error => error instanceof D1InvoiceBatchError && error.code === 'revision_conflict');
    const summary = await summarizeD1CompactInvoices(db, tenantId);
    assert.equal(summary.completed_sales, 1);
    assert.equal(summary.sales_total_minor, 1100);
    const trend = await trendD1CompactInvoices(db, tenantId, {
      key: "date(s.occurred_at, '+1 hour')", start: "date('2026-11-28')", end: "date('2026-11-30')",
    });
    assert.equal(trend.length, 1);
    assert.equal(Number(trend[0].sales_count), 1);
    assert.equal(Number(trend[0].total_minor), 1100);
    assert.equal(Number(trend[0].profit_minor), 700, 'compact sales preserve gross profit from each line’s recorded unit cost');
    assert.equal(Number(trend[0].missing_cost_count), 0, 'a complete cost snapshot is marked as calculable');
    const oversell = invoice('sale_00000002');
    oversell.items[0].quantity = 100;
    await assert.rejects(recordD1InvoiceBatch(db, tenantId, actorId,
      input(1, 'oversellbatch', [oversell])), error => error instanceof D1InvoiceBatchError && error.code === 'stock_conflict');
    assert.equal(sqlite.prepare('SELECT revision FROM tenant_state WHERE tenant_id = ?').get(tenantId).revision, 1,
      'rejected batches leave the tenant revision unchanged');

    await voidD1CompactInvoice(db, tenantId, actorId, 'audit_return_0001', 'return_request_000001', 'sale', 'sale_00000001');
    assert.equal(sqlite.prepare('SELECT stock_on_hand FROM products WHERE tenant_id = ? AND product_id = ?').get(tenantId, 'product_0001').stock_on_hand, 8);
    assert.equal((await summarizeD1CompactInvoices(db, tenantId)).completed_sales, 0);
    assert.equal((await listD1CompactInvoices(db, tenantId))[0].status, 'voided');
    const returnedLedger = await listD1InventoryLedger(db, tenantId);
    assert.equal(returnedLedger.length, 4, 'compact returns reconstruct opposing ledger entries without per-line writes');
    assert.equal(returnedLedger.filter(movement => movement.reason === 'return').length, 2);

    const purchase = invoice('purchase_000001', 'purchase');
    purchase.items[0].quantity = 4;
    purchase.items[0].unitPriceMinor = 250;
    const purchaseResult = await recordD1InvoiceBatch(db, tenantId, actorId, input(2, 'purchaseone', [purchase]));
    assert.equal(purchaseResult.revision, 3);
    assert.equal(sqlite.prepare('SELECT invoice_number FROM tenant_invoice_numbers WHERE tenant_id = ? AND invoice_id = ?')
      .get(tenantId, 'purchase_000001').invoice_number, '002/2026',
    'compact purchases share the sales sequence for the invoice year');
    const purchasedProduct = sqlite.prepare('SELECT stock_on_hand, cost_price_minor FROM products WHERE tenant_id = ? AND product_id = ?')
      .get(tenantId, 'product_0001');
    assert.equal(purchasedProduct.stock_on_hand, 12);
    assert.equal(purchasedProduct.cost_price_minor, 250);
    assert.equal((await summarizeD1CompactInvoices(db, tenantId)).completed_purchases, 1);

    const balancedSale = { ...invoice('balanced_sale_0001', 'sale'), items: [
      { productId: 'product_0001', quantity: 1, unitPriceMinor: 300 },
    ] };
    const balancedPurchase = { ...invoice('balanced_purchase_01', 'purchase'), items: [
      { productId: 'product_0001', quantity: 1, unitPriceMinor: 250 },
    ] };
    const balanced = await recordD1InvoiceBatch(db, tenantId, actorId,
      input(3, 'balancedbatch', [balancedSale, balancedPurchase]));
    assert.equal(balanced.revision, 4);
    assert.equal(db.lastBatchWriteRows, 2,
      'a net-zero stock and unchanged-cost batch needs only one revision/fence row and one compact batch row');
    assert.equal(sqlite.prepare('SELECT stock_on_hand FROM products WHERE tenant_id = ? AND product_id = ?')
      .get(tenantId, 'product_0001').stock_on_hand, 12);

    const zeroCostPurchase = { ...invoice('purchase_zero_cost_0001', 'purchase'), items: [
      { productId: 'product_0003', quantity: 1, unitPriceMinor: 0 },
    ] };
    await recordD1InvoiceBatch(db, tenantId, actorId, input(4, 'zerocostbatch', [zeroCostPurchase]));
    assert.equal(db.lastBatchWriteRows, 3, 'a null-to-zero purchase cost is a real product change even if its numeric coercion is zero');
    const zeroCostProduct = sqlite.prepare('SELECT stock_on_hand, cost_price_minor FROM products WHERE tenant_id = ? AND product_id = ?')
      .get(tenantId, 'product_0003');
    assert.equal(zeroCostProduct.stock_on_hand, 2);
    assert.equal(zeroCostProduct.cost_price_minor, 0);

    const repeatedProductSale = { ...invoice('repeated_sale_0001'), items: [
      { productId: 'product_0003', quantity: 1, unitPriceMinor: 100 },
    ] };
    const repeatedProductPurchase = { ...invoice('repeated_purchase_01', 'purchase'), items: [
      { productId: 'product_0003', quantity: 2, unitPriceMinor: 50 },
    ] };
    const repeated = await recordD1InvoiceBatch(db, tenantId, actorId,
      input(5, 'repeatedproduct', [repeatedProductSale, repeatedProductPurchase]));
    assert.equal(repeated.revision, 6);
    assert.equal(db.lastBatchWriteRows, 3,
      'repeated product lines across invoices aggregate to exactly one changed product row');
    assert.equal(sqlite.prepare('SELECT stock_on_hand, cost_price_minor FROM products WHERE tenant_id = ? AND product_id = ?')
      .get(tenantId, 'product_0003').stock_on_hand, 3);
  } finally {
    sqlite.close();
  }
});

test('recordD1InvoiceBatch accepts 50/100-invoice sync batches and preserves conflict, void and return stock semantics', async () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  sqlite.exec(schema);
  const db = new D1(sqlite);
  sqlite.prepare('INSERT INTO tenant_state (tenant_id) VALUES (?)').run(tenantId);
  sqlite.prepare(`INSERT INTO products (tenant_id, product_id, name, retail_price_minor, cost_price_minor, stock_on_hand)
    VALUES (?, 'product_0001', 'One', 500, 100, 1000), (?, 'product_0002', 'Two', 500, 100, 1000),
      (?, 'product_0003', 'Three', 500, 100, 1000)`).run(tenantId, tenantId, tenantId);
  const makeInvoices = (count, prefix) => Array.from({ length: count }, (_, index) => {
    const type = index % 2 === 0 ? 'sale' : 'purchase';
    return { invoiceId: `${prefix}_${String(index + 1).padStart(8, '0')}`, type,
      occurredAt: occurrence, customerType: 'retail', supplierName: type === 'purchase' ? 'Supplier' : undefined,
      items: ['product_0001', 'product_0002', 'product_0003'].map(productId => ({
        productId, quantity: 1, unitPriceMinor: 100,
      })) };
  });
  try {
    for (const [size, suffix, revision] of [[50, 'syncbatch50', 0], [100, 'syncbatch100', 1]]) {
      const invoices = makeInvoices(size, `sync_${suffix}`);
      const result = await recordD1InvoiceBatch(db, tenantId, actorId,
        input(revision, suffix, invoices));
      assert.equal(result.revision, revision + 1);
      assert.equal(sqlite.prepare('SELECT invoice_count FROM tenant_invoice_batches WHERE tenant_id=? AND batch_id=?')
        .get(tenantId, `batch_${suffix}_0001`).invoice_count, size);
    }
    await assert.rejects(recordD1InvoiceBatch(db, tenantId, actorId,
      input(0, 'stalelargebatch', makeInvoices(50, 'stale_sync'))),
    error => error instanceof D1InvoiceBatchError && error.code === 'revision_conflict');

    await voidD1CompactInvoice(db, tenantId, actorId, 'audit_return_large_0001', 'return_large_request_0001',
      'sale', 'sync_syncbatch50_00000001');
    assert.equal(sqlite.prepare('SELECT stock_on_hand FROM products WHERE tenant_id=? AND product_id=?')
      .get(tenantId, 'product_0001').stock_on_hand, 1001);
    await voidD1CompactInvoice(db, tenantId, actorId, 'audit_void_large_0001', 'void_large_request_000001',
      'purchase', 'sync_syncbatch50_00000002');
    assert.equal(sqlite.prepare('SELECT stock_on_hand FROM products WHERE tenant_id=? AND product_id=?')
      .get(tenantId, 'product_0001').stock_on_hand, 1000);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM tenant_invoice_voids WHERE tenant_id=?').get(tenantId).count, 2);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM sales WHERE tenant_id=?').get(tenantId).count, 0);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM purchases WHERE tenant_id=?').get(tenantId).count, 0);
  } finally {
    sqlite.close();
  }
});
