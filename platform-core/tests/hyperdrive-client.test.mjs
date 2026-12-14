import test from 'node:test';
import assert from 'node:assert/strict';
import { queryClientForReservedConnection, withHyperdriveClient } from '../database/postgres/hyperdrive-client.js';
import { tenantDataBackendConfigured } from '../database/tenant-data-backend.js';

test('reserved Hyperdrive adapter preserves parameterization and PostgreSQL row counts', async () => {
  const calls = [];
  const rows = Object.assign([{ product_id: 'product-1' }], { count: 1 });
  const client = queryClientForReservedConnection({
    async unsafe(sql, values) {
      calls.push({ sql, values });
      return rows;
    },
  });
  const result = await client.query('SELECT product_id FROM products WHERE tenant_id = $1', ['tenant-alpha']);
  assert.deepEqual(calls, [{ sql: 'SELECT product_id FROM products WHERE tenant_id = $1', values: ['tenant-alpha'] }]);
  assert.equal(result.rows, rows);
  assert.equal(result.rowCount, 1);
  await assert.rejects(client.query('SELECT 1', 'not-an-array'), /invalid shape/u);
});

test('Hyperdrive client fails closed when its binding is absent', async () => {
  await assert.rejects(withHyperdriveClient({}, async () => {}), /tenant_postgres_unavailable/u);
});

test('tenant-data backend defaults to D1 and only selects PostgreSQL when explicitly configured', () => {
  assert.equal(tenantDataBackendConfigured({ TENANT_DATA_DB: {} }), true);
  assert.equal(tenantDataBackendConfigured({ TENANT_DATA_BACKEND: 'postgres', TENANT_POSTGRES: { connectionString: 'postgres://pool/tenant' } }), true);
  assert.equal(tenantDataBackendConfigured({ TENANT_DATA_BACKEND: 'postgres', TENANT_POSTGRES: {} }), false);
  assert.equal(tenantDataBackendConfigured({ TENANT_DATA_BACKEND: 'postgres', TENANT_POSTGRES: { connectionString: 'https://not-postgres.invalid' } }), false);
  assert.equal(tenantDataBackendConfigured({ TENANT_POSTGRES: { connectionString: 'postgres://pool/tenant' }, TENANT_DATA_DB: {} }), true);
  assert.equal(tenantDataBackendConfigured({ TENANT_DATA_BACKEND: 'postgres', TENANT_DATA_DB: {} }), false);
  assert.equal(tenantDataBackendConfigured({ TENANT_DATA_BACKEND: 'unknown', TENANT_DATA_DB: {} }), false);
});
