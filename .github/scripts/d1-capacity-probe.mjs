import { appendFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const mode = process.argv[2];
const token = process.env.CLOUDFLARE_API_TOKEN;
const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const targetName = process.env.PROBE_DATABASE_NAME || `sayyer-capacity-probe-${process.env.GITHUB_RUN_ID || 'manual'}`;
const configPath = path.resolve('platform-core/wrangler.capacity-probe.generated.toml');
const sqlDir = path.join(process.env.RUNNER_TEMP || '/tmp', 'sayyer-capacity-probe');
const root = `https://api.cloudflare.com/client/v4/accounts/${account}`;
if (!['create', 'generate', 'verify', 'cleanup'].includes(mode)) throw new Error('Unknown D1 capacity probe mode.');

async function api(pathname, options = {}) {
  const response = await fetch(root + pathname, { ...options, headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  } });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.success !== true) throw new Error(`Cloudflare D1 probe request failed (${response.status}).`);
  return payload.result;
}
async function listDatabases() {
  const databases = [];
  for (let page = 1; page <= 20; page += 1) {
    const result = await api(`/d1/database?page=${page}&per_page=100`);
    if (!Array.isArray(result)) throw new Error('Unexpected D1 inventory during capacity probe.');
    databases.push(...result);
    if (result.length < 100) break;
  }
  return databases;
}
function writeEnv(key, value) {
  return appendFile(process.env.GITHUB_ENV, `${key}=${value}\n`);
}

if (mode === 'create') {
  if (!token || !account) throw new Error('Cloudflare test credentials are not configured.');
  const current = await listDatabases();
  if (current.length >= 10) throw new Error('No Free-plan D1 slot available; test database was not created.');
  if (current.some(database => database.name === targetName)) throw new Error('Capacity probe database name already exists; refusing to reuse it.');
  const created = await api('/d1/database', { method: 'POST', body: JSON.stringify({ name: targetName }) });
  if (typeof created?.uuid !== 'string') throw new Error('Cloudflare did not return a D1 UUID.');
  const config = `name = "sayyer-capacity-probe"\nmain = "worker.js"\ncompatibility_date = "2026-11-29"\n\n[[d1_databases]]\nbinding = "TENANT_DATA_DB"\ndatabase_name = "${targetName}"\ndatabase_id = "${created.uuid}"\nmigrations_dir = "database/tenant-shard-migrations"\n`;
  await writeEnv('PROBE_DATABASE_NAME', targetName);
  await writeEnv('PROBE_DATABASE_ID', created.uuid);
  await writeFile(configPath, config, { mode: 0o600 });
  console.log(`Created isolated D1 capacity probe; ${current.length} account databases existed before the temporary database.`);
}

if (mode === 'generate') {
  // 50 invoices × 40 item lines: 6,150 logical row changes in the current sale path.
  const invoices = 50;
  const lines = 40;
  const tenantId = 'capacity-probe-tenant';
  await rm(sqlDir, { recursive: true, force: true });
  const fs = await import('node:fs/promises');
  await fs.mkdir(sqlDir, { recursive: true, mode: 0o700 });
  const seed = [`INSERT INTO tenant_state (tenant_id) VALUES ('${tenantId}');`];
  for (let product = 0; product < lines; product += 1) {
    const id = `probe-product-${String(product).padStart(2, '0')}`;
    seed.push(`INSERT INTO products (tenant_id, product_id, name, retail_price_minor, stock_on_hand) VALUES ('${tenantId}', '${id}', 'Probe product ${product}', 100, 1000000);`);
  }
  await writeFile(path.join(sqlDir, 'seed.sql'), `${seed.join('\n')}\n`, { mode: 0o600 });
  for (let invoice = 0; invoice < invoices; invoice += 1) {
    const saleId = `probe-sale-${String(invoice).padStart(4, '0')}`;
    const idempotencyKey = `probe-idempotency-${String(invoice).padStart(4, '0')}`;
    const sql = [`INSERT INTO sales (tenant_id, sale_id, occurred_at, created_by, idempotency_key) VALUES ('${tenantId}', '${saleId}', '2026-11-29T00:00:00.000Z', 'capacity-probe', '${idempotencyKey}');`];
    for (let product = 0; product < lines; product += 1) {
      const productId = `probe-product-${String(product).padStart(2, '0')}`;
      sql.push(`INSERT INTO sale_items (tenant_id, sale_id, line_number, product_id, product_name_snapshot, quantity, unit_price_minor) SELECT '${tenantId}', '${saleId}', ${product}, '${productId}', 'Probe product ${product}', 1, 100 WHERE EXISTS (SELECT 1 FROM sales WHERE tenant_id = '${tenantId}' AND sale_id = '${saleId}');`);
      sql.push(`UPDATE products SET stock_on_hand = stock_on_hand - 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE tenant_id = '${tenantId}' AND product_id = '${productId}' AND active = 1 AND stock_on_hand >= 1 AND EXISTS (SELECT 1 FROM sales WHERE tenant_id = '${tenantId}' AND sale_id = '${saleId}');`);
      sql.push(`INSERT INTO inventory_movements (tenant_id, movement_id, product_id, quantity_delta, reason, source_id, actor_id, occurred_at) SELECT '${tenantId}', '${saleId}-move-${String(product).padStart(2, '0')}', '${productId}', -1, 'sale', '${saleId}', 'capacity-probe', '2026-11-29T00:00:00.000Z' WHERE changes() = 1;`);
    }
    sql.push(`UPDATE tenant_state SET revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE tenant_id = '${tenantId}' AND EXISTS (SELECT 1 FROM sales WHERE tenant_id = '${tenantId}' AND sale_id = '${saleId}');`);
    sql.push(`INSERT INTO tenant_audit_events (tenant_id, event_id, actor_id, action, request_id) SELECT '${tenantId}', '${saleId}-audit', 'capacity-probe', 'sale.created', '${idempotencyKey}' WHERE changes() = 1;`);
    await writeFile(path.join(sqlDir, `invoice-${String(invoice).padStart(4, '0')}.sql`), `${sql.join('\n')}\n`, { mode: 0o600 });
  }
  await writeEnv('PROBE_SQL_DIR', sqlDir);
  console.log(`Generated ${invoices} individual synthetic invoice batches with ${lines} lines each; no real merchant data is included.`);
}

