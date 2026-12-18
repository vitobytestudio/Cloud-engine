import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import {
  adjustTenantStock,
  createTenantProduct,
  createTenantProductAndPurchase,
  ensureTenantState,
  loadTenantSalesTrend,
  loadTenantWorkspace,
  recordTenantInvoiceAction,
  voidTenantInvoice,
} from '../database/postgres/tenant-repository.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const schema = await readFile(path.join(root, 'database/postgres/migrations/0001_tenant_data.sql'), 'utf8');
const invoiceBatchMigration = await readFile(path.join(root, 'database/postgres/migrations/0004_invoice_batch_storage.sql'), 'utf8');

test('PostgreSQL tenant repository atomically creates, reads, adjusts, and voids tenant records under RLS', async () => {
  const db = new PGlite();
  const client = { query: (sql, values = []) => db.query(sql, values) };
  const tenantId = 'tenant-postgres';
  try {
    await db.exec(schema);
    await db.exec(`CREATE ROLE sayyer_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
      GRANT USAGE ON SCHEMA public TO sayyer_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO sayyer_app;`);
    await db.exec(invoiceBatchMigration);
    await db.exec(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO sayyer_app; SET ROLE sayyer_app;`);
    await ensureTenantState(client, tenantId);
    await createTenantProduct(client, tenantId, {
      productId: 'product-1', sku: 'SKU-1', name: 'Initial product', description: '', unitCode: 'unit',
      price: 1000, wholesale: null, cost: 500, stock: 20, actorId: 'merchant-1',
      requestId: 'request-product-0001', auditId: 'audit-product-0001', movementId: 'movement-product-0001',
    });
    await recordTenantInvoiceAction(client, tenantId, {
      type: 'sale', recordId: 'sale-postgres-0001', idempotencyKey: 'idempotency-sale-000001',
      occurredAt: new Date().toISOString(), actorId: 'merchant-1',
      items: [{ productId: 'product-1', quantity: 2, unitPrice: 1200 }],
    });
    await createTenantProductAndPurchase(client, tenantId, {
      productId: 'product-2', purchaseId: 'purchase-postgres-0001', sku: 'SKU-2',
      name: 'Purchased product', description: '', unitCode: 'unit', retailPrice: 2000,
      wholesale: null, unitCost: 700, supplierName: 'Test supplier', quantity: 5,
      occurredAt: new Date().toISOString(), idempotencyKey: 'idempotency-purchase-01',
      actorId: 'merchant-1', requestId: 'request-create-buy-01',
      productAuditId: 'audit-product-0002', purchaseAuditId: 'audit-purchase-0001',
      movementId: 'movement-purchase-0001',
    });

    await recordTenantInvoiceAction(client, tenantId, {
      type: 'sale', recordId: 'sale-postgres-0002', idempotencyKey: 'idempotency-sale-000002',
      occurredAt: new Date().toISOString(), actorId: 'merchant-1',
      items: [{ productId: 'product-2', quantity: 5, unitPrice: 2200 }],
    });

    const workspace = await loadTenantWorkspace(client, tenantId);
    assert.equal(workspace.stats.product_count, 2);
    assert.equal(workspace.products.find(product => product.product_id === 'product-1').stock_on_hand, 18);
    assert.equal(workspace.sales.length, 2);
    assert.equal(workspace.sales.find(sale => sale.sale_id === 'sale-postgres-0001').total_minor, 2400);
    assert.deepEqual(workspace.sales.find(sale => sale.sale_id === 'sale-postgres-0001').items, [{
      productId: 'product-1', name: 'Initial product', quantity: 2, unitPriceMinor: 1200,
    }]);
    assert.equal(workspace.purchases[0].total_minor, 3500);
    assert.equal(workspace.summary.completed_sales, 2);
    assert.equal(workspace.summary.completed_purchases, 1);

    const trend = await loadTenantSalesTrend(client, tenantId, 'year');
    assert.equal(trend.range, 'year');
    assert.equal(trend.points.length, 1);
    assert.equal(trend.points[0].total_minor, 13400);
    assert.equal(trend.points[0].sales_count, 2);

    const adjustment = await adjustTenantStock(client, tenantId, {
      productId: 'product-1', delta: 3, auditId: 'audit-adjust-0001', actorId: 'merchant-1',
      requestId: 'request-adjust-0001', movementId: 'movement-adjust-0001',
      occurredAt: new Date().toISOString(),
    });
    assert.equal(adjustment.stock, 21);

    const compactOnlyMiss = await voidTenantInvoice(client, tenantId, {
      type: 'sale', recordId: 'compact-invoice-not-in-legacy-0001', auditId: 'audit-legacy-miss-01',
      actorId: 'merchant-1', requestId: 'request-legacy-miss-01', occurredAt: new Date().toISOString(),
    });
    assert.equal(compactOnlyMiss, null, 'a missing legacy header must end as a read-only transaction so compact fallback can commit');

    await voidTenantInvoice(client, tenantId, {
      type: 'sale', recordId: 'sale-postgres-0001', auditId: 'audit-void-sale-01',
      actorId: 'merchant-1', requestId: 'request-void-sale-01', occurredAt: new Date().toISOString(),
    });
    const afterVoid = await loadTenantWorkspace(client, tenantId);
    assert.equal(afterVoid.sales.find(sale => sale.sale_id === 'sale-postgres-0001').status, 'voided');
    assert.equal(afterVoid.products.find(product => product.product_id === 'product-1').stock_on_hand, 23);
    assert.equal(afterVoid.summary.completed_sales, 1);

    await assert.rejects(voidTenantInvoice(client, tenantId, {
      type: 'purchase', recordId: 'purchase-postgres-0001', auditId: 'audit-void-purchase-01',
      actorId: 'merchant-1', requestId: 'request-void-purchase-01', occurredAt: new Date().toISOString(),
    }), /stock_conflict/u);
    const stillReceived = await loadTenantWorkspace(client, tenantId);
    assert.equal(stillReceived.purchases[0].status, 'received');
    assert.equal(stillReceived.products.find(product => product.product_id === 'product-2').stock_on_hand, 0);
  } finally {
    await db.close();
  }
});
