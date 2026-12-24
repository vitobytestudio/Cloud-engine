import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

const source = await readFile(new URL('../site/merchant.js', import.meta.url), 'utf8');
const browserAuditSource = await readFile(new URL('./browser-audit.mjs', import.meta.url), 'utf8');
const merchantStyles = (await Promise.all(['merchant.css', 'merchant-agent-ui.css', 'merchant-pos.css', 'merchant-analytics.css']
  .map(file => readFile(new URL(`../site/${file}`, import.meta.url), 'utf8')))).join('\n');
const publicLanding = await readFile(new URL('../site/index.html', import.meta.url), 'utf8');
const landingScript = await readFile(new URL('../site/landing.js', import.meta.url), 'utf8');
const constantsStart = source.indexOf('const OUTBOX_CRYPTO_VERSION');
const rawReadStart = source.indexOf('function readRawOutbox', constantsStart);
const deriveStart = source.indexOf('async function deriveOfflineDataKey');
const offlineRecordStart = source.indexOf('async function readOfflineRecord', deriveStart);
assert.ok(constantsStart >= 0 && rawReadStart > constantsStart, 'outbox encryption helpers exist in merchant.js');
assert.ok(deriveStart >= 0 && offlineRecordStart > deriveStart, 'password-derived key helper exists in merchant.js');

const sandbox = {
  crypto: webcrypto,
  TextEncoder,
  TextDecoder,
  Uint8Array,
  btoa: value => Buffer.from(value, 'binary').toString('base64'),
  atob: value => Buffer.from(value, 'base64').toString('binary'),
  encodeBytes: bytes => Buffer.from(bytes).toString('base64'),
  PASSWORD_PBKDF2_ITERATIONS: 600000,
  offlineDataKey: null,
};
vm.runInNewContext(`${source.slice(constantsStart, rawReadStart)}\n${source.slice(deriveStart, offlineRecordStart)}\nglobalThis.auditApi = { deriveOfflineDataKey, encryptOutboxPayload, decryptOutboxPayload };`, sandbox);
const { deriveOfflineDataKey, encryptOutboxPayload, decryptOutboxPayload } = sandbox.auditApi;
const salt = webcrypto.getRandomValues(new Uint8Array(16));
const payload = {
  cachedWorkspace: { store: { slug: 'audit-store' }, products: [{ name: 'Sensitive merchant record' }] },
  invoices: [{ invoiceId: 'invoice-audit', amountMinor: 987654 }],
  pendingActions: [{ actionId: 'action-audit', customerName: 'Sensitive customer' }],
};
const key = await deriveOfflineDataKey('StrongAuditPassword-2026', salt);
const envelope = await encryptOutboxPayload('audit-store', payload, key);
const secondEnvelope = await encryptOutboxPayload('audit-store', payload, key);
assert.equal(envelope.version, 1, 'ciphertext envelope is versioned');
assert.notEqual(envelope.iv, secondEnvelope.iv, 'every encryption uses a fresh random IV');
assert.deepEqual(JSON.parse(JSON.stringify(await decryptOutboxPayload('audit-store', envelope, key))), payload,
  'correct password-derived key decrypts a representative workspace, invoice, and pending-action payload');
const ciphertextBytes = Uint8Array.from(atob(envelope.ciphertext), character => character.charCodeAt(0));
const rawStorageRecord = JSON.stringify({ storeSlug: 'audit-store', cryptoVersion: envelope.version, encryptedPayload: envelope });
for (const sensitiveValue of ['Sensitive merchant record', 'Sensitive customer', 'invoice-audit', 'cachedWorkspace', 'pendingActions']) {
  assert.equal(rawStorageRecord.includes(sensitiveValue), false, `raw IndexedDB envelope excludes ${sensitiveValue}`);
}
await assert.rejects(async () => decryptOutboxPayload('audit-store', envelope,
  await deriveOfflineDataKey('WrongAuditPassword', salt)), 'a wrong password-derived key cannot decrypt the envelope');
