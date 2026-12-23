import assert from 'node:assert/strict';
import { randomBytes, scryptSync, createCipheriv, createDecipheriv, timingSafeEqual } from 'node:crypto';
import { readFile, rm, writeFile } from 'node:fs/promises';

const [mode, inputPath, outputPath] = process.argv.slice(2);
const passphrase = process.env.QATRA_BACKUP_ENCRYPTION_KEY || '';
const magic = Buffer.from('QATRA1');
if (!['encrypt', 'decrypt'].includes(mode) || !inputPath || !outputPath) {
  throw new Error('Usage: node protect-backup.mjs <encrypt|decrypt> <input> <output>');
}
if (passphrase.length < 32) throw new Error('QATRA_BACKUP_ENCRYPTION_KEY must contain at least 32 characters.');

function derive(salt) {
  return scryptSync(passphrase, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
}
function decrypt(envelope) {
  const headerLength = 6 + 16 + 12 + 16;
  if (envelope.length <= headerLength || !envelope.subarray(0, 6).equals(magic)) throw new Error('Backup format is invalid or unsupported.');
  const salt = envelope.subarray(6, 22);
  const nonce = envelope.subarray(22, 34);
  const tag = envelope.subarray(34, 50);
  const decipher = createDecipheriv('aes-256-gcm', derive(salt), nonce);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(envelope.subarray(headerLength)), decipher.final()]);
}

if (mode === 'encrypt') {
  const plaintext = await readFile(inputPath);
  if (!plaintext.length) throw new Error('Refusing to encrypt an empty D1 export.');
  const salt = randomBytes(16);
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', derive(salt), nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const envelope = Buffer.concat([magic, salt, nonce, cipher.getAuthTag(), ciphertext]);
  const verified = decrypt(envelope);
  assert.equal(timingSafeEqual(verified, plaintext), true, 'Encrypted backup failed its local decrypt-and-compare check.');
  await writeFile(outputPath, envelope, { mode: 0o600, flag: 'wx' });
  await rm(inputPath, { force: true });
  console.log('Encrypted, authenticated backup created and locally verified; plaintext export removed.');
} else {
  const envelope = await readFile(inputPath);
  const plaintext = decrypt(envelope);
  await writeFile(outputPath, plaintext, { mode: 0o600, flag: 'wx' });
  console.log('Backup authenticated and decrypted successfully.');
}
