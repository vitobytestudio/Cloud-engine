import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';

const pin = process.env.SHOP_PIN || '';
const base = new URL(process.env.QATRA_SOURCE_URL || 'https://qatra-water-shop.vitobytestudio.workers.dev');
const outputPath = process.env.QATRA_STATE_FILE;
const cookiePath = process.env.QATRA_SESSION_FILE;
if (!outputPath || !cookiePath) throw new Error('Set protected QATRA_STATE_FILE and QATRA_SESSION_FILE output paths.');
if (base.protocol !== 'https:' || base.hostname !== 'qatra-water-shop.vitobytestudio.workers.dev' || base.pathname !== '/') {
  throw new Error('The source must be the fixed HTTPS Qatra Worker origin.');
}
if (pin.length < 12 || pin.length > 128) throw new Error('The existing Qatra PIN must satisfy Sayyer’s 12-character account password minimum; no credential value was logged.');

async function request(path, init = {}) {
  try { return await fetch(new URL(path, base), { ...init, signal: AbortSignal.timeout(45_000) }); }
  catch { throw new Error('Qatra source endpoint could not be reached.'); }
}
const login = await request('/api/login', {
  method: 'POST', headers: { origin: base.origin, 'content-type': 'application/json' },
  body: JSON.stringify({ pin }),
});
if (!login.ok) throw new Error(`Qatra login failed with HTTP ${login.status}; response contents were suppressed.`);
const setCookies = typeof login.headers.getSetCookie === 'function' ? login.headers.getSetCookie() : [login.headers.get('set-cookie') || ''];
const cookie = setCookies.map(value => value.split(';', 1)[0]).find(value => value.startsWith('qatra_session='));
if (!cookie) throw new Error('Qatra did not issue the expected authenticated session.');
const stateResponse = await request('/api/state', { headers: { cookie, 'cache-control': 'no-store' } });
if (!stateResponse.ok) throw new Error(`Qatra state read failed with HTTP ${stateResponse.status}; response contents were suppressed.`);
const state = await stateResponse.json();
assert.ok(state?.state && Array.isArray(state.state.products) && Array.isArray(state.state.sales) && Array.isArray(state.state.purchases),
  'Qatra source did not return the expected complete business snapshot.');
const snapshot = JSON.stringify(state.state);
if (Buffer.byteLength(snapshot) > 20_000_000) throw new Error('Qatra state exceeds the established 20 MB application limit.');
await writeFile(outputPath, `${snapshot}\n`, { mode: 0o600, flag: 'wx' });
await writeFile(cookiePath, `${cookie}\n`, { mode: 0o600, flag: 'wx' });
console.log(`Fetched a protected Qatra snapshot: ${state.state.products.length} products, ${state.state.sales.length} sales, ${state.state.purchases.length} purchases. Secret values are not logged.`);
