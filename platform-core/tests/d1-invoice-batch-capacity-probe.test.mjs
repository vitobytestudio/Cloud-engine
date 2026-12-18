import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { buildInvoiceBatchProbeSql } from '../scripts/invoice-batch-capacity-probe-sql.mjs';

const schema = await readFile(new URL('../database/tenant-shard.sql', import.meta.url), 'utf8');
test('managed-D1 probe SQL atomically stores a compact batch and skips 18 net-zero product updates', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('PRAGMA foreign_keys = ON');
    db.exec(schema);
    db.prepare('INSERT INTO tenant_state (tenant_id) VALUES (?)').run('capacity-tenant-0001');
    const insertProduct = db.prepare(`INSERT INTO products
      (tenant_id, product_id, name, retail_price_minor, cost_price_minor, stock_on_hand)
      VALUES (?, ?, ?, 1000, 500, 100000)`);
    for (let index = 1; index <= 40; index += 1) {
      const productId = `product-${String(index).padStart(2, '0')}`;
      insertProduct.run('capacity-tenant-0001', productId, `Synthetic product ${index}`);
    }

    const batch = buildInvoiceBatchProbeSql({ tenantId: 'capacity-tenant-0001', batchNo: 1, baseRevision: 0 });
    assert.equal(batch.invoiceCount, 20);
    assert.equal(batch.saleCount, 10);
    assert.equal(batch.purchaseCount, 10);
    assert.equal(batch.lineCount, 60);
    assert.equal(batch.distinctProductCount, 32);
    assert.equal(batch.productRowsUpdated, 14);
    assert.equal(batch.noOpProductRowsSkipped, 18);
    assert.ok(batch.payloadBytes < 1_000_000);
    const statementChanges = batch.sql.split(';').map(statement => statement.trim()).filter(Boolean)
      .map(statement => Number(db.prepare(statement).run().changes));
    assert.deepEqual(statementChanges, [1, 14, 1]);

    assert.equal(db.prepare('SELECT revision FROM tenant_state WHERE tenant_id = ?').get('capacity-tenant-0001').revision, 1);
    assert.equal(db.prepare('SELECT batch_write_token FROM tenant_state WHERE tenant_id = ?').get('capacity-tenant-0001').batch_write_token, 'capacity-write-00000001');
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM tenant_batch_write_guards WHERE tenant_id = ?').get('capacity-tenant-0001').count, 0,
      'the revision row carries the batch fence without a redundant guard-table write');
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM tenant_invoice_batches WHERE tenant_id = ?').get('capacity-tenant-0001').count, 1);
    assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM products WHERE tenant_id = ? AND stock_on_hand != 100000`)
      .get('capacity-tenant-0001').count, 14);
    assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM json_each(
      (SELECT payload_json FROM tenant_invoice_batches WHERE tenant_id = ?), '$.invoices')`)
      .get('capacity-tenant-0001').count, 20);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM sales').get().count, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM inventory_movements').get().count, 0);
  } finally { db.close(); }
});
