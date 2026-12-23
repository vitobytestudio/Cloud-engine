const token = process.env.CLOUDFLARE_API_TOKEN;
const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
if (!token || !accountId) {
  console.error('::error::Cloudflare credentials are not configured for isolated D1 cleanup.');
  process.exit(1);
}

const apiRoot = `https://api.cloudflare.com/client/v4/accounts/${accountId}`;
async function api(path, options = {}) {
  const response = await fetch(`${apiRoot}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.success !== true) {
    throw new Error(`Cloudflare D1 API request failed (${response.status}).`);
  }
  return payload.result;
}

async function listDatabases() {
  const databases = [];
  for (let page = 1; page <= 100; page += 1) {
    const result = await api(`/d1/database?page=${page}&per_page=100`);
    if (!Array.isArray(result) || result.some(database => typeof database?.name !== 'string' || typeof database?.uuid !== 'string')) {
      throw new Error('Unexpected D1 inventory response.');
    }
    databases.push(...result);
    if (result.length < 100) return databases;
  }
  throw new Error('D1 inventory exceeded the safe pagination limit.');
}

// These exact, random-suffix names are emitted only by isolated Sayyer test/probe
// scripts. Production and merchant D1 names do not match any pattern here.
const disposablePatterns = [
  /^sayyer-drill-(?:control|tenant)-[0-9a-f]{32}$/iu,
  /^sayyer-batch-[0-9a-f]{18}$/iu,
  /^sayyer-capacity-[0-9a-f]{20}$/iu,
  /^sayyer-pressure-[0-9a-f]{18}$/iu,
  /^sayyer-capacity-probe-(?:[0-9]{1,20}|manual)$/iu,
];
const isDisposable = name => disposablePatterns.some(pattern => pattern.test(name));
let inventory;
try {
  inventory = await listDatabases();
} catch {
  console.error('::error::Could not safely enumerate D1 databases; no resources were deleted.');
  process.exit(1);
}

const candidates = inventory.filter(database => isDisposable(database.name));
let deleted = 0;
let failures = 0;
for (const database of candidates) {
  try {
    await api(`/d1/database/${encodeURIComponent(database.uuid)}`, { method: 'DELETE' });
    deleted += 1;
  } catch {
    failures += 1;
  }
}

let remaining;
try {
  remaining = (await listDatabases()).filter(database => isDisposable(database.name)).length;
} catch {
  console.error('::error::Could not verify isolated D1 cleanup; inspect the account inventory manually.');
  process.exit(1);
}
console.log(`::notice title=Isolated D1 cleanup::matched=${candidates.length};deleted=${deleted};remaining=${remaining};failures=${failures}. Only exact-name disposable Sayyer test databases were targeted; production and merchant shards were excluded.`);
if (remaining !== 0 || failures !== 0) process.exitCode = 1;
