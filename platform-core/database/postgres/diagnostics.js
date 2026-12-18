const MAX_DIAGNOSTIC_VALUE = 128;
const DIAGNOSTIC_TABLES = new Set([
  'public.tenant_invoice_batches', 'public.sales', 'public.purchases',
]);

function bounded(value) {
  if (value == null) return null;
  return String(value).replace(/[\r\n\t]/gu, ' ').slice(0, MAX_DIAGNOSTIC_VALUE);
}

export async function recordPostgresTenantContext(client, trace, {
  stage, tenantId, recordId = null, recordType = null, table = 'public.tenant_invoice_batches',
  route = null, origin = null, originHeader = null, observed = null,
}) {
  if (typeof trace !== 'function' || !DIAGNOSTIC_TABLES.has(table)) return;
  let savepointCreated = false;
  try {
    await client.query('SAVEPOINT integration_context_diagnostic');
    savepointCreated = true;
    const context = await client.query(`SELECT current_database() AS database_name,
        current_schema() AS schema_name,
        current_schemas(true)::text AS effective_schemas,
        current_setting('search_path') AS search_path,
        current_setting('app.tenant_id', true) AS rls_tenant_id,
        current_setting('row_security', true) AS row_security,
        current_user AS current_user_name,
        session_user AS session_user_name,
        current_setting('transaction_isolation') AS transaction_isolation,
        pg_backend_pid()::text AS backend_pid,
        md5(current_database() || ':' || COALESCE(inet_server_addr()::text, '') || ':' || COALESCE(inet_server_port()::text, '')) AS server_fingerprint,
        to_regclass($1)::text AS resolved_table,
        COALESCE(c.relrowsecurity, false) AS rls_enabled,
        COALESCE(c.relforcerowsecurity, false) AS rls_forced,
        COALESCE(row_security_active(to_regclass($1)), false) AS rls_active,
        COALESCE((SELECT array_agg(p.polname ORDER BY p.polname)
          FROM pg_policy p WHERE p.polrelid = to_regclass($1)), ARRAY[]::name[])::text AS policy_names
      FROM (SELECT 1) seed
      LEFT JOIN pg_class c ON c.oid = to_regclass($1)`, [table]);
    let matchCount = null;
    let idMatch = null, typeMatch = null, exactMatch = null, visibleInvoiceIds = null;
    let rawInvoiceEvidence = null;
    if (recordId != null) {
      if (table === 'public.tenant_invoice_batches') {
        const result = await client.query(`SELECT count(*)::int AS invoice_count,
            COALESCE(bool_or(i.value->>'invoiceId' = $2), false) AS id_match,
            COALESCE(bool_or(i.value->>'type' = $3), false) AS type_match,
            COALESCE(bool_or(i.value->>'invoiceId' = $2 AND i.value->>'type' = $3), false) AS exact_match,
            COALESCE(array_agg(i.value->>'invoiceId') FILTER (WHERE i.value->>'invoiceId' IS NOT NULL), ARRAY[]::text[]) AS visible_invoice_ids
          FROM tenant_invoice_batches b
          CROSS JOIN LATERAL jsonb_array_elements(b.payload_json->'invoices') i(value)
          WHERE b.tenant_id = $1`, [tenantId, recordId, recordType]);
        const scan = result.rows?.[0] || {};
        matchCount = Number(scan.invoice_count || 0);
        idMatch = scan.id_match === true;
        typeMatch = scan.type_match === true;
        exactMatch = scan.exact_match === true;
        visibleInvoiceIds = Array.isArray(scan.visible_invoice_ids) ? scan.visible_invoice_ids.slice(0, 8).map(bounded) : [];
        const lateral = await client.query(`SELECT i.value->>'invoiceId' AS invoice_id, i.value->>'type' AS invoice_type
          FROM tenant_invoice_batches b
          CROSS JOIN LATERAL jsonb_array_elements(b.payload_json->'invoices') i(value)
          WHERE b.tenant_id = $1`, [tenantId]);
        const raw = await client.query(`SELECT b.batch_id, b.payload_json,
            jsonb_typeof(b.payload_json) AS payload_json_type,
            jsonb_typeof(b.payload_json->'invoices') AS invoices_json_type
          FROM tenant_invoice_batches b WHERE b.tenant_id = $1`, [tenantId]);
        const rawInvoices = (raw.rows || []).flatMap(row => {
          let payload = row.payload_json;
          if (typeof payload === 'string') { try { payload = JSON.parse(payload); } catch { payload = null; } }
          return Array.isArray(payload?.invoices) ? payload.invoices : [];
        });
        rawInvoiceEvidence = {
          batch_rows: raw.rows?.length || 0,
          payload_json_type: bounded(raw.rows?.[0]?.payload_json_type),
          invoices_json_type: bounded(raw.rows?.[0]?.invoices_json_type),
          lateral_row_count: lateral.rows?.length || 0,
          lateral_invoice_ids: (lateral.rows || []).slice(0, 8).map(row => bounded(row.invoice_id)),
          lateral_invoice_types: (lateral.rows || []).slice(0, 8).map(row => bounded(row.invoice_type)),
          invoice_ids: rawInvoices.slice(0, 8).map(invoice => bounded(invoice?.invoiceId)),
          id_match: rawInvoices.some(invoice => invoice?.invoiceId === recordId),
          type_match: rawInvoices.some(invoice => invoice?.type === recordType),
          exact_match: rawInvoices.some(invoice => invoice?.invoiceId === recordId && invoice?.type === recordType),
        };
      } else {
        const idColumn = table === 'public.sales' ? 'sale_id' : 'purchase_id';
        const result = await client.query(`SELECT count(*)::int AS count FROM ${table}
          WHERE tenant_id = $1 AND ${idColumn} = $2`, [tenantId, recordId]);
        matchCount = result.rows?.[0]?.count ?? 0;
      }
    }
    const row = context.rows?.[0] || {};
    await trace(stage, {
      tenant_id: bounded(tenantId),
      rls_tenant_id: bounded(row.rls_tenant_id),
      record_id: bounded(recordId),
      record_type: bounded(recordType),
      table,
      resolved_table: bounded(row.resolved_table),
      database: bounded(row.database_name),
      schema: bounded(row.schema_name),
      effective_schemas: bounded(row.effective_schemas),
      search_path: bounded(row.search_path),
      current_user: bounded(row.current_user_name),
      session_user: bounded(row.session_user_name),
      row_security: bounded(row.row_security),
      rls_enabled: row.rls_enabled === true,
      rls_forced: row.rls_forced === true,
      rls_active: row.rls_active === true,
      policies: bounded(row.policy_names),
      isolation: bounded(row.transaction_isolation),
      backend_pid: bounded(row.backend_pid),
      server_fingerprint: bounded(row.server_fingerprint),
      match_count: matchCount,
      id_match: idMatch,
      type_match: typeMatch,
      exact_match: exactMatch,
      visible_invoice_ids: visibleInvoiceIds,
      raw_invoice_evidence: rawInvoiceEvidence,
      observed: observed && typeof observed === 'object' ? observed : null,
      route: bounded(route),
      origin: bounded(origin),
      origin_header: bounded(originHeader),
      connection_path: 'TENANT_POSTGRES_HYPERDRIVE',
      transaction_wrapper: 'postgres.js_pool.begin+tenantTransaction',
    });
    await client.query('RELEASE SAVEPOINT integration_context_diagnostic');
  } catch (error) {
    if (savepointCreated) {
      try {
        await client.query('ROLLBACK TO SAVEPOINT integration_context_diagnostic');
        await client.query('RELEASE SAVEPOINT integration_context_diagnostic');
      } catch { /* preserve application work even if telemetry recovery fails */ }
    }
    try {
      await trace('postgres-context-diagnostic-failed', {
        table: bounded(table), category: /^[0-9A-Z]{5}$/u.test(String(error?.code || '')) ? String(error.code) : 'diagnostic_error',
        reason: bounded(error?.message || 'context_query_failed'),
      });
    } catch { /* telemetry failure is deliberately non-fatal */ }
  }
}