if (mode === 'verify') {
  const databaseId = process.env.PROBE_DATABASE_ID;
  if (!databaseId) throw new Error('Temporary D1 ID is missing; cannot verify probe.');
  const result = await api(`/d1/database/${databaseId}/query`, {
    method: 'POST',
    body: JSON.stringify({
      sql: `SELECT
        (SELECT COUNT(*) FROM tenant_state WHERE tenant_id='capacity-probe-tenant') AS tenants,
        (SELECT COUNT(*) FROM products WHERE tenant_id='capacity-probe-tenant') AS products,
        (SELECT COUNT(*) FROM sales WHERE tenant_id='capacity-probe-tenant') AS sales,
        (SELECT COUNT(*) FROM sale_items WHERE tenant_id='capacity-probe-tenant') AS sale_items,
        (SELECT COUNT(*) FROM inventory_movements WHERE tenant_id='capacity-probe-tenant') AS movements,
        (SELECT COUNT(*) FROM tenant_audit_events WHERE tenant_id='capacity-probe-tenant') AS audits,
        (SELECT revision FROM tenant_state WHERE tenant_id='capacity-probe-tenant') AS revision`,
      params: [],
    }),
  });
  const row = result?.[0]?.results?.[0];
  const expected = { tenants: 1, products: 40, sales: 50, sale_items: 2000, movements: 2000, audits: 50, revision: 50 };
  if (!row || Object.entries(expected).some(([key, value]) => Number(row[key]) !== value)) {
    throw new Error(`Synthetic write verification failed; expected ${JSON.stringify(expected)}.`);
  }
  const inventories = await listDatabases();
  const database = inventories.find(item => item.uuid === databaseId);
  if (!database) throw new Error('Temporary D1 disappeared before cleanup.');
  const elapsed = Number(process.env.PROBE_EXECUTION_MS || 0);
  const sizeMiB = ((Number(database.file_size) || 0) / 1_048_576).toFixed(3);
  const report = [
    '# Isolated Sayyer D1 capacity smoke test', '',
    '- Target: temporary D1 with the production Sayyer tenant schema; production and other merchant databases were not written.',
    '- Synthetic load: 50 sale invoices × 40 lines = 2,000 lines; approximately 6,150 logical row mutations using the current schema pattern.',
    `- Verified: ${row.sales} invoices, ${row.sale_items} lines, ${row.movements} inventory movements, ${row.audits} audit rows; all counts and tenant revision matched expectations.`,
    `- D1 migration + batch execution duration recorded by the runner: ${elapsed} ms. Temporary database file size after the test: ${sizeMiB} MiB.`,
    '- This is a bounded smoke/throughput sample, not proof of 500,000 invoices/day; production account-wide quotas and peak concurrency need separate measurement.',
    '- The temporary database is deleted by the final cleanup step; the deployed database schemas remain untouched.',
  ].join('\n');
  await writeFile(process.env.GITHUB_STEP_SUMMARY, report);
  console.log(`::notice title=Isolated D1 smoke test::50 invoices / 2,000 lines verified; runner duration ${elapsed} ms; temporary DB size ${sizeMiB} MiB.`);
}

if (mode === 'cleanup') {
  const databaseId = process.env.PROBE_DATABASE_ID;
  try {
    if (databaseId && token && account) {
      await api(`/d1/database/${databaseId}`, { method: 'DELETE' });
      const remaining = (await listDatabases()).some(database => database.uuid === databaseId);
      if (remaining) throw new Error('Temporary D1 still appears in the account after deletion.');
      console.log('Temporary D1 capacity probe database deleted and absence verified.');
    } else {
      console.log('No temporary D1 was created; cleanup skipped.');
    }
  } finally {
    await rm(configPath, { force: true });
    await rm(sqlDir, { recursive: true, force: true });
  }
}
