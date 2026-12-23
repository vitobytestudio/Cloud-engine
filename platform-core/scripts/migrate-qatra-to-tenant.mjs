import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { convertQatraState } from './prepare-qatra-tenant-import.mjs';

process.on('uncaughtException', error => {
  const message = (error instanceof Error ? error.message : 'Qatra tenant import failed.')
    .replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  console.log(`::error title=Qatra tenant import failed::${message}`);
  process.exit(1);
});

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const coreDir = path.resolve(scriptDir, '..');
const statePath = process.env.QATRA_STATE_FILE;
const importDir = process.env.QATRA_IMPORT_DIR;
const pin = process.env.SHOP_PIN || '';
const apiToken = process.env.CLOUDFLARE_API_TOKEN || process.env.CF_API_TOKEN || '';
const sayyer = new URL(process.env.SAYYER_URL || '');
const sourceUrl = new URL('https://qatra-water-shop.vitobytestudio.workers.dev');
if (!statePath || !importDir || !apiToken || !process.env.CLOUDFLARE_ACCOUNT_ID) throw new Error('Protected source snapshot, import workspace, and Cloudflare credentials are required.');
if (pin.length < 12 || pin.length > 128 || /[\u0000-\u001f\u007f]/u.test(pin)) throw new Error('The existing Qatra PIN does not meet Sayyer’s account-password policy; no credential value was logged.');
if (sayyer.protocol !== 'https:' || !sayyer.hostname.startsWith('sayyer.') || !sayyer.hostname.endsWith('.workers.dev')) {
  throw new Error('The Sayyer production Worker URL is invalid.');
}
const origin = sayyer.origin;
const configPath = path.join(coreDir, 'wrangler.production.generated.toml');
const wrangler = args => execFileSync('npx', ['--yes', 'wrangler@4.173.1', ...args], {
  cwd: coreDir, env: process.env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 128 * 1024 * 1024,
});
const sqlQuote = value => `'${String(value).replaceAll("'", "''")}'`;
function rowsFromWrangler(output) {
  let parsed;
  try { parsed = JSON.parse(output); } catch { throw new Error('Sayyer D1 returned an unreadable response; provider output was suppressed.'); }
  const results = Array.isArray(parsed) ? parsed.flatMap(batch => batch?.results || []) : parsed?.results || [];
  if (!Array.isArray(results)) throw new Error('Sayyer D1 returned an unexpected result shape.');
  return results;
}
function query(database, sql) {
  const output = wrangler(['d1', 'execute', database, '--remote', '--config', configPath, '--command', sql, '--json']);
  return rowsFromWrangler(output);
}
function digest(rows) { return createHash('sha256').update(JSON.stringify(rows)).digest('hex'); }
function one(rows, label) {
  if (rows.length !== 1) throw new Error(`Expected one ${label} row in Sayyer D1; found ${rows.length}.`);
  return rows[0];
}
function cookieFrom(response) {
  const values = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [response.headers.get('set-cookie') || ''];
  return values.map(value => value.split(';', 1)[0]).find(value => value.startsWith('__Host-sayyer_merchant=')) || '';
}
async function readJson(response) {
  try { return await response.json(); } catch { return {}; }
}

const state = JSON.parse(await readFile(statePath, 'utf8'));
const displayName = typeof state?.shop?.name === 'string' ? state.shop.name.trim() : '';
if (!displayName || displayName.length < 2 || displayName.length > 100) throw new Error('Qatra’s shop name cannot be used as the standard Sayyer workspace name.');
// Validate that the complete snapshot can be represented before creating a tenant account.
convertQatraState(state, '00000000-0000-4000-8000-000000000001');