const modified = ciphertextBytes.slice();
modified[modified.length - 1] ^= 1;
const tamperedEnvelope = { ...envelope, ciphertext: btoa(String.fromCharCode(...modified)) };
await assert.rejects(() => decryptOutboxPayload('audit-store', tamperedEnvelope, key), 'AES-GCM rejects ciphertext tampering');
await assert.rejects(() => decryptOutboxPayload('different-store', envelope, key), 'authenticated additional data prevents moving ciphertext between merchant stores');
assert.match(source, /if \(!offlineDataKey && hasSensitiveOutboxData\(raw\)\) throw new Error\('local_encryption_migration_required'\)/,
  'legacy plaintext records are not served to the app before password-authenticated migration');
assert.match(source, /if \(hasSensitiveOutboxData\(row\) \|\| row\.offlineAuth\?\.scheme === 'pbkdf2-aes-gcm-v1'\) throw new Error\('local_encryption_locked'\)/,
  'sensitive data cannot be newly persisted in plaintext when no encryption key is available');
assert.match(source, /async function setOfflineLocked[\s\S]*if \(locked\) offlineDataKey = null;/,
  'locking clears the in-memory encryption key after persisting lock metadata');
assert.match(source, /const expectedRaw = structuredClone\(raw\)[\s\S]*JSON\.stringify\(current\) !== JSON\.stringify\(expectedRaw\)[\s\S]*outbox_write_conflict/,
  'IndexedDB writes preserve an immutable comparison snapshot, detecting cross-tab races without mutator aliasing');
assert.match(source, /valid cloud cookie is sufficient to restore the online workspace[\s\S]*const localDataLocked = Boolean\(localAuth\?\.salt && !offlineDataKey\)/,
  'a valid cloud session restores the dashboard without requiring a second password solely to unlock local encryption');
assert.match(source, /if \(localDataLocked\)[\s\S]*return;\s*}\s*await syncInvoiceOutbox\(\)/,
  'encrypted local operations are not synced without their in-memory password-derived key');
assert.match(source, /encryptedDataLocked[\s\S]*العمليات المحلية المشفّرة مقفلة[\s\S]*لم تُحذف/,
  'the dashboard distinguishes encrypted local data from an unavailable cloud session and confirms it remains intact');
assert.match(source, /async function hydrateOfflineWorkspace\(\)[\s\S]*const \{ auth, snapshot \} = await readOfflineRecord\(pageSlug\)[\s\S]*if \(!snapshot\?\.store\) return false;[\s\S]*enterOfflineWorkspace\(snapshot\)/,
  'offline fallback passes a decrypted cached snapshot and gracefully rejects incomplete local records');
assert.match(source, /async function setOfflineLocked[\s\S]*storeInfo\?\.slug \|\| pageSlug/,
  'pre-session password unlock can update its workspace lock state using the URL slug before storeInfo is populated');
assert.match(browserAuditSource, /two users retain separate IndexedDB records in one browser profile[\s\S]*first user's password cannot decrypt the second user's cache[\s\S]*second user's password decrypts only the second user's cached data/,
  'browser audit checks distinct account records and cross-user encryption isolation in a shared profile');
assert.match(source, /local_encryption_locked', 'local_encryption_migration_required'[\s\S]*لم يُؤكَّد هذا التغيير/,
  'an action blocked by missing local encryption prompts password sign-in and explicitly warns it was not confirmed');
assert.doesNotMatch(merchantStyles, /ReemKufi|reem-kufi/u,
  'merchant dashboard headings and cards no longer depend on the bulky Reem Kufi face');
assert.match(publicLanding, /class="button button-small button-outline header-login" href="\/login" data-i18n="navLogin"/,
  'the platform homepage exposes a dedicated sign-in link in the header');
assert.match(landingScript, /navLogin:'تسجيل الدخول'[\s\S]*navLogin:'Sign in'[\s\S]*navLogin:'Se connecter'/,
  'header login label is localized in Arabic, English, and French');
assert.match(browserAuditSource, /inventoryCards[\s\S]*phone inventory uses uncluttered product cards[\s\S]*cost and profit details are collapsed until requested/,
  'browser audit validates mobile product cards and collapsible unit-cost and profit details');
console.log('Security audit passed: encrypted-at-rest envelope, per-write IV, password derivation, wrong-key rejection, tamper detection, workspace binding, and legacy plaintext guards.');
