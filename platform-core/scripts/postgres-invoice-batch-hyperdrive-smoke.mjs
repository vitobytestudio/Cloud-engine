import { spawn, spawnSync } from 'node:child_process';
import { mkdir, open, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const token = process.env.CLOUDFLARE_API_TOKEN || '';
const accountId = process.env.CLOUDFLARE_ACCOUNT_ID || '';
const hyperdriveId = process.env.HYPERDRIVE_ID || '';
const adminUrl = process.env.SAYYER_NONPROD_DATABASE_URL || '';
const expectedProjectRef = 'ufozzxbzzkhbktrxuiok';
if (!token || !accountId || !hyperdriveId || !adminUrl) throw new Error('Isolated Hyperdrive integration credentials are incomplete.');
if (!/^[A-Za-z0-9_-]{8,64}$/u.test(hyperdriveId)) throw new Error('The non-production Hyperdrive ID is malformed.');
let parsedAdminUrl;
try { parsedAdminUrl = new URL(adminUrl); } catch { throw new Error('The non-production PostgreSQL connection URL is invalid.'); }
const parsedLogin = decodeURIComponent(parsedAdminUrl.username);
const isExpectedDirect = parsedAdminUrl.hostname === `db.${expectedProjectRef}.supabase.co`;
const isExpectedPooler = parsedAdminUrl.hostname === 'aws-0-eu-west-1.pooler.supabase.com'
  && parsedLogin.endsWith(`.${expectedProjectRef}`);
if (!['postgres:', 'postgresql:'].includes(parsedAdminUrl.protocol)
  || (!isExpectedDirect && !isExpectedPooler)
  || decodeURIComponent(parsedAdminUrl.pathname.slice(1)) !== 'postgres') {
  throw new Error('Refusing to run the isolated integration test against a database other than the approved non-production project.');
}
const runId = randomUUID();
const databaseName = `sayyer-it-${runId.replaceAll('-', '').slice(0, 20)}`;
const slug = `batch-it-${runId.replaceAll('-', '').slice(0, 20)}`;
const tempDir = path.join(tmpdir(), `sayyer-pg-batch-it-${runId}`);
const configPath = path.join(root, '.wrangler', `wrangler.postgres-batch-it-${runId}.toml`);
const logPath = path.join(tempDir, 'wrangler-remote-worker.log');
const port = 8791;
const workerName = 'sayyer-pg-invoice-batch-isolated-test';
let databaseCreated = false;
let workerProcess;
let workerLog;
let storeId;
let testResult;
const pgAdmin = postgres(adminUrl, { max: 1, connect_timeout: 15, idle_timeout: 5, ssl: 'require', prepare: false, fetch_types: false });

function wrangler(args, label, allowFailure = false) {
  const result = spawnSync('npx', ['--yes', 'wrangler@4.173.1', ...args], {
    cwd: root, env: process.env, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error || (result.status !== 0 && !allowFailure)) {
    const detail = [result.stderr, result.stdout, result.error?.message].filter(Boolean).join('\n')
      .replaceAll(token, '[Cloudflare token redacted]').replaceAll(adminUrl, '[database URL redacted]')
      .replaceAll(hyperdriveId, '[Hyperdrive ID redacted]').replaceAll(accountId, '[account ID redacted]')
      .replace(/\b(?:postgres|postgresql):\/\/[^\s"'<>]+/giu, '[database URL redacted]')
      .replace(/[\r\n\t]+/gu, ' ').slice(-2500);
    throw new Error(`${label} failed${detail ? `: ${detail}` : '; no CLI diagnostics were returned.'}`);
  }
  return { status: result.status, stdout: result.stdout || '' };
}
function parseJson(text, label) {
  try { return JSON.parse(text); } catch { throw new Error(`${label} returned invalid JSON.`); }
}
function sqlText(value) { return `'${String(value).replaceAll("'", "''")}'`; }
async function executeD1(command) {
  const result = wrangler(['d1', 'execute', 'CONTROL_PLANE_DB', '--remote', '--config', configPath, '--command', command, '--json'], 'D1 integration fixture query');
  return parseJson(result.stdout, 'D1 integration fixture query');
}
async function readTraceRows() {
  const result = await executeD1('SELECT stage, elapsed_ms, detail_json FROM integration_registration_trace ORDER BY rowid');
  return result.flatMap(entry => entry?.results || []).filter(entry => /^[a-zA-Z0-9_-]{1,96}$/u.test(String(entry.stage || '')))
    .map(entry => ({ stage: entry.stage, elapsed_ms: Number(entry.elapsed_ms) || 0,
      detail: (() => { try { return entry.detail_json ? JSON.parse(entry.detail_json) : null; } catch { return null; } })() }));
}
function formatTraceRows(rows) {
  const keys = ['tenant_id', 'rls_tenant_id', 'record_id', 'record_type', 'table', 'resolved_table', 'database',
    'schema', 'search_path', 'current_user', 'row_security', 'rls_enabled', 'rls_forced', 'rls_active', 'policies',
    'match_count', 'id_match', 'type_match', 'exact_match', 'visible_invoice_ids', 'raw_invoice_evidence', 'observed', 'path', 'result', 'route', 'backend',
    'shard_key', 'shard_binding_name', 'effective_binding', 'origin', 'origin_header', 'connection_path',
    'transaction_wrapper', 'server_fingerprint'];
  return rows.map(entry => {
    const detail = entry.detail ? Object.fromEntries(keys.filter(key => Object.hasOwn(entry.detail, key)
      && entry.detail[key] !== null).map(key => [key, entry.detail[key]])) : null;
    return `${entry.stage}@${entry.elapsed_ms}ms${detail ? ` ${JSON.stringify(detail)}` : ''}`;
  });
}
async function stopWorker() {
  if (!workerProcess) return;
  if (workerProcess.exitCode === null) {
    workerProcess.kill('SIGTERM');
    await Promise.race([new Promise(resolve => workerProcess.once('exit', resolve)), new Promise(resolve => setTimeout(resolve, 5000))]);
    if (workerProcess.exitCode === null) workerProcess.kill('SIGKILL');
  }
  workerProcess = null;
  if (workerLog) { await workerLog.close().catch(() => {}); workerLog = null; }
}
let currentPhase = 'integration setup';
let lastRequestElapsedMs = null;
async function requestJson(url, options = {}) {
  const startedAt = Date.now();
  try {
    const response = await fetch(url, { ...options, signal: options.signal || AbortSignal.timeout(60_000) });
    const text = await response.text();
    lastRequestElapsedMs = Date.now() - startedAt;
    let body;
    try { body = JSON.parse(text); } catch { body = { error: 'invalid_json_response' }; }
    console.log(`request-timing:${currentPhase}:status=${response.status}:elapsed_ms=${Date.now() - startedAt}`);
    return { response, body };
  } catch (error) {
    lastRequestElapsedMs = Date.now() - startedAt;
    console.error(`request-timing:${currentPhase}:error=${error?.name || 'Error'}:elapsed_ms=${lastRequestElapsedMs}`);
    throw error;
  }
}
async function startWorker() {
  workerLog = await open(logPath, 'w', 0o600);
  workerProcess = spawn('npx', ['--yes', 'wrangler@4.173.1', 'dev', '--remote', '--config', configPath, '--ip', '127.0.0.1', '--port', String(port)], {
    cwd: root, env: process.env, stdio: ['ignore', workerLog.fd, workerLog.fd],
  });
  const proxyUrl = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (workerProcess.exitCode !== null) throw new Error('Isolated remote Worker preview exited before becoming ready.');
    try {
      const response = await fetch(`${proxyUrl}/api/health`);
      if (response.ok) return proxyUrl;
    } catch { /* wait for remote preview startup */ }
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  throw new Error('Isolated remote Worker preview did not become ready.');
}

try {
  await mkdir(tempDir, { recursive: true, mode: 0o700 });
  await mkdir(path.dirname(configPath), { recursive: true, mode: 0o700 });
  const createResult = wrangler(['d1', 'create', databaseName, '--binding', 'CONTROL_PLANE_DB'], 'Create temporary isolated control-plane D1');
  if (!createResult.stdout) throw new Error('Cloudflare did not confirm temporary D1 creation.');
  databaseCreated = true;
  const inventory = parseJson(wrangler(['d1', 'list', '--json'], 'Resolve temporary D1 binding').stdout, 'D1 inventory');
  const matches = inventory.filter(record => record?.name === databaseName);
  const databaseId = matches.length === 1 ? (matches[0].uuid ?? matches[0].database_id) : null;
  if (typeof databaseId !== 'string' || !/^[0-9a-f-]{32,36}$/iu.test(databaseId)) {
    throw new Error('The temporary D1 database ID could not be uniquely resolved.');
  }

  const sessionSecret = randomUUID() + randomUUID();
  const integrationToken = randomUUID() + randomUUID();
  const config = `name = "sayyer-pg-invoice-batch-isolated-test"\nmain = "../worker.js"\ncompatibility_date = "2026-11-29"\ncompatibility_flags = ["nodejs_compat"]\nworkers_dev = true\n\n[assets]\ndirectory = "../../platform-concept/site"\nbinding = "ASSETS"\nrun_worker_first = true\n\n[vars]\nADMIN_ORIGIN = "http://127.0.0.1:${port}"\nHYPERDRIVE_INTEGRATION_SMOKE = "true"\nHYPERDRIVE_INTEGRATION_TOKEN = "${integrationToken}"\nSESSION_SECRET = "${sessionSecret}"\nINITIAL_TENANT_SHARD_KEY = "sayyer-primary"\nFIELD_ENCRYPTION_ACTIVE_VERSION = "1"\n\n[[d1_databases]]\nbinding = "CONTROL_PLANE_DB"\ndatabase_name = "${databaseName}"\ndatabase_id = "${databaseId}"\nmigrations_dir = "../database/control-plane-migrations"\n\n[[d1_databases]]\nbinding = "TENANT_DATA_DB"\ndatabase_name = "${databaseName}"\ndatabase_id = "${databaseId}"\n\n[[hyperdrive]]\nbinding = "TENANT_POSTGRES"\nid = "${hyperdriveId}"\n`;
  await writeFile(configPath, config, { mode: 0o600 });
  wrangler(['d1', 'migrations', 'apply', databaseName, '--remote', '--config', configPath], 'Apply isolated control-plane migrations');
  wrangler(['d1', 'execute', databaseName, '--remote', '--config', configPath, '--file', 'database/tenant-shard.sql'], 'Apply isolated D1 tenant-shard schema');
  await executeD1('CREATE TABLE integration_registration_trace (stage TEXT NOT NULL, elapsed_ms INTEGER NOT NULL, detail_json TEXT, recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)');
  const seedSql = `INSERT INTO data_shards (shard_key, state, backend, binding_name) VALUES ('sayyer-primary','ready','d1','TENANT_DATA_DB');
    INSERT INTO data_shards (shard_key, state, backend, binding_name) VALUES ('sayyer-postgres-primary','ready','postgres',NULL);
    UPDATE d1_write_budget SET status='route_postgres', rows_written_24h=60000,
      route_threshold=60000, pause_threshold=75000, daily_limit=100000,
      source_database_count=1, sampled_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE budget_id='account';`;
  wrangler(['d1', 'execute', databaseName, '--remote', '--config', configPath, '--command', seedSql], 'Seed isolated PostgreSQL routing fixture');

  currentPhase = 'remote Worker preview startup';
  const baseUrl = await startWorker();
  const origin = baseUrl;
  currentPhase = 'direct Hyperdrive connectivity probe';
  const directProbe = await requestJson(`${baseUrl}/api/__integration/hyperdrive-direct`, {
    method: 'POST', headers: { Authorization: `Bearer ${integrationToken}` }, signal: AbortSignal.timeout(20_000),
  });
  if (!directProbe.response.ok || directProbe.body.ready !== true) {
    throw new Error(`Direct Hyperdrive connectivity probe failed (${directProbe.body.error || directProbe.body.code || `HTTP ${directProbe.response.status}`}; worker_elapsed_ms=${directProbe.body.elapsedMs ?? 'unknown'}).`);
  }
  currentPhase = 'merchant registration through Worker';
  const signup = await requestJson(`${baseUrl}/api/merchant/register`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ slug, displayName: 'Isolated batch test', password: 'isolated-postgres-batch-test-9843' }),
  });
  if (signup.response.status !== 201 || signup.body.authenticated !== true) throw new Error(`Merchant registration failed with HTTP ${signup.response.status} (${signup.body.error || 'unexpected_response'}).`);
  const setCookie = signup.response.headers.get('set-cookie') || '';
  const cookie = setCookie.split(';', 1)[0];
  const csrf = signup.body.csrfToken;
  if (!cookie || !csrf) throw new Error('Merchant registration did not return the test session and CSRF token.');
  const registeredStore = await executeD1(`SELECT store_id FROM stores WHERE slug=${sqlText(slug)}`);
  storeId = registeredStore?.[0]?.results?.[0]?.store_id;
  if (typeof storeId !== 'string' || storeId.length < 8) throw new Error('The isolated D1 signup fixture could not be resolved.');
  await executeD1(`UPDATE store_shard_assignments SET shard_key='sayyer-postgres-primary' WHERE store_id=${sqlText(storeId)} AND retired_at IS NULL`);
  await pgAdmin.begin(async tx => {
    await tx`SELECT set_config('app.tenant_id', ${storeId}, true)`;
    await tx`INSERT INTO tenant_state (tenant_id) VALUES (${storeId}) ON CONFLICT (tenant_id) DO NOTHING`;
  });
  const headers = { Origin: origin, Cookie: cookie, 'X-CSRF-Token': csrf, 'Content-Type': 'application/json' };
  currentPhase = 'create product fixture';
  const createProduct = await requestJson(`${baseUrl}/api/merchant/agent/action`, {
    method: 'POST', headers, body: JSON.stringify({ action: { type: 'create_product', name: 'Isolated batch product', sku: `IT-${runId.slice(0, 8)}`,
      description: 'Synthetic integration fixture', unitCode: 'unit', stock: 5, retailPriceMinor: 1250, wholesalePriceMinor: null, costPriceMinor: 700 } }),
  });
  if (createProduct.response.status !== 201 || !createProduct.body.productId) throw new Error(`Product fixture creation failed with HTTP ${createProduct.response.status} (${createProduct.body.error || 'unexpected_response'}).`);
  const productId = createProduct.body.productId;
  currentPhase = 'read initial workspace revision';
  const overviewBefore = await requestJson(`${baseUrl}/api/merchant/overview`, { headers: { Origin: origin, Cookie: cookie } });
  if (!overviewBefore.response.ok || !Number.isSafeInteger(Number(overviewBefore.body.revision))) throw new Error('Workspace read did not return a numeric revision.');
  const baseRevision = Number(overviewBefore.body.revision);
  const invoiceId = randomUUID();
  const batch = { batchId: randomUUID(), requestId: randomUUID(), baseRevision, invoices: [{
    invoiceId, type: 'sale', occurredAt: new Date().toISOString(), customerType: 'retail',
    items: [{ productId, quantity: 2, unitPriceMinor: 1250 }],
  }] };
  currentPhase = 'invoice batch registration';
  const firstWrite = await requestJson(`${baseUrl}/api/merchant/invoices/batch`, { method: 'POST', headers, body: JSON.stringify(batch) });
  if (firstWrite.response.status !== 200 || firstWrite.body.duplicate !== false || firstWrite.body.revision !== baseRevision + 1) {
    throw new Error(`Invoice batch registration failed with HTTP ${firstWrite.response.status} (${firstWrite.body.error || 'unexpected_response'}).`);
  }
  currentPhase = 'exact batch retry';
  const exactRetry = await requestJson(`${baseUrl}/api/merchant/invoices/batch`, { method: 'POST', headers, body: JSON.stringify(batch) });
  if (exactRetry.response.status !== 200 || exactRetry.body.duplicate !== true) throw new Error('Exact invoice batch retry was not idempotently acknowledged.');

  const stale = { batchId: randomUUID(), requestId: randomUUID(), baseRevision, invoices: [{
    invoiceId: randomUUID(), type: 'sale', occurredAt: new Date().toISOString(),
    items: [{ productId, quantity: 1, unitPriceMinor: 1250 }],
  }] };
  currentPhase = 'stale revision conflict';
  const staleWrite = await requestJson(`${baseUrl}/api/merchant/invoices/batch`, { method: 'POST', headers, body: JSON.stringify(stale) });
  if (staleWrite.response.status !== 409 || staleWrite.body.error !== 'revision_conflict') throw new Error('Stale revision did not return the expected HTTP 409.');

  const atomicBatch = { batchId: randomUUID(), requestId: randomUUID(), baseRevision: baseRevision + 1, invoices: [
    { invoiceId: randomUUID(), type: 'sale', occurredAt: new Date().toISOString(), items: [{ productId, quantity: 1, unitPriceMinor: 1250 }] },
    { invoiceId: randomUUID(), type: 'sale', occurredAt: new Date(Date.now() + 1).toISOString(), items: [{ productId, quantity: 100, unitPriceMinor: 1250 }] },
  ] };
  currentPhase = 'atomic stock conflict';
  const atomicFailure = await requestJson(`${baseUrl}/api/merchant/invoices/batch`, { method: 'POST', headers, body: JSON.stringify(atomicBatch) });
  if (atomicFailure.response.status !== 409 || atomicFailure.body.error !== 'stock_conflict') throw new Error('Insufficient stock did not reject the entire batch with HTTP 409.');
  currentPhase = 'verify atomic rollback reads';
  const overviewAfterFailure = await requestJson(`${baseUrl}/api/merchant/overview`, {
    headers: { Origin: origin, Cookie: cookie, 'X-Integration-Diagnostic-Record-ID': invoiceId },
  });
  const stockAfterFailure = overviewAfterFailure.body.products?.find(product => product.product_id === productId)?.stock_on_hand;
  const originalSale = overviewAfterFailure.body.sales?.find(sale => sale.sale_id === invoiceId && sale.status === 'completed');
  if (!originalSale?._compact || Number(stockAfterFailure) !== 3 || overviewAfterFailure.body.sales?.some(sale => atomicBatch.invoices.some(invoice => invoice.invoiceId === sale.sale_id))) {
    throw new Error('A rejected multi-invoice batch partially changed stock or appeared in reads.');
  }

  currentPhase = 'return compact invoice';
  const voidResult = await requestJson(`${baseUrl}/api/merchant/agent/action`, {
    method: 'POST', headers, body: JSON.stringify({ action: { type: 'void_sale', recordId: invoiceId } }),
  });
  if (voidResult.response.status !== 200 || voidResult.body.recordId !== invoiceId) throw new Error(`Compact invoice return failed with HTTP ${voidResult.response.status} (${voidResult.body.error || 'unexpected_response'}).`);
  currentPhase = 'verify return workspace reads';
  const overviewAfterVoid = await requestJson(`${baseUrl}/api/merchant/overview`, { headers: {
    Origin: origin, Cookie: cookie, 'X-Integration-Diagnostic-Record-ID': invoiceId,
  } });
  const returnedInvoice = overviewAfterVoid.body.sales?.find(sale => sale.sale_id === invoiceId);
  const stockAfterVoid = overviewAfterVoid.body.products?.find(product => product.product_id === productId)?.stock_on_hand;
  if (returnedInvoice?.status !== 'voided' || Number(stockAfterVoid) !== 5
    || Number(overviewAfterVoid.body.summary?.completed_sales) !== 0) {
    throw new Error(`Workspace return verification mismatch: status=${returnedInvoice?.status ?? 'missing'}, stock=${stockAfterVoid ?? 'missing'}, completed_sales=${overviewAfterVoid.body.summary?.completed_sales ?? 'missing'}.`);
  }
  currentPhase = 'verify analytics after return';
  const trend = await requestJson(`${baseUrl}/api/merchant/analytics?range=year`, { headers: { Origin: origin, Cookie: cookie } });
  const trendSales = (trend.body.points || []).reduce((sum, point) => sum + Number(point.sales_count || 0), 0);
  const trendValue = (trend.body.points || []).reduce((sum, point) => sum + Number(point.total_minor || 0), 0);
  if (!trend.response.ok || trendSales !== 0 || trendValue !== 0) throw new Error('Analytics reads included a returned compact invoice.');

  const storeLookup = await executeD1(`SELECT store_id FROM stores WHERE slug=${sqlText(slug)}`);
  storeId = storeLookup?.[0]?.results?.[0]?.store_id;
  if (typeof storeId !== 'string' || storeId.length < 8) throw new Error('The isolated merchant fixture could not be resolved for cleanup.');
  let successTrace = [];
  try {
    successTrace = formatTraceRows((await readTraceRows())
      .filter(entry => ['route-invoice-batch', 'route-workspace-overview', 'workspace-context-after-compact-read',
        'route-merchant-action', 'compact-batch-context-after-insert', 'return-context-before-legacy-lookup',
        'compact-return-context-before-lookup'].includes(entry.stage)));
  } catch { /* context telemetry must not turn a successful smoke into a failure */ }
  const contextReport = `\n## Hyperdrive route and RLS context comparison\n\n${successTrace.map(line => `- \`${line.replaceAll('`', "'")}\``).join('\n')}\n`;
  console.log(contextReport);
  if (process.env.GITHUB_STEP_SUMMARY) {
    await (await import('node:fs/promises')).appendFile(process.env.GITHUB_STEP_SUMMARY, contextReport);
  }
  testResult = { result: 'passed', target: 'nonprod', hyperdrive: 'remote worker binding',
    cases: ['signup-on-d1', 'explicit-test-only-postgres-assignment', 'batch-registration', 'exact-retry', 'revision-conflict-409', 'atomic-stock-conflict-409',
      'compact-return', 'workspace-read', 'analytics-read'] };
} catch (error) {
  const chain = [];
  for (let current = error, depth = 0; current && depth < 5; current = current.cause, depth += 1) {
    const code = /^[0-9A-Z]{5}$/u.test(String(current.code || '')) ? ` [SQLSTATE ${current.code}]` : '';
    const message = String(current.message || current).replace(/\b(?:postgres|postgresql):\/\/[^\s"'<>]+/giu, '[database URL redacted]')
      .replace(/[\r\n\t]+/gu, ' ').slice(0, 1200);
    chain.push(`${current.name || 'Error'}${code}: ${message}`);
  }
  let traceRows = [];
  if (databaseCreated) {
    try { traceRows = await readTraceRows(); }
    catch { /* trace table may be unreachable while the preview is unhealthy */ }
  }
  let focusedTrace = traceRows.slice(-20);
  if (currentPhase.includes('return')) {
    const latest = stage => [...traceRows].reverse().find(entry => entry.stage === stage);
    const earliest = stage => traceRows.find(entry => entry.stage === stage);
    const workspace = [...traceRows].reverse().find(entry => entry.stage === 'workspace-context-after-compact-read'
      && entry.detail?.record_id != null);
    focusedTrace = [
      earliest('route-invoice-batch'),
      earliest('compact-batch-compact-batch-context-after-insert'),
      [...traceRows].reverse().find(entry => entry.stage === 'route-workspace-overview'),
      workspace,
      latest('route-merchant-action'),
      latest('compact-return-return-context-before-legacy-lookup'),
      latest('compact-return-compact-return-context-before-lookup'),
      latest('compact-return-return-complete'),
    ].filter(Boolean);
  }
  const formattedFocusedTrace = formatTraceRows(focusedTrace);
  const traceSummary = formattedFocusedTrace.length
    ? `; worker_trace=${formattedFocusedTrace.join('|').slice(-3600)}` : '; worker_trace=empty_or_unreachable';
  const diagnostic = `phase=${currentPhase}; request_elapsed_ms=${lastRequestElapsedMs ?? 'unavailable'}; ${chain.join(' <- ')}${traceSummary}`;
  console.error(`Non-production Hyperdrive endpoint smoke failed: ${diagnostic}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    await (await import('node:fs/promises')).appendFile(process.env.GITHUB_STEP_SUMMARY,
      `\n## Hyperdrive invoice-batch smoke diagnostic\n\n\`${diagnostic.replaceAll('`', "'")}\`\n`);
  }
  console.log(`::error title=Hyperdrive invoice-batch smoke::${diagnostic.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`);
  throw error;
} finally {
  await stopWorker();
  if (workerLog) await workerLog.close().catch(() => {});
  if (!storeId && databaseCreated) {
    try {
      const storeLookup = await executeD1(`SELECT store_id FROM stores WHERE slug=${sqlText(slug)}`);
      storeId = storeLookup?.[0]?.results?.[0]?.store_id;
    } catch { /* registration may not have created a fixture */ }
  }
  if (storeId) {
    try {
      await pgAdmin.begin(async tx => {
        await tx`DELETE FROM tenant_invoice_voids WHERE tenant_id=${storeId}`;
        await tx`DELETE FROM tenant_invoice_batches WHERE tenant_id=${storeId}`;
        await tx`DELETE FROM sale_items WHERE tenant_id=${storeId}`;
        await tx`DELETE FROM purchase_items WHERE tenant_id=${storeId}`;
        await tx`DELETE FROM inventory_movements WHERE tenant_id=${storeId}`;
        await tx`DELETE FROM sync_receipts WHERE tenant_id=${storeId}`;
        await tx`DELETE FROM tenant_audit_events WHERE tenant_id=${storeId}`;
        await tx`DELETE FROM sales WHERE tenant_id=${storeId}`;
        await tx`DELETE FROM purchases WHERE tenant_id=${storeId}`;
        await tx`DELETE FROM products WHERE tenant_id=${storeId}`;
        await tx`DELETE FROM tenant_state WHERE tenant_id=${storeId}`;
      });
    } catch { console.error('Synthetic PostgreSQL tenant cleanup failed; review only this non-production smoke tenant before re-running.'); process.exitCode = 1; }
  }
  if (databaseCreated) {
    try {
      wrangler(['d1', 'delete', databaseName, '--skip-confirmation'], 'Delete temporary isolated control-plane D1');
      const inventory = parseJson(wrangler(['d1', 'list', '--json'], 'Verify temporary D1 cleanup').stdout, 'D1 inventory');
      if (inventory.some(record => record?.name === databaseName)) throw new Error('Temporary D1 database remains in account inventory.');
    } catch { console.error('Temporary isolated D1 cleanup did not verify; review the unique sayyer-it database name in the GitHub run summary.'); process.exitCode = 1; }
  }
  await pgAdmin.end({ timeout: 5 }).catch(() => {});
  await rm(configPath, { force: true });
  await rm(tempDir, { recursive: true, force: true });
}
if (testResult && process.exitCode !== 1) console.log(JSON.stringify({ ...testResult, cleanup: 'verified' }));
