import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const base = new URL('https://qatra-water-shop.vitobytestudio.workers.dev');
const statePath = process.env.QATRA_STATE_FILE;
const cookiePath = process.env.QATRA_SESSION_FILE;
if (!statePath || !cookiePath) throw new Error('Protected snapshot and session-cookie file paths are required.');
const before = JSON.parse(await readFile(statePath, 'utf8'));
const cookie = (await readFile(cookiePath, 'utf8')).trim();
const response = await fetch(new URL('/api/state', base), {
  headers: { cookie, 'cache-control': 'no-store' }, signal: AbortSignal.timeout(45_000),
});
if (!response.ok) throw new Error(`Read-only Qatra state verification returned HTTP ${response.status}.`);
const payload = await response.json();
assert.ok(payload?.state, 'Qatra returned no state after the source Worker was frozen.');
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
assert.equal(digest(payload.state), digest(before), 'Qatra state changed while the Worker was being frozen; migration is blocked.');
console.log('Source snapshot is unchanged after the old Qatra Worker became read-only.');
