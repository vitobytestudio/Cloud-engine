import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { recordPostgresTenantContext } from '../database/postgres/diagnostics.js';

test('PostgreSQL tenant diagnostics capture bounded RLS, search path, route, and identifier context', async () => {
  const calls = [];
  const client = { async query(sql, values) {
    calls.push({ sql, values });
    if (/^(SAVEPOINT|RELEASE SAVEPOINT)/u.test(sql)) return { rows: [] };
    if (sql.includes('current_database()')) return { rows: [{
      database_name: 'nonprod', schema_name: 'public', effective_schemas: '{pg_catalog,public}',
      search_path: '$user, public', rls_tenant_id: 'tenant-test-12345678', row_security: 'on',
      current_user_name: 'sayyer_app', session_user_name: 'sayyer_app', transaction_isolation: 'read committed',
      backend_pid: '412', server_fingerprint: 'opaque-fingerprint', resolved_table: 'tenant_invoice_batches', rls_enabled: true,
      rls_forced: true, rls_active: true, policy_names: '{tenant_isolation}',
    }] };
    if (sql.includes("SELECT i.value->>'invoiceId' AS invoice_id")) return { rows: [{ invoice_id: 'invoice-test-12345678', invoice_type: 'sale' }] };
    if (sql.includes('SELECT b.batch_id')) return { rows: [{ batch_id: 'batch-test-12345678', invoices_json_type: 'array',
      payload_json: { invoices: [{ invoiceId: 'invoice-test-12345678', type: 'sale' }] } }] };
    return { rows: [{ invoice_count: 1, id_match: true, type_match: true, exact_match: true,
      visible_invoice_ids: ['invoice-test-12345678'] }] };
  } };
  const traces = [];
  await recordPostgresTenantContext(client, async (stage, detail) => traces.push({ stage, detail }), {
    stage: 'batch-context', tenantId: 'tenant-test-12345678', recordId: 'invoice-test-12345678',
    recordType: 'sale', table: 'public.tenant_invoice_batches', route: 'invoice-batch-write',
    origin: 'https://preview.example', originHeader: 'https://preview.example',
  });
  assert.equal(calls.length, 6);
  assert.deepEqual(calls[2].values, ['tenant-test-12345678', 'invoice-test-12345678', 'sale']);
  assert.equal(traces[0].stage, 'batch-context');
  assert.deepEqual({
    tenant: traces[0].detail.tenant_id,
    rlsTenant: traces[0].detail.rls_tenant_id,
    record: traces[0].detail.record_id,
    table: traces[0].detail.resolved_table,
    searchPath: traces[0].detail.search_path,
    rlsActive: traces[0].detail.rls_active,
    matchCount: traces[0].detail.match_count,
    visibleIds: traces[0].detail.visible_invoice_ids,
    rawIdsMatch: traces[0].detail.raw_invoice_evidence.exact_match,
    route: traces[0].detail.route,
    origin: traces[0].detail.origin,
    originHeader: traces[0].detail.origin_header,
  }, {
    tenant: 'tenant-test-12345678', rlsTenant: 'tenant-test-12345678', record: 'invoice-test-12345678',
    table: 'tenant_invoice_batches', searchPath: '$user, public', rlsActive: true, matchCount: 1,
    visibleIds: ['invoice-test-12345678'], rawIdsMatch: true,
    route: 'invoice-batch-write', origin: 'https://preview.example', originHeader: 'https://preview.example',
  });
});

test('PostgreSQL tenant diagnostics skip unknown relations without querying or emitting context', async () => {
  let queries = 0, traces = 0;
  await recordPostgresTenantContext({ query: async () => { queries += 1; return { rows: [] }; } },
    async () => { traces += 1; }, { stage: 'skip', tenantId: 'tenant-test-12345678', table: 'public.secret_table' });
  assert.equal(queries, 0);
  assert.equal(traces, 0);
});

test('PostgreSQL context SQL executes inside an RLS-scoped transaction and preserves it with a savepoint', async () => {
  const db = new PGlite();
  const client = { query: (sql, values = []) => db.query(sql, values) };
  try {
    await db.exec(`CREATE ROLE sayyer_app;
      CREATE TABLE tenant_invoice_batches (tenant_id text, batch_id text, payload_json jsonb);
      ALTER TABLE tenant_invoice_batches ENABLE ROW LEVEL SECURITY;
      ALTER TABLE tenant_invoice_batches FORCE ROW LEVEL SECURITY;
      CREATE POLICY tenant_isolation ON tenant_invoice_batches
        USING (tenant_id = current_setting('app.tenant_id', true))
        WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
      GRANT SELECT, INSERT ON tenant_invoice_batches TO sayyer_app;`);
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", ['tenant-test-12345678']);
    await client.query('SET LOCAL ROLE sayyer_app');
    await client.query('INSERT INTO tenant_invoice_batches (tenant_id, batch_id, payload_json) VALUES ($1, $2, $3::jsonb)', [
      'tenant-test-12345678', 'batch-test-12345678', JSON.stringify({ invoices: [{ invoiceId: 'invoice-test-12345678', type: 'sale' }] }),
    ]);
    const traces = [];
    await recordPostgresTenantContext(client, async (stage, detail) => traces.push({ stage, detail }), {
      stage: 'live-pglite-context', tenantId: 'tenant-test-12345678', recordId: 'invoice-test-12345678',
      recordType: 'sale', table: 'public.tenant_invoice_batches',
    });
    assert.equal(traces[0].stage, 'live-pglite-context');
    assert.equal(traces[0].detail.rls_active, true);
    assert.equal(traces[0].detail.rls_tenant_id, 'tenant-test-12345678');
    assert.equal(traces[0].detail.match_count, 1);
    assert.equal(traces[0].detail.id_match, true);
    assert.equal(traces[0].detail.type_match, true);
    assert.equal(traces[0].detail.exact_match, true);
    assert.equal(traces[0].detail.raw_invoice_evidence.payload_json_type, 'object');
    assert.equal(traces[0].detail.raw_invoice_evidence.invoices_json_type, 'array');
    assert.equal(Number((await client.query('SELECT count(*) AS count FROM tenant_invoice_batches')).rows[0].count), 1);
    await client.query('ROLLBACK');
  } finally {
    await db.close();
  }
});
