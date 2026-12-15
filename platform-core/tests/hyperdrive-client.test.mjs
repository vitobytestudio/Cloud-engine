import test from 'node:test';
import assert from 'node:assert/strict';
import { queryClientForReservedConnection, withHyperdriveClient } from '../database/postgres/hyperdrive-client.js';
import { tenantDataBackendConfigured, tenantDataBackendForStore } from '../database/tenant-data-backend.js';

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

test('tenant shard backend configuration keeps D1 as the default and validates PostgreSQL bindings', () => {
  assert.equal(tenantDataBackendConfigured({ TENANT_DATA_DB: {} }), true);
  assert.equal(tenantDataBackendConfigured({ TENANT_DATA_DB: {} }, 'd1'), true);
  assert.equal(tenantDataBackendConfigured({ TENANT_POSTGRES: { connectionString: 'postgres://pool/tenant' } }, 'postgres'), true);
  assert.equal(tenantDataBackendConfigured({ TENANT_POSTGRES: {} }, 'postgres'), false);
  assert.equal(tenantDataBackendConfigured({ TENANT_POSTGRES: { connectionString: 'https://not-postgres.invalid' } }, 'postgres'), false);
  assert.equal(tenantDataBackendConfigured({ TENANT_POSTGRES: { connectionString: 'postgres://pool/tenant' }, TENANT_DATA_DB: {} }), true);
  assert.equal(tenantDataBackendConfigured({ TENANT_DATA_DB: {} }, 'postgres'), false);
  assert.equal(tenantDataBackendConfigured({ TENANT_DATA_DB: {} }, 'unknown'), false);
});

test('tenant backend is resolved from the authenticated store shard, not request or global state', async () => {
  const calls = [];
  const backend = await tenantDataBackendForStore({
    TENANT_POSTGRES: { connectionString: 'postgres://pool/tenant' },
    CONTROL_PLANE_DB: {
      prepare(sql) {
        return { bind(tenantId) { calls.push({ sql, tenantId }); return { async first() { return { backend: 'postgres' }; } }; } };
      },
    },
  }, 'store-from-signed-session');
  assert.equal(backend, 'postgres');
  assert.equal(calls[0].tenantId, 'store-from-signed-session');
  assert.match(calls[0].sql, /store_shard_assignments/u);
  assert.match(calls[0].sql, /retired_at IS NULL/u);
  await assert.rejects(
    tenantDataBackendForStore({}, 'tenant-a'),
    /tenant_data_unavailable/u,
  );
});