async function post(pathname, body) {
  try {
    return await fetch(new URL(pathname, sayyer), {
      method: 'POST', headers: { Origin: origin, 'content-type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(45_000),
    });
  } catch { throw new Error('Sayyer account endpoint could not be reached.'); }
}
let accountResponse = await post('/api/merchant/login', { slug: 'qatra-water', password: pin });
let account = await readJson(accountResponse);
let cookie = cookieFrom(accountResponse);
if (accountResponse.status === 401) {
  accountResponse = await post('/api/merchant/register', {
    slug: 'qatra-water', displayName,
    ...(typeof state.shop.owner === 'string' && state.shop.owner.trim() ? { ownerName: state.shop.owner.trim() } : {}),
    ...(typeof state.shop.ownerContact === 'string' && state.shop.ownerContact.trim() ? { ownerContact: state.shop.ownerContact.trim() } : {}),
    password: pin,
  });
  account = await readJson(accountResponse);
  cookie = cookieFrom(accountResponse);
}
if (!accountResponse.ok || !cookie || account?.authenticated !== true || account?.store?.slug !== 'qatra-water') {
  throw new Error(`Could not create or authenticate the standard Sayyer qatra-water workspace (HTTP ${accountResponse.status}); response details were suppressed.`);
}
if (account.store.displayName !== displayName) throw new Error('An existing Sayyer qatra-water workspace has a different name; refusing to merge into it.');
const csrfToken = account.csrfToken;
if (typeof csrfToken !== 'string' || !csrfToken) throw new Error('Sayyer did not issue a valid protected merchant session.');

const storeRows = query('sayyer-control-plane', `SELECT s.store_id, s.slug, s.display_name, s.status, a.shard_key, d.binding_name
  FROM stores s JOIN store_shard_assignments a ON a.store_id=s.store_id AND a.retired_at IS NULL
  JOIN data_shards d ON d.shard_key=a.shard_key WHERE s.slug='qatra-water';`);
const store = one(storeRows, 'qatra-water merchant');
if (store.slug !== 'qatra-water' || store.display_name !== displayName || ['suspended', 'cancelled'].includes(store.status)) {
  throw new Error('Sayyer’s qatra-water workspace identity or status does not match the expected new account.');
}
const tenantId = String(store.store_id || '');
if (!/^[0-9a-f-]{36}$/iu.test(tenantId)) throw new Error('Sayyer returned an invalid tenant ID.');
const database = store.binding_name === 'TENANT_DATA_DB' ? 'sayyer-tenant-shard-primary'
  : store.binding_name === 'TENANT_DATA_DB_02' ? 'sayyer-tenant-shard-02' : '';
if (!database) throw new Error('Sayyer qatra-water account is assigned to an unsupported data backend.');
const tenantSql = sqlQuote(tenantId);
const { groups, manifest } = convertQatraState(state, tenantId);
await mkdir(importDir, { recursive: true, mode: 0o700 });
for (const [index, statements] of groups.entries()) {
  const file = path.join(importDir, `${String(index + 1).padStart(5, '0')}.sql`);
  await writeFile(file, `${statements.join('\n')}\n`, { mode: 0o600, flag: 'wx' });
}
const manifestPath = path.join(importDir, 'manifest.json');
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600, flag: 'wx' });

const existingRows = query(database, `SELECT
  (SELECT COUNT(*) FROM tenant_state WHERE tenant_id=${tenantSql}) AS tenant_count,
  (SELECT COUNT(*) FROM products WHERE tenant_id=${tenantSql}) AS products,
  (SELECT COUNT(*) FROM sales WHERE tenant_id=${tenantSql}) AS sales,
  (SELECT COUNT(*) FROM sale_items WHERE tenant_id=${tenantSql}) AS sale_items,
  (SELECT COUNT(*) FROM purchases WHERE tenant_id=${tenantSql}) AS purchases,
  (SELECT COUNT(*) FROM purchase_items WHERE tenant_id=${tenantSql}) AS purchase_items,
  (SELECT COUNT(*) FROM inventory_movements WHERE tenant_id=${tenantSql}) AS movements;`);
const existing = one(existingRows, 'tenant data inventory');
if (Number(existing.tenant_count) !== 1) throw new Error('Sayyer tenant data has not been initialized; import is blocked.');
const importedAlready = Number(existing.products) === manifest.counts.products
  && Number(existing.sales) === manifest.counts.sales && Number(existing.sale_items) === manifest.counts.saleItems
  && Number(existing.purchases) === manifest.counts.purchases && Number(existing.purchase_items) === manifest.counts.purchaseItems
  && Number(existing.movements) === manifest.counts.inventoryMovements;
const emptyTenant = ['products', 'sales', 'sale_items', 'purchases', 'purchase_items', 'movements'].every(key => Number(existing[key]) === 0);
if (!importedAlready && !emptyTenant) throw new Error('The Sayyer qatra-water tenant is neither empty nor a complete prior import; refusing to overwrite or merge its data.');
if (emptyTenant) {
  const files = (await import('node:fs/promises')).readdir;
  const chunks = (await files(importDir)).filter(file => /^\d{5}\.sql$/u.test(file)).sort();
  for (const file of chunks) wrangler(['d1', 'execute', database, '--remote', '--yes', '--config', configPath, '--file', path.join(importDir, file)]);
}

const productRows = query(database, `SELECT product_id, sku, name, description, unit_code, currency,
  retail_price_minor, wholesale_price_minor, cost_price_minor, stock_on_hand, active
  FROM products WHERE tenant_id=${tenantSql} ORDER BY product_id;`).map(row => [String(row.product_id), row.sku ?? null,
  String(row.name), String(row.description), String(row.unit_code), String(row.currency), Number(row.retail_price_minor),
  row.wholesale_price_minor == null ? null : Number(row.wholesale_price_minor), row.cost_price_minor == null ? null : Number(row.cost_price_minor),
  Number(row.stock_on_hand), Number(row.active)]);
