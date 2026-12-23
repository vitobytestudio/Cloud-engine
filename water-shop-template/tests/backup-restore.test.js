import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { verifySqliteBackup } from '../scripts/verify-d1-export.mjs';

const schema = await readFile(new URL('../schema.sql', import.meta.url), 'utf8');
const fixture = `${schema}
INSERT INTO store_meta (shop_id, state_bytes, product_count, sale_count, purchase_count) VALUES ('test_tenant_0001', 2, 1, 1, 1);
INSERT INTO store_profiles (shop_id, shop_json, settings_json, payload_bytes) VALUES ('test_tenant_0001', '{}', '{}', 4);
INSERT INTO shop_records (shop_id, record_type, record_id, position, data_json, byte_length) VALUES
 ('test_tenant_0001', 'product', 'p1', 0, '{}', 2),
 ('test_tenant_0001', 'sale', 's1', 0, '{}', 2),
 ('test_tenant_0001', 'purchase', 'b1', 0, '{}', 2);
`;
const restored = new DatabaseSync(':memory:');
try {
  const summary = verifySqliteBackup(restored, fixture);
  assert.deepEqual(summary, { tenants: 1, products: 1, sales: 1, purchases: 1 }, 'backup restores and passes tenant/reference/count checks');
} finally { restored.close(); }

const corrupt = new DatabaseSync(':memory:');
try {
  assert.throws(() => verifySqliteBackup(corrupt, `${fixture}\nUPDATE store_meta SET product_count=9 WHERE shop_id='test_tenant_0001';`), /counters do not match/, 'restore verification detects inconsistent record counters');
} finally { corrupt.close(); }
console.log('Backup restore verification tests passed.');
