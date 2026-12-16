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
    VALUES (?, ?, ?, 500, 100, ?), (?, ?, ?, 600, 200, ?)`)
    .run(tenantId, 'product_0001', 'One', 8, tenantId, 'product_0002', 'Two', 4);

  try {
    const batch = input(0, 'firstbatch', [invoice('sale_00000001')]);
    const committed = await recordD1InvoiceBatch(db, tenantId, actorId, batch);
    assert.deepEqual(committed, { duplicate: false, revision: 1, invoiceIds: ['sale_00000001'] });
    assert.equal(db.lastBatchWriteRows, 5,
      'one two-line sale updates tenant revision, guard, two product rows, and one compact payload; the old path wrote nine changed rows including header, lines, movements, and audit');
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM tenant_invoice_batches WHERE tenant_id = ?').get(tenantId).n, 1);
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
    const purchasedProduct = sqlite.prepare('SELECT stock_on_hand, cost_price_minor FROM products WHERE tenant_id = ? AND product_id = ?')
      .get(tenantId, 'product_0001');
    assert.equal(purchasedProduct.stock_on_hand, 12);
    assert.equal(purchasedProduct.cost_price_minor, 250);
    assert.equal((await summarizeD1CompactInvoices(db, tenantId)).completed_purchases, 1);
  } finally {
    sqlite.close();
  }
});
