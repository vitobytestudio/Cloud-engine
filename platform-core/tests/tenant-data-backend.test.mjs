import test from 'node:test';
import assert from 'node:assert/strict';
import { initializeTenantData, removeTenantDataRegistry, selectTenantD1Shard,
  selectTenantShardForRegistration, tenantD1DatabaseForStore, tenantDataBackendConfigured,
  tenantDataBackendForStore } from '../database/tenant-data-backend.js';

test('tenant backend configuration accepts only valid D1 bindings', () => {
  assert.equal(tenantDataBackendConfigured({ TENANT_DATA_DB: {} }), true);
  assert.equal(tenantDataBackendConfigured({ TENANT_DATA_DB_02: {} }, 'd1', 'TENANT_DATA_DB_02'), true);
  assert.equal(tenantDataBackendConfigured({ TENANT_DATA_DB_02: {} }, 'd1', 'CONTROL_PLANE_DB'), false);
  assert.equal(tenantDataBackendConfigured({ TENANT_DATA_DB_02: {} }, 'd1', 'TENANT_DATA_DB_99'), false);
  assert.equal(tenantDataBackendConfigured({ TENANT_POSTGRES: { connectionString: 'postgres://pool/tenant' } }, 'postgres'), false);
  assert.equal(tenantDataBackendConfigured({ TENANT_DATA_DB: {} }, 'unknown'), false);
});

test('tenant backend follows the authenticated D1 assignment and rejects legacy PostgreSQL assignments', async () => {
  const calls = [];
  const d1Env = {
    TENANT_DATA_DB: {},
    CONTROL_PLANE_DB: { prepare(sql) { return { bind(tenantId) {
      calls.push({ sql, tenantId });
      return { first: async () => ({ backend: 'd1', binding_name: 'TENANT_DATA_DB' }) };
    } }; } },
  };
  assert.equal(await tenantDataBackendForStore(d1Env, 'store-from-signed-session'), 'd1');
  assert.equal(calls[0].tenantId, 'store-from-signed-session');
  assert.match(calls[0].sql, /store_shard_assignments/u);
  assert.match(calls[0].sql, /retired_at IS NULL/u);

  const postgresEnv = {
    TENANT_POSTGRES: { connectionString: 'postgres://pool/tenant' },
    CONTROL_PLANE_DB: { prepare() { return { bind() {
      return { first: async () => ({ backend: 'postgres' }) };
    } }; } },
  };
  await assert.rejects(tenantDataBackendForStore(postgresEnv, 'legacy-pg-store'), /tenant_data_unavailable/u);
  await assert.rejects(tenantDataBackendForStore({}, 'tenant-a'), /tenant_data_unavailable/u);
});

test('D1 shard allocation uses configured bindings only and remains stable per tenant', async () => {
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

test('registration stays on D1 at all advisory budget states and fails explicitly without D1', async () => {
  let budgetStatus = 'normal';
  const db = { prepare(sql) {
    if (sql.includes('d1_write_budget')) return { first: async () => ({
      status: budgetStatus, rows_written_24h: budgetStatus === 'normal' ? 10 : 75_000,
      route_threshold: 60_000, pause_threshold: 75_000, daily_limit: 100_000,
      source_database_count: 2, sampled_at: new Date().toISOString(),
    }) };
    return { all: async () => ({ results: [{ shard_key: 'd1-primary', backend: 'd1', binding_name: 'TENANT_DATA_DB' }] }) };
  } };
  const env = { CONTROL_PLANE_DB: db, TENANT_DATA_DB: { name: 'd1' } };
  for (const status of ['normal', 'route_postgres', 'pause_d1', 'unknown']) {
    budgetStatus = status;
    const selected = await selectTenantShardForRegistration(env, `new-store-${status}`);
    assert.equal(selected.backend, 'd1');
    assert.equal(selected.binding_name, 'TENANT_DATA_DB');
  }
  await assert.rejects(selectTenantShardForRegistration({ CONTROL_PLANE_DB: db }, 'no-d1-binding'),
    /tenant_d1_shard_unavailable/u);
});

test('D1 lookup, initialization, and compensation use only the assigned D1 binding', async () => {
  const calls = [];
  const secondaryDb = {
    prepare(sql) {
      return { bind(tenantId) { return { run: async () => { calls.push({ sql, tenantId }); return { success: true }; } }; } };
    },
  };
  const env = { TENANT_DATA_DB_02: secondaryDb,
    CONTROL_PLANE_DB: { prepare() { return { bind() { return { first: async () => ({ backend: 'd1', binding_name: 'TENANT_DATA_DB_02' }) }; } }; } },
  };
  assert.equal(await tenantD1DatabaseForStore(env, 'tenant-from-session'), secondaryDb);
  await initializeTenantData(env, 'synthetic-store', 'd1', 'TENANT_DATA_DB_02');
  await removeTenantDataRegistry(env, 'synthetic-store', 'd1', 'TENANT_DATA_DB_02');
  assert.deepEqual(calls.map(call => call.sql), [
    'INSERT INTO tenant_state (tenant_id) VALUES (?1)',
    'DELETE FROM tenant_state WHERE tenant_id = ?1',
  ]);
  assert(calls.every(call => call.tenantId === 'synthetic-store'));
  await assert.rejects(initializeTenantData(env, 'synthetic-store', 'postgres'), /tenant_data_unavailable/u);
  await assert.rejects(removeTenantDataRegistry(env, 'synthetic-store', 'postgres'), /tenant_data_unavailable/u);
});
