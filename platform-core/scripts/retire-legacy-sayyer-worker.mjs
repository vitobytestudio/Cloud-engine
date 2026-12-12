const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
const apiToken = process.env.CLOUDFLARE_API_TOKEN;
if (!accountId || !/^[0-9a-f]{32}$/iu.test(accountId) || !apiToken) {
  throw new Error('Cloudflare credentials are not configured.');
}

const apiRoot = `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts`;
async function requestWorker(name, method = 'GET') {
  const response = await fetch(`${apiRoot}/${encodeURIComponent(name)}`, {
    method,
    headers: { Authorization: `Bearer ${apiToken}` },
  });
  let body;
  try { body = await response.json(); } catch { body = null; }
  return { response, body };
}

const canonical = await requestWorker('sayyer');
if (!canonical.response.ok || canonical.body?.success !== true) {
  throw new Error(`Canonical Sayyer Worker could not be verified (HTTP ${canonical.response.status}).`);
}

const legacy = await requestWorker('sayyer-platform');
if (legacy.response.status === 404) {
  console.log('::notice title=Legacy Worker::sayyer-platform was already absent; canonical sayyer remains deployed.');
} else {
  if (!legacy.response.ok || legacy.body?.success !== true) {
    throw new Error(`Legacy Sayyer Worker could not be checked (HTTP ${legacy.response.status}).`);
  }
  const deleted = await requestWorker('sayyer-platform', 'DELETE');
  if (!deleted.response.ok || deleted.body?.success !== true) {
    throw new Error(`Legacy Sayyer Worker deletion failed (HTTP ${deleted.response.status}); no other Worker was targeted.`);
  }
  const verify = await requestWorker('sayyer-platform');
  if (verify.response.status !== 404) {
    throw new Error(`Legacy Sayyer Worker deletion could not be verified (HTTP ${verify.response.status}).`);
  }
  console.log('::notice title=Legacy Worker::sayyer-platform was deleted; canonical sayyer remains deployed.');
}
