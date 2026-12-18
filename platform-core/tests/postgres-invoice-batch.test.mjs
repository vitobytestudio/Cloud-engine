import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { recordPostgresInvoiceBatch, PostgresInvoiceBatchError, voidPostgresCompactInvoice } from '../database/postgres/invoice-batch-repository.js';
import { createTenantProduct, ensureTenantState, loadTenantSalesTrend, loadTenantWorkspace, recordTenantInvoiceAction } from '../database/postgres/tenant-repository.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baseline = await readFile(path.join(root, 'database/postgres/migrations/0001_tenant_data.sql'), 'utf8');
const runtimeRole = await readFile(path.join(root, 'database/postgres/migrations/0002_runtime_role.sql'), 'utf8');
const compactMigration = await readFile(path.join(root, 'database/postgres/migrations/0004_invoice_batch_storage.sql'), 'utf8');
const tenantId = 'tenant-batch-pg-0001';
const actorId = 'merchant-user-0001';
const occurredAt = '2026-11-29T12:00:00.000Z';
const line = (productId, quantity, unitPriceMinor = 400) => ({ productId, quantity, unitPriceMinor });
const sale = (invoiceId, items) => ({ invoiceId, type: 'sale', occurredAt, customerType: 'retail', items });
const purchase = (invoiceId, items) => ({ invoiceId, type: 'purchase', occurredAt, supplierName: 'Supplier', items });
const batch = (baseRevision, batchId, requestId, invoices) => ({ baseRevision, batchId, requestId, invoices });

