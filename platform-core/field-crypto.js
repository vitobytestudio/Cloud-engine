const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const VERSION_PREFIX = 'v';

function encodeBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

function decodeBase64Url(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/u.test(value)) throw new Error('Invalid base64url value');
  const normalized = value.replaceAll('-', '+').replaceAll('_', '/');
  const binary = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4));
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  if (encodeBase64Url(bytes) !== value) throw new Error('Non-canonical base64url value');
  return bytes;
}

function validateContext(context) {
  if (typeof context !== 'string' || context.length < 1 || context.length > 256 || /[\u0000-\u001f\u007f]/u.test(context)) {
    throw new TypeError('A stable, non-empty field encryption context is required');
  }
}

function aadFor(version, context) {
  return encoder.encode(`cloud-engine:field:${version}:${context}`);
}

function envelopeVersion(envelope) {
  const match = /^v([1-9]\d*)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/u.exec(envelope);
  if (!match) throw new Error('Malformed encrypted field envelope');
  const version = Number(match[1]);
  if (!Number.isSafeInteger(version)) throw new Error('Unsupported encrypted field version');
  return { version, nonce: match[2], ciphertext: match[3] };
}

async function importAesKey(keyMaterial) {
  if (typeof keyMaterial !== 'string' || keyMaterial.length === 0) throw new Error('Field encryption key material is required');
  let raw;
  try {
    const decoded = decodeBase64Url(keyMaterial);
    if (decoded.byteLength === 32) raw = decoded;
  } catch {
    // A high-entropy text secret may also be used; derive a fixed-size AES key below.
  }
  if (!raw) {
    const materialBytes = encoder.encode(keyMaterial);
    if (materialBytes.byteLength < 32) throw new Error('Field encryption key material must be at least 32 UTF-8 bytes');
    const domainSeparated = encoder.encode(`cloud-engine:field-key:v1:${keyMaterial}`);
    raw = new Uint8Array(await crypto.subtle.digest('SHA-256', domainSeparated));
  }
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** Encrypt one UTF-8 field. Keep the returned keyVersion beside the envelope in D1. */
export async function encryptField(plaintext, { activeVersion, keyring, context }) {
  validateContext(context);
  if (typeof plaintext !== 'string') throw new TypeError('Only string fields can be encrypted');
  const plaintextBytes = encoder.encode(plaintext);
  if (plaintextBytes.byteLength > 16_384) throw new RangeError('Encrypted fields are limited to 16 KiB');
  if (!Number.isSafeInteger(activeVersion) || activeVersion < 1) throw new TypeError('Invalid active encryption key version');
  const encodedKey = keyring?.[activeVersion];
  if (typeof encodedKey !== 'string') throw new Error(`Missing field encryption key version ${activeVersion}`);
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const key = await importAesKey(encodedKey);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: aadFor(activeVersion, context), tagLength: 128 }, key, plaintextBytes));
  return {
    ciphertext: `${VERSION_PREFIX}${activeVersion}.${encodeBase64Url(nonce)}.${encodeBase64Url(ciphertext)}`,
    keyVersion: activeVersion,
  };
}

/** Decrypt only when both the envelope and separate D1 key-version column agree. */
export async function decryptField(envelope, { keyVersion, keyring, context }) {
  validateContext(context);
  if (!Number.isSafeInteger(keyVersion) || keyVersion < 1) throw new TypeError('Invalid stored encryption key version');
  const parsed = envelopeVersion(envelope);
  if (parsed.version !== keyVersion) throw new Error('Encrypted field key-version mismatch');
  const encodedKey = keyring?.[keyVersion];
  if (typeof encodedKey !== 'string') throw new Error(`Missing field encryption key version ${keyVersion}`);
  const nonce = decodeBase64Url(parsed.nonce);
  const ciphertext = decodeBase64Url(parsed.ciphertext);
  if (nonce.byteLength !== 12 || ciphertext.byteLength < 16) throw new Error('Malformed encrypted field payload');
  const key = await importAesKey(encodedKey);
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce, additionalData: aadFor(keyVersion, context), tagLength: 128 }, key, ciphertext);
  return decoder.decode(plaintext);
}

/** Parse versioned base64url Worker Secret values without ever persisting the key. */
export function fieldKeyringFromEnv(env) {
  const keyring = Object.create(null);
  for (const [name, value] of Object.entries(env)) {
    const match = /^FIELD_ENCRYPTION_KEY_V([1-9]\d*)$/u.exec(name);
    if (!match || typeof value !== 'string') continue;
    const version = Number(match[1]);
    if (!Number.isSafeInteger(version)) throw new Error('Invalid field encryption key version');
    keyring[version] = value;
  }
  return keyring;
}
