const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
const apiToken = process.env.CLOUDFLARE_API_TOKEN;
if (!accountId || !/^[0-9a-f]{32}$/iu.test(accountId) || !apiToken) {
  throw new Error('Cloudflare credentials are not configured.');
}

const apiRoot = `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts`;
async function api(path = '', method = 'GET') {
  const response = await fetch(`${apiRoot}${path}`, {
    method,
    headers: { Authorization: `Bearer ${apiToken}`, 'Content-Type': 'application/json' },
  });
  let body;
  try { body = await response.json(); } catch { body = null; }
  if (!response.ok || body?.success !== true) {
    throw new Error(`Cloudflare Worker API request failed (HTTP ${response.status}).`);
  }
  return body.result;
}

async function workerNames() {
  const names = new Set();
  for (let page = 1; page <= 20; page += 1) {
    const result = await api(`?page=${page}&per_page=100`);
    if (!Array.isArray(result)) throw new Error('Cloudflare Worker inventory response was unexpected.');
    for (const worker of result) if (typeof worker?.id === 'string') names.add(worker.id);
    if (result.length < 100) break;
  }
  return names;
}

const current = await workerNames();
if (!current.has('sayyer')) throw new Error('Canonical Sayyer Worker was not found; legacy Worker was left untouched.');
if (!current.has('sayyer-platform')) {
  console.log('::notice title=Legacy Worker::sayyer-platform was already absent; canonical sayyer remains deployed.');
} else {
  await api('/sayyer-platform', 'DELETE');
  const remaining = await workerNames();
  if (remaining.has('sayyer-platform')) throw new Error('Legacy Sayyer Worker deletion could not be verified.');
  if (!remaining.has('sayyer')) throw new Error('Canonical Sayyer Worker is missing after legacy retirement.');
  console.log('::notice title=Legacy Worker::sayyer-platform was deleted; canonical sayyer remains deployed.');
}