const saleRows = query(database, `SELECT s.sale_id, s.customer_type, s.occurred_at, i.line_number, i.product_id,
  i.product_name_snapshot, i.quantity, i.unit_price_minor, i.unit_cost_minor
  FROM sales s JOIN sale_items i ON i.tenant_id=s.tenant_id AND i.sale_id=s.sale_id
  WHERE s.tenant_id=${tenantSql} ORDER BY s.sale_id, i.line_number;`).map(row => [String(row.sale_id), String(row.customer_type),
  String(row.occurred_at), Number(row.line_number), String(row.product_id), String(row.product_name_snapshot), Number(row.quantity),
  Number(row.unit_price_minor), row.unit_cost_minor == null ? null : Number(row.unit_cost_minor)]);
const purchaseRows = query(database, `SELECT p.purchase_id, p.supplier_name, p.occurred_at, i.line_number, i.product_id,
  i.product_name_snapshot, i.quantity, i.unit_cost_minor
  FROM purchases p JOIN purchase_items i ON i.tenant_id=p.tenant_id AND i.purchase_id=p.purchase_id
  WHERE p.tenant_id=${tenantSql} ORDER BY p.purchase_id, i.line_number;`).map(row => [String(row.purchase_id), String(row.supplier_name),
  String(row.occurred_at), Number(row.line_number), String(row.product_id), String(row.product_name_snapshot), Number(row.quantity),
  Number(row.unit_cost_minor)]);
assert.equal(digest(productRows), manifest.rowHashes.products, 'Sayyer product data differs from Qatra.');
assert.equal(digest(saleRows), manifest.rowHashes.sales, 'Sayyer sales history differs from Qatra.');
assert.equal(digest(purchaseRows), manifest.rowHashes.purchases, 'Sayyer purchase history differs from Qatra.');
const totals = one(query(database, `SELECT
  (SELECT COUNT(*) FROM products WHERE tenant_id=${tenantSql}) AS products,
  (SELECT COUNT(*) FROM sales WHERE tenant_id=${tenantSql}) AS sales,
  (SELECT COUNT(*) FROM sale_items WHERE tenant_id=${tenantSql}) AS sale_items,
  (SELECT COUNT(*) FROM purchases WHERE tenant_id=${tenantSql}) AS purchases,
  (SELECT COUNT(*) FROM purchase_items WHERE tenant_id=${tenantSql}) AS purchase_items,
  (SELECT COUNT(*) FROM inventory_movements WHERE tenant_id=${tenantSql}) AS movements,
  (SELECT COALESCE(SUM(i.quantity*i.unit_price_minor),0) FROM sale_items i WHERE i.tenant_id=${tenantSql}) AS sales_minor,
  (SELECT COALESCE(SUM(i.quantity*i.unit_cost_minor),0) FROM purchase_items i WHERE i.tenant_id=${tenantSql}) AS purchases_minor;`), 'final tenant totals');
for (const [key, expected] of Object.entries({ ...manifest.counts, sales_minor: manifest.totalsMinor.sales, purchases_minor: manifest.totalsMinor.purchases })) {
  const column = key === 'sales' ? 'sales' : key === 'purchases' ? 'purchases' : key === 'saleItems' ? 'sale_items'
    : key === 'purchaseItems' ? 'purchase_items' : key === 'inventoryMovements' ? 'movements' : key;
  assert.equal(Number(totals[column]), expected, `Sayyer count/total ${key} differs from the source snapshot.`);
}
const overviewResponse = await fetch(new URL('/api/merchant/overview', sayyer), {
  headers: { Origin: origin, cookie, 'cache-control': 'no-store' }, signal: AbortSignal.timeout(45_000),
});
if (!overviewResponse.ok) throw new Error(`Sayyer standard merchant workspace verification failed with HTTP ${overviewResponse.status}.`);
const overview = await overviewResponse.json();
if (overview.store?.slug !== 'qatra-water' || overview.store?.displayName !== displayName
  || Number(overview.stats?.product_count) !== manifest.counts.products) throw new Error('The standard Sayyer template does not show the imported qatra workspace.');
console.log(JSON.stringify({ status: 'verified', workspace: '/s/qatra-water', template: 'standard Sayyer merchant template',
  products: manifest.counts.products, sales: manifest.counts.sales, purchases: manifest.counts.purchases,
  saleItems: manifest.counts.saleItems, purchaseItems: manifest.counts.purchaseItems,
  sourceStateSha256: manifest.sourceStateSha256, rowHashes: manifest.rowHashes,
  precision: manifest.precision, destinationDatabase: database, sourceDatabaseDeleted: false }));
