import { writeFile } from 'node:fs/promises';
import path from 'node:path';

const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
const apiToken = process.env.CLOUDFLARE_API_TOKEN;
if (!accountId || !apiToken) throw new Error('Cloudflare deployment credentials are not configured.');

const tenantBackend = process.env.SAYYER_TENANT_DATA_BACKEND || 'd1';
if (!['d1', 'postgres'].includes(tenantBackend)) throw new Error('SAYYER_TENANT_DATA_BACKEND must be d1 or postgres.');
const hyperdriveId = process.env.CLOUDFLARE_HYPERDRIVE_ID;
if (tenantBackend === 'postgres'
  && (process.env.SAYYER_POSTGRES_CUTOVER_APPROVED !== 'yes'
    || !hyperdriveId || !/^[A-Za-z0-9_-]{8,64}$/u.test(hyperdriveId))) {
  throw new Error('Production PostgreSQL requires an explicit cutover approval and Hyperdrive ID; D1 remains the safe default.');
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
  if (!response.ok || payload.success !== true) throw new Error(`Cloudflare API request failed (${response.status}).`);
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
const origin = `https://${workerName}.${subdomain}.workers.dev`;
const tenantBackendVar = tenantBackend === 'postgres' ? 'TENANT_DATA_BACKEND = "postgres"\n' : '';
const hyperdriveBinding = tenantBackend === 'postgres'
  ? `\n[[hyperdrive]]\nbinding = "TENANT_POSTGRES"\nid = "${hyperdriveId}"\n`
  : '';
const config = `name = "${workerName}"
main = "worker.js"
compatibility_date = "2026-11-29"
compatibility_flags = ["nodejs_compat"]
workers_dev = true

[assets]
directory = "../platform-concept/site"
binding = "ASSETS"
run_worker_first = true

[vars]
ADMIN_ORIGIN = "${origin}"
${tenantBackendVar}CLOUDFLARE_ACCOUNT_ID = "${accountId}"
INITIAL_TENANT_SHARD_KEY = "sayyer-primary"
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
${hyperdriveBinding}`;
const root = path.resolve('platform-core');
await writeFile(path.join(root, 'wrangler.production.generated.toml'), config, { mode: 0o600 });
if (process.env.GITHUB_OUTPUT) {
  const { appendFile } = await import('node:fs/promises');
  await appendFile(process.env.GITHUB_OUTPUT, `control_plane_id=${controlPlaneId}\ntenant_shard_id=${tenantShardId}\npublic_url=${origin}\nworker_name=${workerName}\n`);
}
console.log(`Prepared Sayyer production bindings for ${origin}. Database IDs were recorded as workflow outputs.`);