test('PostgreSQL compact batches are idempotent, revision-guarded, stock-atomic, RLS-scoped, reportable and return-compatible', async () => {
  const db = new PGlite();
  const client = { query: (sql, values = []) => db.query(sql, values) };
  try {
    await db.exec(baseline);
    await db.exec(runtimeRole);
    await db.exec(compactMigration);
    await db.exec('SET ROLE sayyer_app');
    await client.query("SELECT set_config('app.tenant_id', $1, false)", [tenantId]);
    await ensureTenantState(client, tenantId);
    for (const [productId, stock] of [['product-pg-01', 10], ['product-pg-02', 7]]) {
      await createTenantProduct(client, tenantId, {
        productId, sku: null, name: `Product ${productId}`, description: '', unitCode: 'unit',
        price: 1000, wholesale: null, cost: 250, stock, actorId,
        requestId: `request-create-${productId}`, auditId: `audit-create-${productId}`, movementId: `movement-create-${productId}`,
      });
    }
    const initialRevision = Number((await client.query('SELECT revision FROM tenant_state WHERE tenant_id=$1', [tenantId])).rows[0].revision);
    const body = batch(initialRevision, 'batch-postgres-0001', 'request-postgres-batch-0001', [
      sale('sale-compact-0001', [line('product-pg-01', 2), line('product-pg-02', 1)]),
      purchase('purchase-compact-0001', [line('product-pg-01', 4, 300)]),
    ]);
    const committed = await recordPostgresInvoiceBatch(client, tenantId, actorId, body);
    assert.deepEqual(committed, { duplicate: false, revision: initialRevision + 1,
      invoiceIds: ['sale-compact-0001', 'purchase-compact-0001'] });
    assert.deepEqual(await recordPostgresInvoiceBatch(client, tenantId, actorId, body), {
      duplicate: true, revision: initialRevision + 1, invoiceIds: ['sale-compact-0001', 'purchase-compact-0001'],
    });
    assert.equal(Number((await client.query('SELECT stock_on_hand FROM products WHERE tenant_id=$1 AND product_id=$2', [tenantId, 'product-pg-01'])).rows[0].stock_on_hand), 12);
    assert.equal(Number((await client.query('SELECT stock_on_hand FROM products WHERE tenant_id=$1 AND product_id=$2', [tenantId, 'product-pg-02'])).rows[0].stock_on_hand), 6);
    assert.equal(Number((await client.query('SELECT count(*) AS n FROM tenant_invoice_batches WHERE tenant_id=$1', [tenantId])).rows[0].n), 1);
    const payloadShape = (await client.query(`SELECT jsonb_typeof(payload_json) AS root_type,
        jsonb_typeof(payload_json->'invoices') AS invoices_type,
        (SELECT count(*) FROM jsonb_array_elements(payload_json->'invoices')) AS invoice_count
      FROM tenant_invoice_batches WHERE tenant_id=$1`, [tenantId])).rows[0];
    assert.deepEqual(payloadShape, { root_type: 'object', invoices_type: 'array', invoice_count: 2 },
      'JSONB serializers must preserve the canonical payload as an object rather than a JSON string scalar');
    assert.equal(Number((await client.query('SELECT count(*) AS n FROM inventory_movements WHERE tenant_id=$1', [tenantId])).rows[0].n), 2,
      'compact batches do not create per-line physical movement rows');

    const workspace = await loadTenantWorkspace(client, tenantId);
    assert.equal(workspace.sales.find(item => item.sale_id === 'sale-compact-0001').total_minor, 1200);
    assert.equal(workspace.purchases.find(item => item.purchase_id === 'purchase-compact-0001').total_minor, 1200);
    assert.equal(workspace.summary.completed_sales, 1);
    assert.equal(workspace.summary.completed_purchases, 1);
    const trend = await loadTenantSalesTrend(client, tenantId, 'year');
    assert.equal(trend.points.reduce((sum, point) => sum + Number(point.sales_count), 0), 1);

    await assert.rejects(recordPostgresInvoiceBatch(client, tenantId, actorId,
      batch(initialRevision, 'batch-stale-0001', 'request-stale-batch-0001', [sale('sale-stale-0001', [line('product-pg-01', 1)])])),
    error => error instanceof PostgresInvoiceBatchError && error.code === 'revision_conflict');
    const overSale = sale('sale-oversell-0001', [line('product-pg-02', 100)]);
    await assert.rejects(recordPostgresInvoiceBatch(client, tenantId, actorId,
      batch(initialRevision + 1, 'batch-over-0001', 'request-over-batch-0001', [overSale])),
    error => error instanceof PostgresInvoiceBatchError && error.code === 'stock_conflict');
    assert.equal(Number((await client.query('SELECT revision FROM tenant_state WHERE tenant_id=$1', [tenantId])).rows[0].revision), initialRevision + 1);

    await assert.rejects(recordPostgresInvoiceBatch(client, tenantId, actorId,
      batch(initialRevision + 1, body.batchId, 'request-reused-batch-0001', [sale('sale-other-0001', [line('product-pg-01', 1)])])),
    error => error instanceof PostgresInvoiceBatchError && error.code === 'batch_id_reused');
    await assert.rejects(recordPostgresInvoiceBatch(client, tenantId, actorId,
      batch(initialRevision + 1, 'batch-replay-0001', body.requestId, [sale('sale-other-0001', [line('product-pg-01', 1)])])),
    error => error instanceof PostgresInvoiceBatchError && error.code === 'idempotency_key_reused');

    await voidPostgresCompactInvoice(client, tenantId, {
      type: 'sale', recordId: 'sale-compact-0001', requestId: 'request-void-compact-0001',
      auditId: 'audit-void-compact-1', actorId, occurredAt,
    });
    const returnedWorkspace = await loadTenantWorkspace(client, tenantId);
    assert.equal(returnedWorkspace.sales.find(item => item.sale_id === 'sale-compact-0001').status, 'voided');
    assert.equal(returnedWorkspace.summary.completed_sales, 0);
    assert.equal(Number((await client.query('SELECT stock_on_hand FROM products WHERE tenant_id=$1 AND product_id=$2', [tenantId, 'product-pg-01'])).rows[0].stock_on_hand), 14);
    assert.equal((await loadTenantSalesTrend(client, tenantId, 'year')).points.reduce((sum, point) => sum + Number(point.sales_count), 0), 0);

    await recordTenantInvoiceAction(client, tenantId, {
      type: 'sale', recordId: 'sale-legacy-pg-001', idempotencyKey: 'idempotency-legacy-pg-01',
      occurredAt, actorId, items: [{ productId: 'product-pg-02', quantity: 1, unitPrice: 450 }],
    });
    const mixed = await loadTenantWorkspace(client, tenantId);
    assert.ok(mixed.sales.some(item => item.sale_id === 'sale-legacy-pg-001'), 'legacy normalized invoices remain readable');
    await assert.rejects(recordPostgresInvoiceBatch(client, tenantId, actorId,
      batch(Number(mixed.revision), 'batch-conflict-id-0001', 'request-conflict-id-0001', [sale('sale-legacy-pg-001', [line('product-pg-01', 1)])])),
    error => error instanceof PostgresInvoiceBatchError && error.code === 'invoice_id_conflict');

    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", ['tenant-other-pg-0001']);
    const hiddenBatchCount = Number((await client.query('SELECT count(*) AS n FROM tenant_invoice_batches')).rows[0].n);
    await client.query('ROLLBACK');
    assert.equal(hiddenBatchCount, 0, 'forced RLS excludes another tenant when the transaction-local tenant does not match');
  } finally { await db.close(); }
});
