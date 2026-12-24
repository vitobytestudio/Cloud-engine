import { writeFile } from 'node:fs/promises';
import path from 'node:path';

process.on('uncaughtException', error => {
  const message = (error instanceof Error ? error.message : 'Production resource resolution failed.')
    .replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  console.log(`::error title=Sayyer resource preflight failed::${message}`);
  process.exit(1);
});

const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
const apiToken = process.env.CLOUDFLARE_API_TOKEN;
if (!accountId || !apiToken) throw new Error('Cloudflare deployment credentials are not configured.');

const initialShardKey = process.env.SAYYER_INITIAL_TENANT_SHARD_KEY || 'sayyer-primary';
if (!/^[a-z0-9][a-z0-9-]{0,46}[a-z0-9]$/u.test(initialShardKey)
  || initialShardKey.startsWith('sayyer-postgres-')) {
  throw new Error('Production tenant shard must be a valid D1 shard key.');
}

const apiRoot = `https://api.cloudflare.com/client/v4/accounts/${accountId}`;
async function cloudflare(pathname, options = {}) {
  const response = await fetch(`${apiRoot}${pathname}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${apiToken}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  let payload;
  try { payload = await response.json(); } catch { throw new Error(`Cloudflare API returned invalid JSON (${response.status}).`); }
  if (!response.ok || payload.success !== true) {
    const codes = Array.isArray(payload.errors) ? payload.errors.map(error => error?.code).filter(Number.isFinite).slice(0, 3).join(',') : '';
    throw new Error(`Cloudflare API request failed for ${pathname} (HTTP ${response.status}${codes ? `, code ${codes}` : ''}).`);
  }
  return payload.result;
}

const workersSubdomainResult = await cloudflare('/workers/subdomain');
const subdomain = workersSubdomainResult?.subdomain;
if (typeof subdomain !== 'string' || !/^[a-z0-9-]+$/u.test(subdomain)) {
  throw new Error('A workers.dev subdomain is not enabled on this Cloudflare account.');
}
const preferredWorkerName = process.env.SAYYER_WORKER_NAME;
if (preferredWorkerName && !/^[a-z0-9][a-z0-9-]{0,56}[a-z0-9]$/u.test(preferredWorkerName)) {
  throw new Error('Configured Sayyer Worker name is invalid.');
}
const scripts = await cloudflare('/workers/scripts?per_page=100');
if (!Array.isArray(scripts)) throw new Error('Cloudflare Worker inventory response was unexpected.');
const occupiedNames = new Set(scripts.map(script => script.id).filter(name => typeof name === 'string'));
const workerName = preferredWorkerName || 'sayyer';
if (occupiedNames.has(workerName)) {
  console.log(`Reusing the configured Sayyer Worker name ${workerName}; deployment will update this account-owned Worker.`);
}

const resolveOnly = process.argv.includes('--resolve-only');
const databases = [];
for (let page = 1; page <= 20; page += 1) {
  const result = await cloudflare(`/d1/database?page=${page}&per_page=100`);
  if (!Array.isArray(result)) throw new Error('Cloudflare D1 inventory response was unexpected.');
  databases.push(...result);
  if (result.length < 100) break;
}
async function ensureDatabase(name) {
  const existing = databases.find(database => database.name === name);
  if (existing) return existing.uuid;
  if (resolveOnly) throw new Error(`Required D1 database ${name} is missing; refusing to create it in resolve-only mode.`);
  const created = await cloudflare('/d1/database', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
  const id = created?.uuid;
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/iu.test(id)) throw new Error('Cloudflare did not return a valid D1 database id.');
  return id;
}

const controlPlaneId = await ensureDatabase('sayyer-control-plane');
const tenantShardId = await ensureDatabase('sayyer-tenant-shard-primary');
const tenantShard02Id = await ensureDatabase('sayyer-tenant-shard-02');
const kvNamespaces = await cloudflare('/storage/kv/namespaces?per_page=1000');
if (!Array.isArray(kvNamespaces)) throw new Error('Cloudflare KV namespace inventory response was unexpected.');
let tenantCache = kvNamespaces.find(namespace => namespace?.title === 'sayyer-tenant-cache');
if (!tenantCache) {
  if (resolveOnly) throw new Error('Required KV namespace sayyer-tenant-cache is missing; refusing to create it in resolve-only mode.');
  tenantCache = await cloudflare('/storage/kv/namespaces', {
    method: 'POST',
    body: JSON.stringify({ title: 'sayyer-tenant-cache' }),
  });
}
if (typeof tenantCache?.id !== 'string' || !/^[a-f0-9-]{32,36}$/iu.test(tenantCache.id)) {
  throw new Error('Cloudflare did not return a valid tenant-cache KV namespace id.');
}
const origin = `https://${workerName}.${subdomain}.workers.dev`;
const pagesProject = process.env.SAYYER_PAGES_PROJECT || 'prime-sayyer';
if (!/^[a-z0-9][a-z0-9-]{0,55}[a-z0-9]$/u.test(pagesProject)) throw new Error('Configured Pages project name is invalid.');
const pagesOrigin = `https://${pagesProject}.pages.dev`;
const legacyPagesOrigin = 'https://sayyer-public-site.pages.dev';
const config = `name = "${workerName}"
main = "worker.js"
compatibility_date = "2026-11-29"
compatibility_flags = ["nodejs_compat"]
workers_dev = true

[vars]
ADMIN_ORIGIN = "${pagesOrigin}"
ADMIN_ORIGINS = "${pagesOrigin},${legacyPagesOrigin},${origin}"
CLOUDFLARE_ACCOUNT_ID = "${accountId}"
INITIAL_TENANT_SHARD_KEY = "${initialShardKey}"
FIELD_ENCRYPTION_ACTIVE_VERSION = "1"

[ai]
binding = "AI"

[[d1_databases]]
binding = "CONTROL_PLANE_DB"
database_name = "sayyer-control-plane"
database_id = "${controlPlaneId}"
migrations_dir = "database/control-plane-migrations"

[[d1_databases]]
binding = "TENANT_DATA_DB"
database_name = "sayyer-tenant-shard-primary"
database_id = "${tenantShardId}"
migrations_dir = "database/tenant-shard-migrations"

[[d1_databases]]
binding = "TENANT_DATA_DB_02"
database_name = "sayyer-tenant-shard-02"
database_id = "${tenantShard02Id}"
migrations_dir = "database/tenant-shard-migrations"

[[kv_namespaces]]
binding = "TENANT_CACHE"
id = "${tenantCache.id}"
`;
const root = path.resolve('platform-core');
await writeFile(path.join(root, 'wrangler.production.generated.toml'), config, { mode: 0o600 });
if (process.env.GITHUB_OUTPUT) {
  const { appendFile } = await import('node:fs/promises');
  await appendFile(process.env.GITHUB_OUTPUT, `control_plane_id=${controlPlaneId}\ntenant_shard_id=${tenantShardId}\ntenant_shard_02_id=${tenantShard02Id}\ntenant_cache_id=${tenantCache.id}\npublic_url=${origin}\nworker_name=${workerName}\n`);
}
console.log(`Prepared Sayyer production D1 shard and KV bindings for ${origin}; resource IDs were recorded as workflow outputs.`);
