import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { verifyTenantShardBackup } from '../scripts/verify-tenant-shard-export.mjs';

const schema = await readFile(new URL('../database/tenant-shard.sql', import.meta.url), 'utf8');
const tenantId = 'backup_tenant_0001';

test('backup verification accepts legacy-only exports and validates compact invoices and return markers', () => {
  const legacy = new DatabaseSync(':memory:');
  try {
    assert.deepEqual(verifyTenantShardBackup(legacy, `${schema}\nINSERT INTO tenant_state (tenant_id) VALUES ('legacy_tenant_0001');`), {
      tenants: 1, legacySales: 0, legacyPurchases: 0, compactBatches: 0, compactInvoices: 0, compactReturns: 0,
    });
  } finally { legacy.close(); }

  const compact = new DatabaseSync(':memory:');
  const payload = JSON.stringify({ version: 1, tenantId, batchId: 'backup_batch_0001',
    requestId: 'backup_request_00001', baseRevision: 0, invoices: [{ invoiceId: 'backup_sale_0001',
      type: 'sale', customerType: 'retail', occurredAt: '2026-11-29T12:00:00.000Z', createdBy: 'backup_actor_0001',
      supplierName: null, currency: 'DZD', items: [{ productId: 'backup_product_0001',
        productNameSnapshot: 'Synthetic product', quantity: 1, unitPriceMinor: 100, unitCostMinor: 50 }] }] });
  const seed = `
    INSERT INTO tenant_state (tenant_id, revision) VALUES ('${tenantId}', 2);
    INSERT INTO products (tenant_id, product_id, name, retail_price_minor, stock_on_hand)
      VALUES ('${tenantId}', 'backup_product_0001', 'Synthetic product', 100, 3);
    INSERT INTO tenant_invoice_batches (tenant_id, batch_id, request_id, request_hash, base_revision, invoice_count, payload_json, payload_bytes)
      VALUES ('${tenantId}', 'backup_batch_0001', 'backup_request_00001', '${'a'.repeat(64)}', 0, 1, '${payload}', ${Buffer.byteLength(payload)});
    INSERT INTO tenant_invoice_voids (tenant_id, invoice_id, invoice_type, request_id, actor_id, base_revision)
      VALUES ('${tenantId}', 'backup_sale_0001', 'sale', 'backup_return_000001', 'backup_actor_0001', 1);
    INSERT INTO tenant_batch_write_guards (tenant_id, write_token) VALUES ('${tenantId}', 'backup-write-token-0001');
  `;
  try {
    assert.deepEqual(verifyTenantShardBackup(compact, `${schema}\n${seed}`), {
      tenants: 1, legacySales: 0, legacyPurchases: 0, compactBatches: 1, compactInvoices: 1, compactReturns: 1,
    });
  } finally { compact.close(); }
});
