import test from 'node:test';
import assert from 'node:assert/strict';
import { queryClientForReservedConnection, withHyperdriveClient } from '../database/postgres/hyperdrive-client.js';
import { initializeTenantData, removeTenantDataRegistry, selectReadyPostgresTenantShard, selectTenantD1Shard,
  selectTenantShardForRegistration, tenantD1DatabaseForStore, tenantDataBackendConfigured, tenantDataBackendForStore } from '../database/tenant-data-backend.js';

test('transaction-bound Hyperdrive adapter preserves parameterization and PostgreSQL row counts', async () => {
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

test('managed Hyperdrive transactions keep legacy BEGIN/COMMIT calls inside pool.begin and suppress nested transaction control', async () => {
  const calls = [];
  const client = queryClientForReservedConnection({
    async unsafe(sql, values) {
      calls.push({ sql, values });
      return [];
    },
  }, { transactionManaged: true });
  assert.deepEqual(await client.query('BEGIN'), { rows: [], rowCount: 0 });
  await client.query("SELECT set_config('app.tenant_id', $1, true)", ['tenant-one']);
  assert.deepEqual(await client.query('COMMIT'), { rows: [], rowCount: 0 });
  assert.equal(client.rollbackRequested, false);
  assert.deepEqual(await client.query('ROLLBACK'), { rows: [], rowCount: 0 });
  assert.equal(client.rollbackRequested, true);
  assert.deepEqual(calls, [{ sql: "SELECT set_config('app.tenant_id', $1, true)", values: ['tenant-one'] }]);
});

test('Hyperdrive client fails closed when its binding is absent', async () => {
  await assert.rejects(withHyperdriveClient({}, async () => {}), /tenant_postgres_unavailable/u);
});

test('tenant shard backend configuration keeps D1 as the default and validates PostgreSQL bindings', () => {
  assert.equal(tenantDataBackendConfigured({ TENANT_DATA_DB: {} }), true);
  assert.equal(tenantDataBackendConfigured({ TENANT_DATA_DB: {} }, 'd1'), true);
  assert.equal(tenantDataBackendConfigured({ TENANT_DATA_DB_02: {} }, 'd1', 'TENANT_DATA_DB_02'), true);
  assert.equal(tenantDataBackendConfigured({ TENANT_DATA_DB_02: {} }, 'd1', 'CONTROL_PLANE_DB'), false);
  assert.equal(tenantDataBackendConfigured({ TENANT_DATA_DB_02: {} }, 'd1', 'TENANT_DATA_DB_99'), false);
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


test('D1 shard allocation chooses only configured physical bindings and remains stable per tenant', async () => {
  const primaryDb = { name: 'primary-db' };
  const secondaryDb = { name: 'secondary-db' };
  const shards = [
    { shard_key: 'sayyer-primary', binding_name: 'TENANT_DATA_DB' },
    { shard_key: 'sayyer-d1-02', binding_name: 'TENANT_DATA_DB_02' },
    { shard_key: 'sayyer-d1-03', binding_name: 'TENANT_DATA_DB_03' },
  ];
  const env = {
    CONTROL_PLANE_DB: { prepare() { return { all: async () => ({ results: shards }) }; } },
    TENANT_DATA_DB: primaryDb,
    TENANT_DATA_DB_02: secondaryDb,
  };
  const first = await selectTenantD1Shard(env, 'tenant-alpha');
  const again = await selectTenantD1Shard(env, 'tenant-alpha');
  assert.equal(first.shard_key, again.shard_key);
  assert.equal(first.binding_name, again.binding_name);
  const many = await Promise.all(Array.from({ length: 48 }, (_, index) => selectTenantD1Shard(env, `tenant-${index}`)));
  assert(many.some(shard => shard.binding_name === 'TENANT_DATA_DB'));
  assert(many.some(shard => shard.binding_name === 'TENANT_DATA_DB_02'));
  assert(many.every(shard => shard.binding_name !== 'TENANT_DATA_DB_03'));
});

test('new tenant registration keeps existing D1 allocation below the route threshold and routes only new registrations to ready PostgreSQL above it', async () => {
  const db = { prepare(sql) {
    if (sql.includes('d1_write_budget')) return { first: async () => ({
      status: 'normal', rows_written_24h: 59_999, route_threshold: 60_000, pause_threshold: 75_000,
      daily_limit: 100_000, source_database_count: 2, sampled_at: new Date().toISOString(),
    }) };
    return { all: async () => ({ results: [{ shard_key: 'd1-primary', backend: 'd1', binding_name: 'TENANT_DATA_DB' }] }) };
  } };
  const d1 = { name: 'd1' };
  const env = { CONTROL_PLANE_DB: db, TENANT_DATA_DB: d1 };
  let postgresChecks = 0;
  const postgresSelector = async () => { postgresChecks += 1; return { shard_key: 'pg-primary', backend: 'postgres', binding_name: 'TENANT_POSTGRES' }; };
  const belowThreshold = await selectTenantShardForRegistration(env, 'new-store-1', postgresSelector);
  assert.equal(belowThreshold.backend, 'd1');
  assert.equal(belowThreshold.binding_name, 'TENANT_DATA_DB');
  assert.equal(postgresChecks, 0);

  db.prepare = sql => sql.includes('d1_write_budget')
    ? { first: async () => ({ status: 'route_postgres', rows_written_24h: 60_000, route_threshold: 60_000,
      pause_threshold: 75_000, daily_limit: 100_000, source_database_count: 2, sampled_at: new Date().toISOString() }) }
    : { all: async () => ({ results: [{ shard_key: 'd1-primary', backend: 'd1', binding_name: 'TENANT_DATA_DB' }] }) };
  const atThreshold = await selectTenantShardForRegistration(env, 'new-store-2', postgresSelector);
  assert.deepEqual(atThreshold, { shard_key: 'pg-primary', backend: 'postgres', binding_name: 'TENANT_POSTGRES' });
  assert.equal(postgresChecks, 1);
  assert.equal(await tenantDataBackendForStore({ TENANT_DATA_DB: d1, CONTROL_PLANE_DB: {
    prepare() { return { bind() { return { first: async () => ({ backend: 'd1' }) }; } }; },
  } }, 'existing-d1-store'), 'd1', 'existing authenticated store assignments are not rewritten by threshold routing');
});

test('PostgreSQL signup readiness requires both compact batch and return schemas', async () => {
  const env = { CONTROL_PLANE_DB: { prepare() { return { first: async () => ({ shard_key: 'pg-primary', backend: 'postgres' }) }; } },
    TENANT_POSTGRES: { connectionString: 'postgres://pool/tenant' } };
  const ready = await selectReadyPostgresTenantShard(env, async (_env, callback) => callback({
    query: async () => ({ rows: [{ batches_ready: true, returns_ready: true }] }),
  }));
  assert.equal(ready.binding_name, 'TENANT_POSTGRES');
  const unready = await selectReadyPostgresTenantShard(env, async (_env, callback) => callback({
    query: async () => ({ rows: [{ batches_ready: true, returns_ready: false }] }),
  }));
  assert.equal(unready, null);
});

test('D1 tenant lookup resolves the binding stored with its control-plane shard assignment', async () => {
  const secondaryDb = { name: 'secondary-db' };
  const env = {
    TENANT_DATA_DB_02: secondaryDb,
    CONTROL_PLANE_DB: { prepare() { return { bind() { return { first: async () => ({ backend: 'd1', binding_name: 'TENANT_DATA_DB_02' }) }; } }; } },
  };
  assert.equal(await tenantD1DatabaseForStore(env, 'tenant-from-session'), secondaryDb);
});


test('D1 tenant initialization and compensation use the selected shard binding', async () => {
  const calls = [];
  const secondaryDb = {
    prepare(sql) {
      return { bind(tenantId) { return { run: async () => { calls.push({ sql, tenantId }); return { success: true }; } }; } };
    },
  };
  const env = { TENANT_DATA_DB_02: secondaryDb };
  await initializeTenantData(env, 'synthetic-store', 'd1', 'TENANT_DATA_DB_02');
  await removeTenantDataRegistry(env, 'synthetic-store', 'd1', 'TENANT_DATA_DB_02');
  assert.deepEqual(calls.map(call => call.sql), [
    'INSERT INTO tenant_state (tenant_id) VALUES (?1)',
    'DELETE FROM tenant_state WHERE tenant_id = ?1',
  ]);
  assert(calls.every(call => call.tenantId === 'synthetic-store'));
});
