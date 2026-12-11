import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decryptField, encryptField, fieldKeyringFromEnv } from '../field-crypto.js';

function base64url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

const keyV1 = base64url(crypto.getRandomValues(new Uint8Array(32)));
const keyV2 = base64url(crypto.getRandomValues(new Uint8Array(32)));
const context = 'control-plane:store:tenant_test_0001:owner_contact';

test('encrypts and decrypts Arabic UTF-8 field values with randomized AES-GCM nonces', async () => {
  const keyring = { 1: keyV1 };
  const first = await encryptField('مدير المتجر — contact@example.test', { activeVersion: 1, keyring, context });
  const second = await encryptField('مدير المتجر — contact@example.test', { activeVersion: 1, keyring, context });
  assert.equal(first.keyVersion, 1);
  assert.match(first.ciphertext, /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u);
  assert.notEqual(first.ciphertext, second.ciphertext, 'fresh nonces must make repeated encryptions distinct');
  assert.equal(await decryptField(first.ciphertext, { keyVersion: first.keyVersion, keyring, context }), 'مدير المتجر — contact@example.test');
  assert.doesNotMatch(first.ciphertext, /contact@example\.test|مدير المتجر/u);
});

test('supports a long high-entropy text secret with punctuation through stable SHA-256 key derivation', async () => {
  const textSecret = 'sayyer.random-owner-key.with-punctuation!2026-very-long';
  const keyring = { 1: textSecret };
  const encrypted = await encryptField('protected owner data', { activeVersion: 1, keyring, context });
  assert.equal(await decryptField(encrypted.ciphertext, { keyVersion: 1, keyring, context }), 'protected owner data');
  await assert.rejects(encryptField('x', { activeVersion: 1, keyring: { 1: 'too-short' }, context }), /at least 32 UTF-8 bytes/u);
});

test('binds ciphertext to record/field context and detects tampering or metadata mismatch', async () => {
  const keyring = { 1: keyV1 };
  const encrypted = await encryptField('sensitive-value', { activeVersion: 1, keyring, context });
  await assert.rejects(decryptField(encrypted.ciphertext, { keyVersion: 1, keyring, context: 'control-plane:store:other:owner_contact' }));
  await assert.rejects(decryptField(encrypted.ciphertext, { keyVersion: 2, keyring, context }));
  const pieces = encrypted.ciphertext.split('.');
  pieces[2] = `${pieces[2].slice(0, -1)}${pieces[2].endsWith('A') ? 'B' : 'A'}`;
  await assert.rejects(decryptField(pieces.join('.'), { keyVersion: 1, keyring, context }));
});

test('supports key rotation by decrypting old versions while encrypting with the new active version', async () => {
  const old = await encryptField('value-before-rotation', { activeVersion: 1, keyring: { 1: keyV1 }, context });
  const keyring = { 1: keyV1, 2: keyV2 };
  const current = await encryptField('value-after-rotation', { activeVersion: 2, keyring, context });
  assert.equal(current.keyVersion, 2);
  assert.equal(await decryptField(old.ciphertext, { keyVersion: old.keyVersion, keyring, context }), 'value-before-rotation');
  assert.equal(await decryptField(current.ciphertext, { keyVersion: current.keyVersion, keyring, context }), 'value-after-rotation');
});

test('loads versioned keyring entries from Worker secret bindings', () => {
  const keyring = fieldKeyringFromEnv({
    FIELD_ENCRYPTION_KEY_V1: keyV1,
    FIELD_ENCRYPTION_KEY_V2: keyV2,
    SESSION_SECRET: 'not-a-field-key',
    FIELD_ENCRYPTION_KEY_V0: 'ignored',
  });
  assert.deepEqual(Object.keys(keyring).sort(), ['1', '2']);
  assert.equal(keyring[1], keyV1);
});
