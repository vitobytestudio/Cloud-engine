import assert from 'node:assert/strict';
import qatra from '../src/index.js';
import { readFile } from 'node:fs/promises';

const wranglerConfig = await readFile(new URL('../wrangler.toml', import.meta.url), 'utf8');
assert.match(wranglerConfig, /run_worker_first\s*=\s*\["\/\*"\]/u,
  'the migration redirect must run before static assets on every old Qatra route');

const request = (path, method = 'GET') => new Request(`https://qatra-water-shop.example${path}`, { method });

const oldModeRedirect = await qatra.fetch(request('/'), {
  QATRA_MIGRATION_TARGET: 'https://sayyer.vitobytestudio.workers.dev/s/qatra-water',
  ASSETS: { fetch: async () => new Response('old app') },
});
assert.equal(oldModeRedirect.status, 308, 'the old Qatra page redirects permanently after verified cutover');
assert.equal(oldModeRedirect.headers.get('location'), 'https://sayyer.vitobytestudio.workers.dev/s/qatra-water');

const blockedWrite = await qatra.fetch(request('/api/state', 'PUT'), {
  QATRA_MIGRATION_TARGET: 'https://sayyer.vitobytestudio.workers.dev/s/qatra-water',
  DB: { prepare() { throw new Error('read-only cutover must not touch the source DB'); } },
});
assert.equal(blockedWrite.status, 410, 'the old Worker rejects writes after cutover without touching D1');
assert.equal((await blockedWrite.json()).error, 'read_only_after_migration');
const blockedLogin = await qatra.fetch(new Request('https://qatra-water-shop.example/api/login', {
  method: 'POST', headers: { origin: 'https://qatra-water-shop.example', 'content-type': 'application/json' },
  body: JSON.stringify({ pin: 'must-not-touch-database' }),
}), { QATRA_MIGRATION_TARGET: 'https://sayyer.vitobytestudio.workers.dev/s/qatra-water', DB: { prepare() { throw new Error('read-only cutover must block login writes before D1 access'); } } });
assert.equal(blockedLogin.status, 410, 'the old Worker blocks login mutations too, without touching the source D1');

const wrongSayyerPath = await qatra.fetch(request('/'), {
  QATRA_MIGRATION_TARGET: 'https://sayyer.vitobytestudio.workers.dev/qatra/',
  ASSETS: { fetch: async () => new Response('must not serve') },
});
assert.equal(wrongSayyerPath.status, 503, 'the old Worker refuses the obsolete custom-template path');

const unsafeTarget = await qatra.fetch(request('/'), {
  QATRA_MIGRATION_TARGET: 'http://untrusted.example/s/qatra-water',
  ASSETS: { fetch: async () => new Response('must not serve') },
});
assert.equal(unsafeTarget.status, 503, 'an invalid migration destination fails closed');

console.log('Qatra cutover guard tests passed.');
