import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/index.js';

class TestD1Statement {
  constructor(db, sql, values = []) { this.db = db; this.sql = sql; this.values = values; }
  bind(...values) { return new TestD1Statement(this.db, this.sql, values); }
  first() { return this.db.prepare(this.sql).get(...this.values) ?? null; }
  all() { return { results: this.db.prepare(this.sql).all(...this.values) }; }
  run() { const result = this.db.prepare(this.sql).run(...this.values); return { meta: { changes: Number(result.changes) } }; }
}
class TestD1 {
  constructor(db) { this.db = db; }
  prepare(sql) { return new TestD1Statement(this.db, sql); }
  batch(statements) {
    this.db.exec('BEGIN');
    try {
      const results = statements.map(statement => statement.run());
      this.db.exec('COMMIT');
      return results;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}

const schemaSql = await readFile(new URL('../schema.sql', import.meta.url), 'utf8');
const migrationSql = await readFile(new URL('../migrations/0001_audit_events.sql', import.meta.url), 'utf8');
const existingShard = new DatabaseSync(':memory:');
existingShard.exec(schemaSql);
existingShard.exec('DROP TABLE audit_events');
existingShard.prepare("INSERT INTO store_meta (shop_id, state_bytes, product_count) VALUES (?, 1, 1)").run('preserved_tenant_0001');
existingShard.prepare("INSERT INTO shop_records (shop_id, record_type, record_id, position, data_json, byte_length) VALUES (?, 'product', ?, 0, '{}', 2)").run('preserved_tenant_0001', 'preserved_product');
existingShard.exec(migrationSql);
assert.equal(existingShard.prepare('SELECT record_id FROM shop_records WHERE shop_id = ?').get('preserved_tenant_0001').record_id, 'preserved_product', 'additive audit migration preserves existing tenant records');
existingShard.close();

const sqlite = new DatabaseSync(':memory:');
const db = new TestD1(sqlite);
sqlite.exec(schemaSql);
sqlite.exec(migrationSql); // Migration is idempotent on newly initialized shards too.
const common = { DB: db };
const envA = { ...common, SHOP_ID: 'tenant_alpha_0001', APP_PIN: 'alpha test pin', SESSION_SECRET: 'tenant-alpha-session-secret' };
const envB = { ...common, SHOP_ID: 'tenant_bravo_0002', APP_PIN: 'bravo test pin', SESSION_SECRET: 'tenant-bravo-session-secret' };
const url = 'https://template.test';
const requestId = suffix => `isolation-${suffix}-00000001`;

async function call(env, path, { method = 'GET', body, cookie } = {}) {
  const headers = new Headers({ Origin: url });
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  if (cookie) headers.set('Cookie', cookie);
  const request = new Request(`${url}${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return worker.fetch(request, env);
}
async function login(env, pin) {
  const response = await call(env, '/api/login', { method: 'POST', body: { pin } });
  assert.equal(response.status, 200, 'tenant login succeeds with its own bootstrap PIN');
  return response.headers.get('set-cookie').split(';', 1)[0];
}
async function state(env, cookie) {
  const response = await call(env, '/api/state', { cookie });
  assert.equal(response.status, 200, 'authorized tenant state request succeeds');
  return response.json();
}
async function patch(env, cookie, suffix, { upserts = [], deletes = [], profile = null, shopId, revision = 0 } = {}) {
  const body = { baseRevision: revision, requestId: requestId(suffix), profile, upserts, deletes };
  if (shopId) body.shopId = shopId; // An untrusted tenant hint must never override the Worker binding.
  return call(env, '/api/state', { method: 'PATCH', cookie, body });
}

try {
  const cookieA = await login(envA, envA.APP_PIN);
  const cookieB = await login(envB, envB.APP_PIN);
  const crossTenantSession = await call(envB, '/api/state', { cookie: cookieA });
  assert.equal(crossTenantSession.status, 401, 'a session signed for tenant A is not accepted by tenant B');
  const productA = { id: 'shared-record-id', name: 'منتج ألف', detail: 'وحدة', price: 10, wholesalePrice: 8, cost: 5, icon: '◉', image: '' };
  const productB = { ...productA, name: 'منتج باء', price: 20 };
  const writeA = await patch(envA, cookieA, 'alpha-write', { upserts: [{ type: 'product', id: productA.id, position: 0, data: productA }] });
  assert.equal(writeA.status, 200, 'tenant A can write its product');
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM audit_events WHERE shop_id = ? AND action = ?').get(envA.SHOP_ID, 'state.patch').count, 1, 'state changes add metadata-only audit events scoped to their tenant');

  const stateBBefore = await state(envB, cookieB);
  assert.deepEqual(stateBBefore.state.products, [], 'tenant B cannot read tenant A records from the shared D1 shard');
  assert.equal(stateBBefore.shopId, envB.SHOP_ID, 'response identifies only the bound tenant');

  const writeB = await patch(envB, cookieB, 'bravo-write', {
    shopId: envA.SHOP_ID,
    profile: { shop: { name: 'متجر باء', owner: 'المسؤول', logo: '' }, settings: { theme: 'green' } },
    upserts: [{ type: 'product', id: productB.id, position: 0, data: productB }]
  });
  assert.equal(writeB.status, 200, 'tenant B can write the same record key within its own namespace');
  const stateAAfterBWrite = await state(envA, cookieA);
  const stateBAfterBWrite = await state(envB, cookieB);
  assert.equal(stateAAfterBWrite.state.products[0].name, productA.name, 'tenant B write and spoofed shopId do not modify tenant A data');
  assert.equal(stateAAfterBWrite.state.shop.name, 'اسم المتجر', 'tenant B profile changes do not leak into tenant A');
  assert.equal(stateBAfterBWrite.state.products[0].name, productB.name, 'tenant B reads only its own row');
  assert.equal(stateBAfterBWrite.state.shop.name, 'متجر باء', 'tenant B reads its own profile');

  const deleteB = await patch(envB, cookieB, 'bravo-delete', { revision: 1, deletes: [{ type: 'product', id: productB.id }] });
  assert.equal(deleteB.status, 200, 'tenant B can delete its own row');
  assert.deepEqual((await state(envB, cookieB)).state.products, [], 'tenant B delete affects only tenant B');
  assert.equal((await state(envA, cookieA)).state.products[0].name, productA.name, 'tenant B delete does not remove tenant A data');

  const pinChange = await call(envA, '/api/change-pin', { method: 'POST', cookie: cookieA, body: { currentPin: envA.APP_PIN, newPin: 'alpha new offline-safe phrase' } });
  assert.equal(pinChange.status, 200, 'tenant PIN can be changed through its authorized API');
  const cookieAAfterPinChange = pinChange.headers.get('set-cookie').split(';', 1)[0];
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM audit_events WHERE shop_id = ? AND action = ?').get(envA.SHOP_ID, 'auth.pin_change').count, 1, 'PIN changes add only a tenant-scoped metadata audit event');
  assert.equal((await state(envA, cookieAAfterPinChange)).shopId, envA.SHOP_ID, 'new session remains scoped to tenant A');
  assert.equal((await call(envA, '/api/state', { cookie: cookieA })).status, 401, 'changing a PIN invalidates the prior session version');
  console.log('Tenant isolation integration tests passed.');
} finally {
  sqlite.close();
}
