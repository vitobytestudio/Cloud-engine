import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(root, 'scripts', 'protect-backup.mjs');
const dir = await mkdtemp(path.join(os.tmpdir(), 'qatra-backup-test-'));
const key = 'Synthetic-only-backup-key-with-more-than-32-characters';
const run = (mode, input, output, secret = key) => spawnSync(process.execPath, [script, mode, input, output], {
  encoding: 'utf8', env: { ...process.env, QATRA_BACKUP_ENCRYPTION_KEY: secret },
});
try {
  const plain = path.join(dir, 'source.sql');
  const encrypted = path.join(dir, 'source.sql.enc');
  const restored = path.join(dir, 'restored.sql');
  const content = Buffer.from('INSERT INTO app_state VALUES (1, \'قطرة synthetic\');\n');
  await writeFile(plain, content);
  const encrypt = run('encrypt', plain, encrypted);
  assert.equal(encrypt.status, 0, encrypt.stderr);
  await assert.rejects(readFile(plain), { code: 'ENOENT' }, 'plaintext export must be removed after encryption');
  const envelope = await readFile(encrypted);
  assert.equal(envelope.subarray(0, 6).toString(), 'QATRA1');
  const decrypt = run('decrypt', encrypted, restored);
  assert.equal(decrypt.status, 0, decrypt.stderr);
  assert.deepEqual(await readFile(restored), content);

  const wrongOutput = path.join(dir, 'wrong.sql');
  assert.notEqual(run('decrypt', encrypted, wrongOutput, 'Wrong synthetic key with enough characters').status, 0);
  const tampered = path.join(dir, 'tampered.enc');
  const changed = Buffer.from(envelope);
  changed[changed.length - 1] ^= 1;
  await writeFile(tampered, changed);
  assert.notEqual(run('decrypt', tampered, path.join(dir, 'tampered.sql')).status, 0);
  console.log('Qatra encrypted-backup tests passed: removal of plaintext, authenticated round-trip, wrong-key and tamper rejection.');
} finally {
  await rm(dir, { recursive: true, force: true });
}
