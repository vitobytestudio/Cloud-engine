#!/usr/bin/env node
const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID || '';
const TOKEN = process.env.CLOUDFLARE_API_TOKEN || '';
const CONFIRM = process.env.CONFIRM_DELETION || '';
const REQUIRED_CONFIRMATION = 'DELETE NEXUS AND NAKSAB PERMANENTLY';
const API_ROOT = 'https://api.cloudflare.com/client/v4';
const PLATFORMS = [
  { name: 'Nexus', worker: 'nexus', database: 'nexus_db', kvTitle: 'nexus-cache', url: 'https://nexus.vitobytestudio.workers.dev/api/health' },
  { name: 'Naksab', worker: 'naksab', database: 'naksab-db', kvTitle: 'naksab-cache', url: 'https://naksab.vitobytestudio.workers.dev/api/health' },
];

function fail(message) { throw new Error(message); }
async function api(path, { method = 'GET' } = {}) {
  const response = await fetch(`${API_ROOT}/accounts/${encodeURIComponent(ACCOUNT_ID)}${path}`, {
    method,
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
  });
  const body = await response.json().catch(() => null);
  if (response.status === 404 && method === 'DELETE') return { missing: true };
  if (!response.ok || body?.success !== true) {
    const errors = Array.isArray(body?.errors) ? body.errors.map(error => error.code).filter(Boolean).join(',') : '';
    fail(`Cloudflare ${method} ${path} failed (HTTP ${response.status}${errors ? `; code ${errors}` : ''}).`);
  }
  return body;
}
async function listPages(path, resultKey = 'result') {
  const rows = [];
  for (let page = 1; page <= 100; page += 1) {
    const separator = path.includes('?') ? '&' : '?';
    const body = await api(`${path}${separator}per_page=100&page=${page}`);
    if (!Array.isArray(body[resultKey])) fail(`Cloudflare inventory response for ${path} was invalid.`);
    rows.push(...body[resultKey]);
    const totalPages = Number(body.result_info?.total_pages);
    if (Number.isFinite(totalPages) ? page >= totalPages : body[resultKey].length < 100) return rows;
  }
  fail(`Cloudflare inventory for ${path} exceeded the pagination limit.`);
}
function exactOne(rows, predicate, description) {
  const matching = rows.filter(predicate);
  if (matching.length > 1) fail(`More than one exact ${description} match was found; refusing deletion.`);
  return matching[0] || null;
}

async function main() {
  if (CONFIRM !== REQUIRED_CONFIRMATION) fail('Exact permanent-deletion confirmation was not supplied.');
  if (!/^[0-9a-f]{32}$/iu.test(ACCOUNT_ID) || !TOKEN) fail('Cloudflare credentials are missing or invalid.');

  const [workers, databases, namespaces] = await Promise.all([
    listPages('/workers/scripts'),
    listPages('/d1/database'),
    listPages('/storage/kv/namespaces'),
  ]);
  const inventory = PLATFORMS.map(platform => ({
    ...platform,
    workerRow: exactOne(workers, row => (row?.id || row?.name || row?.script_name) === platform.worker, `${platform.name} Worker`),
    databaseRow: exactOne(databases, row => row?.name === platform.database, `${platform.name} D1 database`),
    namespaceRow: exactOne(namespaces, row => row?.title === platform.kvTitle, `${platform.name} KV namespace`),
  }));
  console.log('Preflight inventory (no identifiers or customer data):');
  for (const item of inventory) console.log(`${item.name}: Worker=${item.workerRow ? 'present' : 'absent'}, D1=${item.databaseRow ? 'present' : 'absent'}, KV=${item.namespaceRow ? 'present' : 'absent'}`);

  // Disable public entry points first, then erase their backing stores.
  for (const item of inventory) {
    if (!item.workerRow) continue;
    await api(`/workers/scripts/${encodeURIComponent(item.worker)}`, { method: 'DELETE' });
    console.log(`${item.name}: Worker script deleted.`);
  }
  for (const item of inventory) {
    if (!item.databaseRow) continue;
    const databaseId = item.databaseRow.uuid;
    if (typeof databaseId !== 'string' || !/^[0-9a-f-]{36}$/iu.test(databaseId)) fail(`${item.name}: D1 identifier is invalid; refusing deletion.`);
    await api(`/d1/database/${encodeURIComponent(databaseId)}`, { method: 'DELETE' });
    console.log(`${item.name}: D1 database and its stored data deleted.`);
  }
  for (const item of inventory) {
    if (!item.namespaceRow) continue;
    const namespaceId = item.namespaceRow.id;
    if (typeof namespaceId !== 'string' || !/^[0-9a-f]{32}$/iu.test(namespaceId)) fail(`${item.name}: KV namespace identifier is invalid; refusing deletion.`);
    await api(`/storage/kv/namespaces/${encodeURIComponent(namespaceId)}`, { method: 'DELETE' });
    console.log(`${item.name}: KV namespace and its values deleted.`);
  }

  const linkResults = await Promise.all(PLATFORMS.map(async platform => {
    try {
      const response = await fetch(platform.url, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
      return { platform: platform.name, status: response.status };
    } catch { return { platform: platform.name, status: 'unreachable' }; }
  }));
  for (const result of linkResults) {
    console.log(`${result.platform}: public Worker URL check=${result.status}.`);
    if (result.status === 200) fail(`${result.platform} public endpoint still returns HTTP 200 after deletion.`);
  }
  console.log('Cloudflare retirement completed. Source files and GitHub Actions definitions must be removed separately from the repository.');
}

main().catch(error => {
  console.error(`::error::Permanent platform retirement stopped: ${String(error?.message || error).replace(/[\r\n]/gu, ' ')}`);
  process.exitCode = 1;
});
