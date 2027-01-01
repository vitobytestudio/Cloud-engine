import { encryptField, fieldKeyringFromEnv } from './field-crypto.js';
import { hasConfiguredAiProvider, merchantAgentAudioReply, merchantAgentReply } from './merchant-agent.js';
import { D1InvoiceBatchError, listD1CompactInvoices, recordD1InvoiceBatch, summarizeD1CompactInvoices,
  trendD1CompactInvoices, voidD1CompactInvoice } from './database/invoice-batch-d1.js';
import { MAX_DISTINCT_PRODUCTS_PER_BATCH, MAX_INVOICES_PER_BATCH } from './database/invoice-batch.js';
import { d1TenantWritesAllowed } from './database/d1-write-budget.js';
import { createD1MerchantDebt, listD1MerchantDebts, recordD1MerchantDebtPayment, voidD1MerchantDebt } from './database/debts-d1.js';
import { getPromotionEndTime, resolveMerchantAccess } from './subscription-access.js';
import { applyD1MerchantAction, MerchantActionError } from './database/merchant-action-d1.js';
import {
  initializeTenantData, removeTenantDataRegistry, selectTenantD1Shard, selectTenantShardForRegistration,
  tenantDataBackendConfigured, tenantD1DatabaseForStore,
} from './database/tenant-data-backend.js';


const encoder = new TextEncoder();
const decoder = new TextDecoder();
const COOKIE = '__Host-sayyer_merchant';
const SESSION_TTL = 8 * 60 * 60;
const PASSWORD_ITERATIONS = 100_000;
const MERCHANT_LOGIN_MAX_ATTEMPTS = 5;
const MERCHANT_LOGIN_WINDOW_SECONDS = 15 * 60;
const MERCHANT_LOGIN_BLOCK_SECONDS = 30 * 60;
const MAX_JSON_BYTES = 12_000;
const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
const DAILY_AI_MESSAGE_LIMIT = 250;
const DAY_MS = 24 * 60 * 60 * 1000;
const RESERVED_SLUGS = new Set(['admin', 'api', 'assets', 'login', 'signup', 'settings', 'help', 'support', 's', 'www']);

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    ...headers,
  } });
}
function encode(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}
function decode(value) {
  const normalized = value.replaceAll('-', '+').replaceAll('_', '/');
  return Uint8Array.from(atob(normalized + '='.repeat((4 - normalized.length % 4) % 4)), c => c.charCodeAt(0));
}
function equal(a, b) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i += 1) difference |= a[i] ^ b[i];
  return difference === 0;
}
async function mac(secret, value) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(value)));
}
async function sign(payload, secret) {
  const body = encode(encoder.encode(JSON.stringify(payload)));
  return `${body}.${encode(await mac(secret, body))}`;
}
function readCookie(request) {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === COOKIE) return part.slice(at + 1).trim();
  }
  return null;
}
function originAllowed(request, env) {
  const configuredOrigins = String(env.ADMIN_ORIGINS || env.ADMIN_ORIGIN || '').split(',').map(value => value.trim()).filter(Boolean);
  try {
    const actual = new URL(request.url).origin;
    return configuredOrigins.some(value => {
      const expected = new URL(value).origin;
      return actual === expected && request.headers.get('Origin') === expected;
    });
  } catch { return false; }
}
function csrfAllowed(request, session, env) {
  const supplied = encoder.encode(request.headers.get('X-CSRF-Token') || '');
  const expected = encoder.encode(session.csrf);
  return originAllowed(request, env) && equal(supplied, expected);
}
async function readBytes(request, maxBytes) {
  const declared = Number(request.headers.get('Content-Length') || 0);
  if (declared > maxBytes) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}
async function readJson(request, maxBytes = MAX_JSON_BYTES) {
  const declared = Number(request.headers.get('Content-Length') || 0);
  if (declared > maxBytes) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  try {
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return JSON.parse(decoder.decode(bytes));
  } catch { return null; }
}
async function derivePassword(password, salt, iterations = PASSWORD_ITERATIONS) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}
function passwordValid(password) {
  return typeof password === 'string' && password.length >= 12 && password.length <= 128
    && !/[\u0000-\u001f\u007f]/u.test(password);
}
async function issueSession(account, store, env, now = Math.floor(Date.now() / 1000)) {
  const csrf = encode(crypto.getRandomValues(new Uint8Array(32)));
  const token = await sign({ v: 1, sub: account.merchant_id, store: store.store_id,
    slug: store.slug, role: 'merchant', sv: account.session_version, iat: now,
    exp: now + SESSION_TTL, csrf }, env.SESSION_SECRET);
  return { csrf, cookie: `${COOKIE}=${token}; Path=/; Max-Age=${SESSION_TTL}; Secure; HttpOnly; SameSite=Strict` };
}
async function authenticate(request, env, now = Date.now() / 1000) {
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32 || !env.CONTROL_PLANE_DB) return null;
  try {
    const token = readCookie(request);
    if (!token) return null;
    const [body, signature, extra] = token.split('.');
    if (!body || !signature || extra !== undefined
      || !equal(decode(signature), await mac(env.SESSION_SECRET, body))) return null;
    const session = JSON.parse(decoder.decode(decode(body)));
    if (session.v !== 1 || session.role !== 'merchant' || typeof session.store !== 'string'
      || typeof session.slug !== 'string' || !Number.isSafeInteger(session.iat) || !Number.isSafeInteger(session.exp)
      || session.iat > now + 60 || session.exp <= now || session.exp - session.iat > SESSION_TTL
      || typeof session.csrf !== 'string') return null;
    const account = await env.CONTROL_PLANE_DB.prepare(`
      SELECT a.merchant_id, a.store_id, a.session_version, a.active,
        s.slug, s.display_name, s.status, s.trial_ends_at, s.created_at AS store_created_at,
        sub.subscription_id, sub.starts_at AS subscription_starts_at, sub.ends_at AS subscription_ends_at,
        (SELECT latest.ends_at FROM subscriptions latest WHERE latest.store_id = s.store_id ORDER BY latest.ends_at DESC LIMIT 1) AS last_subscription_ends_at
      FROM merchant_accounts a JOIN stores s ON s.store_id = a.store_id
      LEFT JOIN subscriptions sub ON sub.store_id = s.store_id AND sub.status = 'active'
      WHERE a.merchant_id = ?1 AND a.store_id = ?2
    `).bind(session.sub, session.store).first();
    if (!account || account.active !== 1 || account.session_version !== session.sv
      || account.slug !== session.slug || ['suspended', 'cancelled'].includes(account.status)) return null;
    const nowMs = now * 1000;
    const access = resolveMerchantAccess(account, nowMs, getPromotionEndTime(env));
    if (!access.accessAllowed && ['trial', 'active'].includes(account.status)) {
      const nowIso = new Date(nowMs).toISOString();
      if (account.subscription_id && account.subscription_ends_at <= nowIso) {
        await env.CONTROL_PLANE_DB.prepare("UPDATE subscriptions SET status = 'expired' WHERE subscription_id = ?1 AND status = 'active'")
          .bind(account.subscription_id).run();
      }
      const expiredStore = await env.CONTROL_PLANE_DB.prepare("UPDATE stores SET status = 'expired', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE store_id = ?1 AND status IN ('trial', 'active')")
        .bind(account.store_id).run();
      if (expiredStore?.meta?.changes > 0 || expiredStore?.changes > 0) {
        try {
          await env.CONTROL_PLANE_DB.prepare(`
            INSERT INTO platform_audit_events (event_id, actor_admin_id, store_id, action, request_id, metadata_json)
            VALUES (?1, 'platform-owner', ?2, 'store.status_changed', ?3, '{"status":"expired","automatic":true}')
          `).bind(crypto.randomUUID(), account.store_id, `merchant-expire-${crypto.randomUUID()}`).run();
        } catch { /* the tenant gate remains effective even if audit storage is temporarily unavailable */ }
      }
      account.status = 'expired';
    }
    return { ...session, ...access, accessAllowed: access.accessAllowed,
      accessEndsAt: access.accessEndsAt, storeInfo: account };
  } catch { return null; }
}
async function ipFingerprint(request, env, scope) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  return encode(await mac(env.SESSION_SECRET, `merchant:${scope}:${ip}`));
}
async function allowAttempt(db, key, now, maxAttempts = 8) {
  const old = await db.prepare('SELECT blocked_until FROM merchant_login_attempts WHERE attempt_key = ?1').bind(key).first();
  if (old?.blocked_until && old.blocked_until > now) return false;
  const result = await db.prepare(`
    INSERT INTO merchant_login_attempts (attempt_key, window_started_at, attempts, blocked_until)
    VALUES (?1, ?2, 1, NULL)
    ON CONFLICT(attempt_key) DO UPDATE SET
      attempts = CASE WHEN merchant_login_attempts.window_started_at <= ?3 THEN 1 ELSE merchant_login_attempts.attempts + 1 END,
      window_started_at = CASE WHEN merchant_login_attempts.window_started_at <= ?3 THEN ?2 ELSE merchant_login_attempts.window_started_at END,
      blocked_until = CASE WHEN (CASE WHEN merchant_login_attempts.window_started_at <= ?3 THEN 1 ELSE merchant_login_attempts.attempts + 1 END) >= ?4 THEN ?2 + ?5 ELSE NULL END
    RETURNING attempts, blocked_until
  `).bind(key, now, now - MERCHANT_LOGIN_WINDOW_SECONDS, maxAttempts, MERCHANT_LOGIN_BLOCK_SECONDS).first();
  return Boolean(result && result.attempts <= maxAttempts);
}
function cleanText(value, min, max) {
  return typeof value === 'string' && [...value.trim()].length >= min && [...value.trim()].length <= max
    && !/[\u0000-\u001f\u007f]/u.test(value) ? value.trim() : null;
}
function validSlug(value) {
  return typeof value === 'string' && value.length >= 2 && value.length <= 48
    && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u.test(value) && !RESERVED_SLUGS.has(value);
}
function inputCookie(response, cookie) {
  return json(response, 200, { 'Set-Cookie': cookie });
}

async function register(request, env) {
  if (!originAllowed(request, env)) return json({ error: 'forbidden_origin' }, 403);
  if (!env.CONTROL_PLANE_DB || !env.SESSION_SECRET || !env.INITIAL_TENANT_SHARD_KEY) return json({ error: 'registration_unavailable' }, 503);
  const now = Math.floor(Date.now() / 1000);
  const attemptKey = await ipFingerprint(request, env, 'register');
  if (!await allowAttempt(env.CONTROL_PLANE_DB, attemptKey, now)) return json({ error: 'too_many_attempts' }, 429, { 'Retry-After': '1800' });
  const body = await readJson(request, 4096);
  if (!body) return json({ error: 'invalid_request' }, 400);
  const slug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
  const displayName = cleanText(body.displayName, 2, 100);
  if (!validSlug(slug) || !displayName || !passwordValid(body.password)) return json({ error: 'invalid_details' }, 400);
  const ownerName = body.ownerName === undefined || body.ownerName === '' ? null : cleanText(body.ownerName, 1, 120);
  const ownerContact = body.ownerContact === undefined || body.ownerContact === '' ? null : cleanText(body.ownerContact, 3, 254);
  if ((body.ownerName && !ownerName) || (body.ownerContact && !ownerContact)) return json({ error: 'invalid_details' }, 400);
  const prior = await env.CONTROL_PLANE_DB.prepare('SELECT 1 AS found FROM stores WHERE slug = ?1').bind(slug).first();
  if (prior) return json({ error: 'slug_unavailable' }, 409);
  const storeId = crypto.randomUUID();
  let shard;
  try { shard = await selectTenantShardForRegistration(env, storeId); }
  catch { return json({ error: 'registration_unavailable' }, 503); }
  if (!shard || !tenantDataBackendConfigured(env, shard.backend, shard.binding_name)) {
    return json({ error: 'registration_unavailable' }, 503);
  }
  const merchantId = crypto.randomUUID();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePassword(body.password, salt, PASSWORD_ITERATIONS);
  let ownerNameCiphertext = null;
  let ownerContactCiphertext = null;
  let keyVersion = null;
  if (ownerName || ownerContact) {
    const activeVersion = Number(env.FIELD_ENCRYPTION_ACTIVE_VERSION);
    try {
      const keyring = fieldKeyringFromEnv(env);
      if (!Number.isSafeInteger(activeVersion) || activeVersion < 1) throw new Error('encryption_unavailable');
      if (ownerName) {
        const field = await encryptField(ownerName, { activeVersion, keyring, context: `control-plane:store:${storeId}:owner_name` });
        ownerNameCiphertext = field.ciphertext; keyVersion = field.keyVersion;
      }
      if (ownerContact) {
        const field = await encryptField(ownerContact, { activeVersion, keyring, context: `control-plane:store:${storeId}:owner_contact` });
        ownerContactCiphertext = field.ciphertext; keyVersion = field.keyVersion;
      }
    } catch { return json({ error: 'encryption_unavailable' }, 503); }
  }
  const started = new Date().toISOString();
  const ends = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  try {
    await initializeTenantData(env, storeId, shard.backend, shard.binding_name);
    await env.CONTROL_PLANE_DB.batch([
      env.CONTROL_PLANE_DB.prepare(`INSERT INTO stores
        (store_id, slug, display_name, owner_name_ciphertext, owner_contact_ciphertext, encryption_key_version,
          status, trial_started_at, trial_ends_at, created_by_admin_id)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'trial', ?7, ?8, 'platform-owner')`)
        .bind(storeId, slug, displayName, ownerNameCiphertext, ownerContactCiphertext, keyVersion, started, ends),
      env.CONTROL_PLANE_DB.prepare('INSERT INTO store_shard_assignments (assignment_id, store_id, shard_key) VALUES (?1, ?2, ?3)')
        .bind(crypto.randomUUID(), storeId, shard.shard_key),
      env.CONTROL_PLANE_DB.prepare(`INSERT INTO merchant_accounts
        (merchant_id, store_id, password_salt, password_hash, password_iterations)
        VALUES (?1, ?2, ?3, ?4, ?5)`)
        .bind(merchantId, storeId, encode(salt), encode(hash), PASSWORD_ITERATIONS),
      env.CONTROL_PLANE_DB.prepare(`INSERT INTO platform_audit_events
        (event_id, actor_admin_id, store_id, action, request_id, metadata_json)
        VALUES (?1, 'platform-owner', ?2, 'store.created', ?3, '{"source":"self-service","status":"trial"}')`)
        .bind(crypto.randomUUID(), storeId, `signup-${crypto.randomUUID()}`),
    ]);
  } catch {
    try { await removeTenantDataRegistry(env, storeId, shard.backend, shard.binding_name); } catch {}
    return json({ error: 'registration_failed' }, 503);
  }
  const account = { merchant_id: merchantId, store_id: storeId, session_version: 1 };
  const store = { store_id: storeId, slug, display_name: displayName };
  const session = await issueSession(account, store, env, now);
  return json({ authenticated: true, store: { slug, displayName, status: 'trial', trialEndsAt: ends }, csrfToken: session.csrf }, 201,
    { 'Set-Cookie': session.cookie, 'X-Robots-Tag': 'noindex, nofollow, noarchive' });
}

async function login(request, env) {
  if (!originAllowed(request, env)) return json({ error: 'forbidden_origin' }, 403);
  if (!env.CONTROL_PLANE_DB || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32) return json({ error: 'authentication_unavailable' }, 503);
  const body = await readJson(request, 2048);
  const slug = typeof body?.slug === 'string' ? body.slug.trim().toLowerCase() : '';
  if (!validSlug(slug) || !passwordValid(body?.password)) return json({ error: 'invalid_credentials' }, 401);
  const now = Math.floor(Date.now() / 1000);
  const key = await ipFingerprint(request, env, `login:${slug}`);
  if (!await allowAttempt(env.CONTROL_PLANE_DB, key, now, MERCHANT_LOGIN_MAX_ATTEMPTS)) {
    return json({ error: 'too_many_attempts' }, 429, { 'Retry-After': String(MERCHANT_LOGIN_BLOCK_SECONDS) });
  }
  const row = await env.CONTROL_PLANE_DB.prepare(`
    SELECT a.merchant_id, a.store_id, a.password_salt, a.password_hash, a.password_iterations, a.session_version, a.active,
      s.slug, s.display_name, s.status, s.trial_ends_at
    FROM stores s LEFT JOIN merchant_accounts a ON a.store_id = s.store_id
    WHERE s.slug = ?1
  `).bind(slug).first();
  let valid = false;
  try {
    const salt = row?.password_salt ? decode(row.password_salt) : new Uint8Array(16);
    const expected = row?.password_hash ? decode(row.password_hash) : new Uint8Array(32);
    const supplied = await derivePassword(body.password, salt, row?.password_iterations || PASSWORD_ITERATIONS);
    valid = Boolean(row?.merchant_id && row.active === 1 && equal(supplied, expected)
      && !['suspended', 'cancelled'].includes(row.status));
  } catch { valid = false; }
  if (!valid) return json({ error: 'invalid_credentials' }, 401);
  await env.CONTROL_PLANE_DB.prepare('DELETE FROM merchant_login_attempts WHERE attempt_key = ?1').bind(key).run();
  await env.CONTROL_PLANE_DB.prepare("UPDATE merchant_accounts SET last_login_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE merchant_id = ?1")
    .bind(row.merchant_id).run();
  const session = await issueSession(row, row, env, now);
  return json({ authenticated: true, store: { slug: row.slug, displayName: row.display_name, status: row.status,
    trialEndsAt: row.trial_ends_at }, csrfToken: session.csrf }, 200, { 'Set-Cookie': session.cookie });
}

async function changeMerchantPassword(request, env, session) {
  if (!csrfAllowed(request, session, env)) return json({ error: 'csrf_failed' }, 403);
  const body = await readJson(request, 2048);
  const currentPassword = body?.currentPassword;
  const newPassword = body?.newPassword;
  if (!passwordValid(currentPassword) || !passwordValid(newPassword)) return json({ error: 'invalid_password' }, 400);
  const now = Math.floor(Date.now() / 1000);
  const attemptKey = await ipFingerprint(request, env, `password-change:${session.slug}`);
  if (!await allowAttempt(env.CONTROL_PLANE_DB, attemptKey, now, MERCHANT_LOGIN_MAX_ATTEMPTS)) {
    return json({ error: 'too_many_attempts' }, 429, { 'Retry-After': String(MERCHANT_LOGIN_BLOCK_SECONDS) });
  }
  const account = await env.CONTROL_PLANE_DB.prepare(`
    SELECT password_salt, password_hash, password_iterations
    FROM merchant_accounts
    WHERE merchant_id = ?1 AND store_id = ?2 AND session_version = ?3 AND active = 1
  `).bind(session.sub, session.store, session.sv).first();
  let currentIsValid = false;
  try {
    if (account) {
      const supplied = await derivePassword(currentPassword, decode(account.password_salt), account.password_iterations);
      currentIsValid = equal(supplied, decode(account.password_hash));
    }
  } catch { currentIsValid = false; }
  if (!currentIsValid) return json({ error: 'current_password_invalid' }, 401);
  if (currentPassword === newPassword) return json({ error: 'password_unchanged' }, 400);

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const passwordHash = await derivePassword(newPassword, salt, PASSWORD_ITERATIONS);
  const updated = await env.CONTROL_PLANE_DB.prepare(`
    UPDATE merchant_accounts
    SET password_salt = ?1, password_hash = ?2, password_iterations = ?3, session_version = session_version + 1
    WHERE merchant_id = ?4 AND store_id = ?5 AND session_version = ?6 AND active = 1
  `).bind(encode(salt), encode(passwordHash), PASSWORD_ITERATIONS, session.sub, session.store, session.sv).run();
  if (!(updated?.meta?.changes > 0 || updated?.changes > 0)) return json({ error: 'session_changed' }, 409);
  await env.CONTROL_PLANE_DB.prepare('DELETE FROM merchant_login_attempts WHERE attempt_key = ?1').bind(attemptKey).run();

  const refreshed = await issueSession({ merchant_id: session.sub, store_id: session.store, session_version: session.sv + 1 },
    { store_id: session.store, slug: session.slug }, env, now);
  return json({ passwordChanged: true, csrfToken: refreshed.csrf }, 200, { 'Set-Cookie': refreshed.cookie });
}

async function applyMerchantInvoiceBatch(request, env, session) {
  if (!csrfAllowed(request, session, env)) return json({ error: 'csrf_failed' }, 403);
  const declared = Number(request.headers.get('Content-Length') || 0);
  if (declared > 1_000_000) return json({ error: 'invoice_batch_too_large' }, 413);
  const body = await readJson(request, 1_000_000);
  if (!body || !Number.isSafeInteger(body.baseRevision) || body.baseRevision < 0
    || typeof body.batchId !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/u.test(body.batchId)
    || typeof body.requestId !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/u.test(body.requestId)
    || !Array.isArray(body.invoices) || body.invoices.length < 1 || body.invoices.length > MAX_INVOICES_PER_BATCH) {
    return json({ error: 'invalid_invoice_batch' }, 400);
  }
  const invoices = [], distinctProductIds = new Set();
  for (const invoice of body.invoices) {
    if (!invoice || typeof invoice !== 'object' || Array.isArray(invoice)
      || typeof invoice.invoiceId !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/u.test(invoice.invoiceId)
      || !['sale', 'purchase'].includes(invoice.type)
      || typeof invoice.occurredAt !== 'string'
      || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/u.test(invoice.occurredAt)
      || !Number.isFinite(Date.parse(invoice.occurredAt))
      || (invoice.customerType !== undefined && !['retail', 'wholesale'].includes(invoice.customerType))
      || (invoice.type === 'purchase' && (typeof invoice.supplierName !== 'string' || !invoice.supplierName.trim() || invoice.supplierName.length > 160))
      || !Array.isArray(invoice.items) || invoice.items.length < 1 || invoice.items.length > 40) {
      return json({ error: 'invalid_invoice_batch_record' }, 400);
    }
    const seen = new Set(), items = [];
    for (const item of invoice.items) {
      if (!item || typeof item !== 'object' || Array.isArray(item)
        || typeof item.productId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/u.test(item.productId)
        || seen.has(item.productId) || !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 100_000
        || !Number.isSafeInteger(item.unitPriceMinor) || item.unitPriceMinor < 0 || item.unitPriceMinor > 100_000_000_000) {
        return json({ error: 'invalid_invoice_batch_line' }, 400);
      }
      seen.add(item.productId);
      distinctProductIds.add(item.productId);
      if (distinctProductIds.size > MAX_DISTINCT_PRODUCTS_PER_BATCH) return json({ error: 'invoice_batch_too_many_products' }, 400);
      items.push({ productId: item.productId, quantity: item.quantity, unitPriceMinor: item.unitPriceMinor });
    }
    invoices.push({ invoiceId: invoice.invoiceId, type: invoice.type, occurredAt: invoice.occurredAt,
      customerType: invoice.customerType || 'retail', supplierName: invoice.supplierName, items });
  }
  if (new Set(invoices.map(invoice => invoice.invoiceId)).size !== invoices.length) return json({ error: 'duplicate_invoice_id' }, 400);
  try {
    const budget = await d1TenantWritesAllowed(env.CONTROL_PLANE_DB);
    if (!budget.allowed) return json({ error: 'd1_write_budget_paused', retryable: true }, 503);
    const input = { batchId: body.batchId, requestId: body.requestId, baseRevision: body.baseRevision, invoices,
      route: 'invoice-batch-write', origin: new URL(request.url).origin, originHeader: request.headers.get('Origin') };
    const result = await recordD1InvoiceBatch(await tenantD1DatabaseForStore(env, session.store), session.store, session.sub, input);
    return json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof D1InvoiceBatchError) {
      const status = ['revision_conflict', 'stock_conflict', 'invoice_id_conflict', 'idempotency_key_reused', 'batch_id_reused'].includes(error.code) ? 409
        : error.code === 'product_not_found' ? 404 : 400;
      return json({ error: error.code, ...error.details }, status);
    }
    if (error instanceof TypeError) return json({ error: error.message || 'invalid_invoice_batch' }, error.message === 'invoice_batch_too_large' ? 413 : 400);
    return json({ error: 'invoice_batch_unavailable' }, 503);
  }
}

async function loadSalesTrend(env, session, range) {
  const db = await tenantD1DatabaseForStore(env, session.store);
  const periods = {
    day: {
      key: "strftime('%Y-%m-%d %H', s.occurred_at, '+1 hour')",
      start: "datetime(date('now', '+1 hour', '-1 day'))",
      end: "datetime(date('now', '+1 hour', '+1 day'))",
    },
    week: {
      key: "date(s.occurred_at, '+1 hour')",
      start: "date('now', '+1 hour', '-13 days')",
      end: "date('now', '+1 hour', '+1 day')",
    },
    month: {
      key: "date(s.occurred_at, '+1 hour')",
      start: "date('now', '+1 hour', 'start of month', '-1 month')",
      end: "date('now', '+1 hour', 'start of month', '+1 month')",
    },
    year: {
      key: "date(s.occurred_at, '+1 hour')",
      start: "date('now', '+1 hour', 'start of year', '-1 year')",
      end: "date('now', '+1 hour', 'start of year', '+1 year')",
    },
  };
  const period = periods[range];
  if (!period) throw new TypeError('invalid_analytics_range');
  const [result, compactPoints] = await Promise.all([
    db.prepare(`SELECT ${period.key} AS period_key,
        COALESCE(SUM(i.quantity * i.unit_price_minor), 0) AS total_minor,
        COALESCE(SUM(CASE WHEN i.unit_cost_minor IS NULL THEN 0
          ELSE i.quantity * (i.unit_price_minor - i.unit_cost_minor) END), 0) AS profit_minor,
        SUM(CASE WHEN i.unit_cost_minor IS NULL THEN 1 ELSE 0 END) AS missing_cost_count,
        COUNT(DISTINCT s.sale_id) AS sales_count
      FROM sales s JOIN sale_items i ON i.tenant_id = s.tenant_id AND i.sale_id = s.sale_id
      WHERE s.tenant_id = ?1 AND s.status = 'completed'
        AND datetime(s.occurred_at, '+1 hour') >= datetime(${period.start})
        AND datetime(s.occurred_at, '+1 hour') < datetime(${period.end})
      GROUP BY period_key ORDER BY period_key`).bind(session.store).all(),
    trendD1CompactInvoices(db, session.store, period),
  ]);
  const merged = new Map();
  for (const point of [...(result.results || []), ...compactPoints]) {
    const key = point.period_key;
    const current = merged.get(key) || { period_key: key, total_minor: 0, profit_minor: 0, missing_cost_count: 0, sales_count: 0 };
    current.total_minor += Number(point.total_minor || 0);
    current.profit_minor += Number(point.profit_minor || 0);
    current.missing_cost_count += Number(point.missing_cost_count || 0);
    current.sales_count += Number(point.sales_count || 0);
    merged.set(key, current);
  }
  return { range, points: [...merged.values()].sort((a, b) => a.period_key.localeCompare(b.period_key)) };
}

async function loadWorkspace(env, session) {
  const db = await tenantD1DatabaseForStore(env, session.store);
  const id = session.store;
  const [stats, products, sales, purchases, compactInvoices] = await Promise.all([
    db.prepare(`SELECT COUNT(*) AS product_count,
        COALESCE(SUM(stock_on_hand), 0) AS total_stock,
        SUM(CASE WHEN stock_on_hand <= 5 THEN 1 ELSE 0 END) AS low_stock_count
      FROM products WHERE tenant_id = ?1 AND active = 1`).bind(id).first(),
    db.prepare(`SELECT product_id, sku, name, description, unit_code, currency,
        retail_price_minor, wholesale_price_minor, cost_price_minor, stock_on_hand, active, updated_at
      FROM products WHERE tenant_id = ?1 AND active = 1 ORDER BY updated_at DESC LIMIT 1000`).bind(id).all(),
    db.prepare(`SELECT s.sale_id, n.invoice_number, s.status, s.customer_type, s.currency, s.occurred_at,
        COALESCE(SUM(i.quantity * i.unit_price_minor), 0) AS total_minor,
        (SELECT json_group_array(json_object('productId', si.product_id, 'name', si.product_name_snapshot,
          'quantity', si.quantity, 'unitPriceMinor', si.unit_price_minor, 'unitCostMinor', si.unit_cost_minor)) FROM sale_items si
          WHERE si.tenant_id = s.tenant_id AND si.sale_id = s.sale_id) AS items_json
      FROM sales s LEFT JOIN sale_items i ON i.tenant_id = s.tenant_id AND i.sale_id = s.sale_id
      LEFT JOIN tenant_invoice_numbers n ON n.tenant_id = s.tenant_id AND n.invoice_id = s.sale_id
      WHERE s.tenant_id = ?1 GROUP BY s.sale_id ORDER BY s.occurred_at DESC LIMIT 200`).bind(id).all(),
    db.prepare(`SELECT p.purchase_id, n.invoice_number, p.supplier_name, p.status, p.currency, p.occurred_at,
        COALESCE(SUM(i.quantity * i.unit_cost_minor), 0) AS total_minor,
        (SELECT json_group_array(json_object('productId', pi.product_id, 'name', pi.product_name_snapshot,
          'quantity', pi.quantity, 'unitCostMinor', pi.unit_cost_minor)) FROM purchase_items pi
          WHERE pi.tenant_id = p.tenant_id AND pi.purchase_id = p.purchase_id) AS items_json
      FROM purchases p LEFT JOIN purchase_items i ON i.tenant_id = p.tenant_id AND i.purchase_id = p.purchase_id
      LEFT JOIN tenant_invoice_numbers n ON n.tenant_id = p.tenant_id AND n.invoice_id = p.purchase_id
      WHERE p.tenant_id = ?1 GROUP BY p.purchase_id ORDER BY p.occurred_at DESC LIMIT 200`).bind(id).all(),
    listD1CompactInvoices(db, id, 200),
  ]);
  const [legacySummary, compactSummary, dailyTrend] = await Promise.all([
    db.prepare(`SELECT
        (SELECT COUNT(*) FROM sales WHERE tenant_id = ?1 AND status = 'completed') AS completed_sales,
        (SELECT COALESCE(SUM(i.quantity * i.unit_price_minor), 0) FROM sales s JOIN sale_items i
          ON i.tenant_id = s.tenant_id AND i.sale_id = s.sale_id WHERE s.tenant_id = ?1 AND s.status = 'completed') AS sales_total_minor,
        (SELECT COUNT(*) FROM purchases WHERE tenant_id = ?1 AND status = 'received') AS completed_purchases,
        (SELECT COALESCE(SUM(i.quantity * i.unit_cost_minor), 0) FROM purchases p JOIN purchase_items i
          ON i.tenant_id = p.tenant_id AND i.purchase_id = p.purchase_id WHERE p.tenant_id = ?1 AND p.status = 'received') AS purchase_total_minor,
        revision AS current_revision
      FROM tenant_state WHERE tenant_id = ?1`).bind(id).first(),
    summarizeD1CompactInvoices(db, id),
    loadSalesTrend(env, session, 'day'),
  ]);
  const parseItems = records => (records || []).map(record => {
    let items = [];
    try { items = JSON.parse(record.items_json || '[]'); } catch { /* malformed historical details are omitted from context */ }
    const { items_json: _itemsJson, ...safeRecord } = record;
    return { ...safeRecord, items };
  });
  const sortRecent = records => records.sort((a, b) => String(b.occurred_at).localeCompare(String(a.occurred_at))).slice(0, 200);
  const compactSales = compactInvoices.filter(record => record.sale_id).map(({ _compact, ...record }) => record);
  const compactPurchases = compactInvoices.filter(record => record.purchase_id).map(({ _compact, ...record }) => record);
  const summary = Object.fromEntries(['completed_sales', 'sales_total_minor', 'completed_purchases', 'purchase_total_minor']
    .map(key => [key, Number(legacySummary?.[key] || 0) + Number(compactSummary?.[key] || 0)]));
  const todayKey = new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 10);
  const todayPoints = dailyTrend.points.filter(point => point.period_key.startsWith(`${todayKey} `));
  summary.today_sales_count = todayPoints.reduce((sum, point) => sum + Number(point.sales_count || 0), 0);
  summary.today_sales_total_minor = todayPoints.reduce((sum, point) => sum + Number(point.total_minor || 0), 0);
  summary.today_gross_profit_minor = todayPoints.reduce((sum, point) => sum + Number(point.profit_minor || 0), 0);
  summary.today_missing_cost_count = todayPoints.reduce((sum, point) => sum + Number(point.missing_cost_count || 0), 0);
  return { revision: Number(legacySummary?.current_revision || 0),
    stats: stats || { product_count: 0, total_stock: 0, low_stock_count: 0 },
    products: products.results || [], sales: sortRecent([...parseItems(sales.results), ...compactSales]),
    purchases: sortRecent([...parseItems(purchases.results), ...compactPurchases]), summary };
}

function safeAgentHistory(value) {
  if (!Array.isArray(value)) return [];
  const history = [];
  for (const entry of value.slice(-6)) {
    if (!entry || !['user', 'assistant'].includes(entry.role) || typeof entry.content !== 'string') continue;
    const content = cleanText(entry.content.replace(/\s+/gu, ' '), 1, 350);
    if (!content) continue;
    if (history.at(-1)?.role === entry.role) history.pop();
    history.push({ role: entry.role, content });
  }
  return history;
}
function agentHistoryFromHeader(request) {
  const encoded = request.headers.get('X-Agent-History') || '';
  if (!encoded || encoded.length > 16_000) return [];
  try { return safeAgentHistory(JSON.parse(decoder.decode(decode(encoded)))); }
  catch { return []; }
}
function safeAction(action) {
  if (!action || typeof action !== 'object' || Array.isArray(action)) return null;
  if (action.type === 'create_product_and_purchase') {
    const name = cleanText(action.name, 1, 120);
    const sku = action.sku === '' || action.sku == null ? null : cleanText(action.sku, 1, 64);
    const description = cleanText(action.description ?? '', 0, 500);
    const unitCode = cleanText(action.unitCode ?? 'unit', 1, 24);
    const quantity = Number(action.quantity);
    const unitCost = Number(action.unitCostMinor);
    const retailPrice = Number(action.retailPriceMinor);
    const wholesale = action.wholesalePriceMinor == null ? null : Number(action.wholesalePriceMinor);
    const occurredAt = action.occurredAt === undefined ? new Date().toISOString() : cleanText(action.occurredAt, 20, 40);
    const supplierName = action.supplierName === undefined ? 'مورد غير محدد' : cleanText(action.supplierName, 1, 160);
    if (!name || description === null || !unitCode || (action.sku && !sku)
      || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100_000
      || !Number.isSafeInteger(unitCost) || unitCost < 0 || unitCost > 100_000_000_000
      || !Number.isSafeInteger(retailPrice) || retailPrice < 0 || retailPrice > 100_000_000_000
      || (wholesale !== null && (!Number.isSafeInteger(wholesale) || wholesale < 0 || wholesale > 100_000_000_000))
      || !occurredAt || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/u.test(occurredAt)
      || !Number.isFinite(Date.parse(occurredAt)) || !supplierName) return null;
    const productId = action.productId === undefined ? undefined : cleanText(action.productId, 1, 64);
    const purchaseId = action.purchaseId === undefined ? undefined : cleanText(action.purchaseId, 1, 64);
    if ((action.productId !== undefined && (!productId || !/^[A-Za-z0-9_-]{1,64}$/u.test(productId)))
      || (action.purchaseId !== undefined && (!purchaseId || !/^[A-Za-z0-9_-]{1,64}$/u.test(purchaseId)))) return null;
    return { type: action.type, name, sku, description, unitCode, quantity, unitCost, retailPrice, wholesale, occurredAt, supplierName, productId, purchaseId };
  }
  if (action.type === 'create_product') {
    const name = cleanText(action.name, 1, 120);
    const sku = action.sku === '' || action.sku == null ? null : cleanText(action.sku, 1, 64);
    const description = cleanText(action.description ?? '', 0, 500);
    const unitCode = cleanText(action.unitCode ?? 'unit', 1, 24);
    const stock = Number(action.stock ?? 0);
    const price = Number(action.retailPriceMinor);
    const wholesale = action.wholesalePriceMinor == null ? null : Number(action.wholesalePriceMinor);
    const cost = action.costPriceMinor == null ? null : Number(action.costPriceMinor);
    if (!name || description === null || !unitCode || (action.sku && !sku) || !Number.isSafeInteger(stock) || stock < 0 || stock > 1_000_000_000
      || !Number.isSafeInteger(price) || price < 0 || price > 100_000_000_000
      || (wholesale !== null && (!Number.isSafeInteger(wholesale) || wholesale < 0 || wholesale > 100_000_000_000))
      || (cost !== null && (!Number.isSafeInteger(cost) || cost < 0 || cost > 100_000_000_000))) return null;
    const productId = action.productId === undefined ? undefined : cleanText(action.productId, 1, 64);
    if (action.productId !== undefined && (!productId || !/^[A-Za-z0-9_-]{1,64}$/u.test(productId))) return null;
    return { type: action.type, name, sku, description, unitCode, stock, price, wholesale, cost, productId };
  }
  if (action.type === 'record_debt') {
    const debtorName = cleanText(action.debtorName, 2, 120);
    const debtorPhone = action.debtorPhone === undefined || action.debtorPhone === '' || action.debtorPhone === null
      ? null : cleanText(action.debtorPhone, 6, 32);
    const phoneDigits = debtorPhone?.replace(/\D/gu, '') || '';
    const amountMinor = Number(action.amountMinor);
    const dueAt = action.dueAt === undefined || action.dueAt === '' || action.dueAt === null ? null : action.dueAt;
    const note = action.note === undefined || action.note === '' || action.note === null ? null : cleanText(action.note, 1, 500);
    const requestId = action.requestId === undefined ? undefined : cleanText(action.requestId, 16, 128);
    if (!debtorName || !Number.isSafeInteger(amountMinor) || amountMinor < 1 || amountMinor > 100_000_000_000
      || (action.debtorPhone != null && action.debtorPhone !== ''
        && (!debtorPhone || !/^[+0-9(). -]+$/u.test(debtorPhone) || phoneDigits.length < 6))
      || (action.note != null && action.note !== '' && !note) || !validDebtDueDate(dueAt)
      || (action.requestId !== undefined && (!requestId || !/^[A-Za-z0-9_-]{16,128}$/u.test(requestId)))) return null;
    return { type: action.type, debtorName, debtorPhone, amountMinor, dueAt, note, requestId };
  }
  if (action.type === 'update_store_settings') {
    const displayName = action.displayName === undefined ? undefined : cleanText(action.displayName, 1, 100);
    if ((action.displayName !== undefined && !displayName) || displayName === undefined) return null;
    return { type: action.type, displayName };
  }
  if (action.type === 'void_sale' || action.type === 'void_purchase') {
    const recordId = cleanText(action.recordId, 1, 64);
    return recordId ? { type: action.type, recordId } : null;
  }
  if (action.type === 'adjust_stock') {
    const productId = cleanText(action.productId, 1, 64);
    const delta = Number(action.delta);
    const note = action.note === undefined ? '' : cleanText(action.note, 0, 240);
    if (!productId || !Number.isSafeInteger(delta) || delta === 0 || Math.abs(delta) > 100_000
      || (action.note !== undefined && note === null)) return null;
    return { type: action.type, productId, delta, note: note || '' };
  }
  if (['update_product', 'archive_product'].includes(action.type)) {
    const productId = cleanText(action.productId, 1, 64);
    if (!productId) return null;
    if (action.type === 'archive_product') return { type: action.type, productId };
    const name = action.name === undefined ? undefined : cleanText(action.name, 1, 120);
    const sku = action.sku === undefined ? undefined : (action.sku === '' || action.sku === null ? null : cleanText(action.sku, 1, 64));
    const price = action.retailPriceMinor === undefined ? undefined : Number(action.retailPriceMinor);
    const wholesale = action.wholesalePriceMinor === undefined ? undefined
      : (action.wholesalePriceMinor === null ? null : Number(action.wholesalePriceMinor));
    const description = action.description === undefined ? undefined : cleanText(action.description, 0, 500);
    const unitCode = action.unitCode === undefined ? undefined : cleanText(action.unitCode, 1, 24);
    const cost = action.costPriceMinor === undefined ? undefined
      : (action.costPriceMinor === null ? null : Number(action.costPriceMinor));
    if (name === null || (action.sku !== undefined && action.sku !== '' && action.sku !== null && sku === null)
      || (action.description !== undefined && description === null) || (action.unitCode !== undefined && !unitCode)
      || (price !== undefined && (!Number.isSafeInteger(price) || price < 0 || price > 100_000_000_000))
      || (wholesale !== undefined && wholesale !== null && (!Number.isSafeInteger(wholesale) || wholesale < 0 || wholesale > 100_000_000_000))
      || (cost !== undefined && cost !== null && (!Number.isSafeInteger(cost) || cost < 0 || cost > 100_000_000_000))
      || (name === undefined && sku === undefined && price === undefined && wholesale === undefined && description === undefined && unitCode === undefined && cost === undefined)) return null;
    return { type: action.type, productId, name, sku, price, wholesale, description, unitCode, cost };
  }
  if (action.type === 'record_sale' || action.type === 'record_purchase') {
    if (!Array.isArray(action.items) || action.items.length < 1 || action.items.length > 40) return null;
    const seen = new Set();
    const items = [];
    let totalMinor = 0;
    for (const item of action.items) {
      const productId = cleanText(item?.productId, 1, 64);
      const quantity = Number(item?.quantity);
      const unitPrice = Number(item?.unitPriceMinor);
      if (!productId || seen.has(productId) || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100_000
        || !Number.isSafeInteger(unitPrice) || unitPrice < 0 || unitPrice > 100_000_000_000) return null;
      seen.add(productId);
      totalMinor += quantity * unitPrice;
      if (!Number.isSafeInteger(totalMinor)) return null;
      items.push({ productId, quantity, unitPrice });
    }
    const occurredAt = action.occurredAt === undefined ? new Date().toISOString() : cleanText(action.occurredAt, 20, 40);
    if (!occurredAt || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/u.test(occurredAt)
      || !Number.isFinite(Date.parse(occurredAt))) return null;
    const note = action.note === undefined ? '' : cleanText(action.note, 0, 240);
    if (action.note !== undefined && note === null) return null;
    const supplierName = action.type === 'record_purchase'
      ? (action.supplierName === undefined ? 'مورد غير محدد' : cleanText(action.supplierName, 1, 160)) : null;
    if (action.type === 'record_purchase' && !supplierName) return null;
    return { type: action.type, items, occurredAt, note: note || '', supplierName };
  }
  return null;
}

async function requestWhatsAppPayment(request, env, session) {
  if (!csrfAllowed(request, session, env)) return json({ error: 'csrf_failed' }, 403);
  if (session.accessAllowed) return json({ error: 'subscription_still_active' }, 409);
  if (session.storeInfo.status === 'payment_pending') return json({ paymentPending: true });
  const result = await env.CONTROL_PLANE_DB.prepare(`
    UPDATE stores SET status = 'payment_pending', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE store_id = ?1 AND status = 'expired'
  `).bind(session.store).run();
  if (!(result?.meta?.changes > 0 || result?.changes > 0)) return json({ error: 'payment_request_unavailable' }, 409);
  await env.CONTROL_PLANE_DB.prepare(`
    INSERT INTO platform_audit_events (event_id, actor_admin_id, store_id, action, request_id, metadata_json)
    VALUES (?1, 'platform-owner', ?2, 'store.status_changed', ?3, '{"status":"payment_pending","channel":"whatsapp"}')
  `).bind(crypto.randomUUID(), session.store, `wa-payment-${crypto.randomUUID()}`).run();
  return json({ paymentPending: true });
}

async function applyAgentAction(request, env, session) {
  if (!csrfAllowed(request, session, env)) return json({ error: 'csrf_failed' }, 403);
  const body = await readJson(request, 4096);
  const action = safeAction(body?.action);
  if (!action) return json({ error: 'invalid_action' }, 400);
  const tenantId = session.store;
  if (body.actionId !== undefined) {
    const actionId = cleanText(body.actionId, 16, 128);
    const baseRevision = Number(body.baseRevision);
    if (!actionId || !/^[A-Za-z0-9_-]{16,128}$/u.test(actionId)
      || !Number.isSafeInteger(baseRevision) || baseRevision < 0) return json({ error: 'invalid_merchant_action_envelope' }, 400);
    if (!['create_product', 'create_product_and_purchase', 'update_product', 'archive_product',
      'adjust_stock', 'void_sale', 'void_purchase'].includes(action.type)) return json({ error: 'offline_action_unsupported' }, 400);
    try {
      const db = await tenantD1DatabaseForStore(env, tenantId);
      const budget = await d1TenantWritesAllowed(env.CONTROL_PLANE_DB);
      const result = await applyD1MerchantAction(db, tenantId, session.sub,
        { action, actionId, baseRevision, allowNew: budget.allowed });
      return json(result.body, result.status);
    } catch (error) {
      if (error instanceof MerchantActionError) return json({ error: error.code,
        retryable: error.code === 'd1_write_budget_paused' || error.status >= 500 }, error.status);
      if (error instanceof D1InvoiceBatchError) {
        const status = error.code === 'product_not_found' ? 404 : 409;
        return json({ error: error.code }, status);
      }
      return json({ error: 'action_failed', retryable: true }, 503);
    }
  }
  const requestId = crypto.randomUUID();
  const auditId = crypto.randomUUID();
  if (action.type === 'update_store_settings') {
    const result = await env.CONTROL_PLANE_DB.prepare(`UPDATE stores SET
        display_name = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE store_id = ?2`)
      .bind(action.displayName, tenantId).run();
    if (!(result?.meta?.changes > 0 || result?.changes > 0)) return json({ error: 'store_not_found' }, 404);
    return json({ ok: true, action: 'store.settings_updated', settings: { displayName: action.displayName } });
  }
  const budget = await d1TenantWritesAllowed(env.CONTROL_PLANE_DB);
  if (!budget.allowed) return json({ error: 'd1_write_budget_paused', retryable: true }, 503);
  const db = await tenantD1DatabaseForStore(env, tenantId);
  if (action.type === 'record_debt') {
    try {
      const result = await createD1MerchantDebt(db, tenantId, session.sub, {
        debtorName: action.debtorName, debtorPhone: action.debtorPhone, amountMinor: action.amountMinor,
        dueAt: action.dueAt, note: action.note, requestId: action.requestId || requestId,
        occurredAt: new Date().toISOString(),
      }, { activeVersion: Number(env.FIELD_ENCRYPTION_ACTIVE_VERSION), keyring: fieldKeyringFromEnv(env) });
      if (result.error) return json({ error: result.error }, 409);
      return json({ ok: true, action: 'debt.created', debtId: result.debtId, idempotent: result.idempotent },
        result.idempotent ? 200 : 201);
    } catch { return json({ error: 'debt_create_unavailable', retryable: true }, 503); }
  }
  if (action.type === 'create_product_and_purchase') {
    const productId = crypto.randomUUID();
    const purchaseId = crypto.randomUUID();
    const idempotencyKey = crypto.randomUUID();
    const occurredAt = action.occurredAt;
    try {
      await db.batch([
        db.prepare(`INSERT INTO products
          (tenant_id, product_id, sku, name, description, unit_code, retail_price_minor, wholesale_price_minor, cost_price_minor, stock_on_hand)
          VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0)`)
          .bind(tenantId, productId, action.sku, action.name, action.description, action.unitCode,
            action.retailPrice, action.wholesale, action.unitCost),
        db.prepare(`INSERT INTO purchases
          (tenant_id, purchase_id, supplier_name, status, currency, occurred_at, created_by, idempotency_key)
          VALUES (?1, ?2, ?3, 'received', 'DZD', ?4, ?5, ?6)`)
          .bind(tenantId, purchaseId, action.supplierName, occurredAt, session.sub, idempotencyKey),
        db.prepare(`INSERT INTO purchase_items
          (tenant_id, purchase_id, line_number, product_id, product_name_snapshot, quantity, unit_cost_minor)
          VALUES (?1, ?2, 0, ?3, ?4, ?5, ?6)`)
          .bind(tenantId, purchaseId, productId, action.name, action.quantity, action.unitCost),
        db.prepare(`UPDATE products SET stock_on_hand = stock_on_hand + ?1,
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
          WHERE tenant_id = ?2 AND product_id = ?3 AND active = 1`)
          .bind(action.quantity, tenantId, productId),
        db.prepare(`INSERT INTO inventory_movements
          (tenant_id, movement_id, product_id, quantity_delta, reason, source_id, actor_id, occurred_at)
          VALUES (?1, ?2, ?3, ?4, 'purchase', ?5, ?6, ?7)`)
          .bind(tenantId, crypto.randomUUID(), productId, action.quantity, purchaseId, session.sub, occurredAt),
        db.prepare(`UPDATE tenant_state SET revision = revision + 2,
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE tenant_id = ?1`).bind(tenantId),
        db.prepare(`INSERT INTO tenant_audit_events
          (tenant_id, event_id, actor_id, action, request_id)
          VALUES (?1, ?2, ?3, 'product.created', ?4)`)
          .bind(tenantId, crypto.randomUUID(), session.sub, requestId),
        db.prepare(`INSERT INTO tenant_audit_events
          (tenant_id, event_id, actor_id, action, request_id)
          VALUES (?1, ?2, ?3, 'purchase.created', ?4)`)
          .bind(tenantId, crypto.randomUUID(), session.sub, idempotencyKey),
      ]);
    } catch { return json({ error: 'action_failed' }, 409); }
    return json({ ok: true, action: 'product.created_and_purchased', productId, purchaseId }, 201);
  }
  if (action.type === 'create_product') {
    const productId = crypto.randomUUID();
    try {
      await db.batch([
        db.prepare(`INSERT INTO products
          (tenant_id, product_id, sku, name, description, unit_code, retail_price_minor, wholesale_price_minor, cost_price_minor, stock_on_hand)
          VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`)
          .bind(tenantId, productId, action.sku, action.name, action.description, action.unitCode,
            action.price, action.wholesale, action.cost, action.stock),
        ...(action.stock > 0 ? [db.prepare(`INSERT INTO inventory_movements
          (tenant_id, movement_id, product_id, quantity_delta, reason, source_id, occurred_at)
          VALUES (?1, ?2, ?3, ?4, 'manual_adjustment', ?3, ?5)`)
          .bind(tenantId, crypto.randomUUID(), productId, action.stock, new Date().toISOString())] : []),
        db.prepare('UPDATE tenant_state SET revision = revision + 1, updated_at = strftime(\'%Y-%m-%dT%H:%M:%fZ\', \'now\') WHERE tenant_id = ?1').bind(tenantId),
        db.prepare(`INSERT INTO tenant_audit_events (tenant_id, event_id, actor_id, action, request_id)
          VALUES (?1, ?2, ?3, 'product.created', ?4)`).bind(tenantId, auditId, session.sub, requestId),
      ]);
    } catch { return json({ error: 'action_failed' }, 409); }
    return json({ ok: true, action: 'product.created', productId }, 201);
  }
  if (action.type === 'update_product') {
    const prior = await db.prepare('SELECT product_id FROM products WHERE tenant_id = ?1 AND product_id = ?2 AND active = 1')
      .bind(tenantId, action.productId).first();
    if (!prior) return json({ error: 'product_not_found' }, 404);
    const updates = [];
    const values = [];
    if (action.name !== undefined) { updates.push('name = ?' + (values.length + 1)); values.push(action.name); }
    if (action.sku !== undefined) { updates.push('sku = ?' + (values.length + 1)); values.push(action.sku); }
    if (action.price !== undefined) { updates.push('retail_price_minor = ?' + (values.length + 1)); values.push(action.price); }
    if (action.wholesale !== undefined) { updates.push('wholesale_price_minor = ?' + (values.length + 1)); values.push(action.wholesale); }
    if (action.description !== undefined) { updates.push('description = ?' + (values.length + 1)); values.push(action.description); }
    if (action.unitCode !== undefined) { updates.push('unit_code = ?' + (values.length + 1)); values.push(action.unitCode); }
    if (action.cost !== undefined) { updates.push('cost_price_minor = ?' + (values.length + 1)); values.push(action.cost); }
    values.push(tenantId, action.productId);
    try {
      await db.batch([
        db.prepare(`UPDATE products SET ${updates.join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE tenant_id = ?${values.length - 1} AND product_id = ?${values.length} AND active = 1`).bind(...values),
        db.prepare("UPDATE tenant_state SET revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE tenant_id = ?1").bind(tenantId),
        db.prepare("INSERT INTO tenant_audit_events (tenant_id, event_id, actor_id, action, request_id) VALUES (?1, ?2, ?3, 'product.updated', ?4)").bind(tenantId, auditId, session.sub, requestId),
      ]);
    } catch { return json({ error: 'action_failed' }, 409); }
    return json({ ok: true, action: 'product.updated' });
  }
  if (action.type === 'archive_product') {
    const archived = await db.prepare(`UPDATE products SET active = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE tenant_id = ?1 AND product_id = ?2 AND active = 1`).bind(tenantId, action.productId).run();
    if (!(archived?.meta?.changes > 0 || archived?.changes > 0)) return json({ error: 'product_not_found' }, 404);
    await db.batch([
      db.prepare("UPDATE tenant_state SET revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE tenant_id = ?1").bind(tenantId),
      db.prepare("INSERT INTO tenant_audit_events (tenant_id, event_id, actor_id, action, request_id) VALUES (?1, ?2, ?3, 'product.archived', ?4)").bind(tenantId, auditId, session.sub, requestId),
    ]);
    return json({ ok: true, action: 'product.archived' });
  }
  if (action.type === 'void_sale' || action.type === 'void_purchase') {
    const isSale = action.type === 'void_sale';
    const table = isSale ? 'sales' : 'purchases';
    const idColumn = isSale ? 'sale_id' : 'purchase_id';
    const itemsTable = isSale ? 'sale_items' : 'purchase_items';
    const items = await db.prepare(`SELECT product_id, quantity FROM ${itemsTable}
      WHERE tenant_id = ?1 AND ${idColumn} = ?2 ORDER BY line_number`).bind(tenantId, action.recordId).all();
    const header = await db.prepare(`SELECT status FROM ${table} WHERE tenant_id = ?1 AND ${idColumn} = ?2`)
      .bind(tenantId, action.recordId).first();
    if (!header) {
      try {
        const compact = await voidD1CompactInvoice(db, tenantId, session.sub, auditId, requestId,
          isSale ? 'sale' : 'purchase', action.recordId);
        return json({ ok: true, action: isSale ? 'sale.voided' : 'purchase.voided', recordId: action.recordId, revision: compact.revision });
      } catch (error) {
        if (error instanceof D1InvoiceBatchError) {
          const status = error.code === 'stock_conflict' ? 409 : error.code === 'product_not_found' ? 404 : 404;
          return json({ error: error.code }, status);
        }
        return json({ error: 'action_failed' }, 409);
      }
    }
    if (header.status !== (isSale ? 'completed' : 'received') || !items.results?.length)
      return json({ error: 'record_not_found_or_already_voided' }, 404);
    const rows = items.results;
    if (!isSale) {
      const insufficient = await db.prepare(`SELECT 1 FROM purchase_items pi JOIN products p
        ON p.tenant_id = pi.tenant_id AND p.product_id = pi.product_id
        WHERE pi.tenant_id = ?1 AND pi.purchase_id = ?2
        GROUP BY pi.product_id, p.stock_on_hand HAVING p.stock_on_hand < SUM(pi.quantity) LIMIT 1`)
        .bind(tenantId, action.recordId).first();
      if (insufficient) return json({ error: 'stock_conflict' }, 409);
    }
    const stockGuard = isSale ? '' : `AND NOT EXISTS (
      SELECT 1 FROM purchase_items pi JOIN products p
        ON p.tenant_id = pi.tenant_id AND p.product_id = pi.product_id
      WHERE pi.tenant_id = ?1 AND pi.purchase_id = ?2
      GROUP BY pi.product_id, p.stock_on_hand HAVING p.stock_on_hand < SUM(pi.quantity)
    )`;
    const statements = [db.prepare(`UPDATE ${table} SET status = 'voided'
      WHERE tenant_id = ?1 AND ${idColumn} = ?2 AND status = ?3 ${stockGuard}`)
      .bind(tenantId, action.recordId, isSale ? 'completed' : 'received')];
    for (const [index, item] of rows.entries()) {
      const delta = isSale ? item.quantity : -item.quantity;
      statements.push(db.prepare(`UPDATE products SET stock_on_hand = stock_on_hand + ?1,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE tenant_id = ?2 AND product_id = ?3 AND (?1 > 0 OR stock_on_hand >= -?1)
          AND changes() = 1
          AND EXISTS (SELECT 1 FROM ${table} WHERE tenant_id = ?2 AND ${idColumn} = ?4 AND status = 'voided')`)
        .bind(delta, tenantId, item.product_id, action.recordId));
      statements.push(db.prepare(`INSERT INTO inventory_movements
        (tenant_id, movement_id, product_id, quantity_delta, reason, source_id, actor_id, occurred_at)
        SELECT ?1, ?2, ?3, ?4, 'return', ?5, ?6, ?7 WHERE changes() = 1`)
        .bind(tenantId, crypto.randomUUID(), item.product_id, delta, action.recordId, session.sub, new Date().toISOString()));
    }
    statements.push(db.prepare("UPDATE tenant_state SET revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE tenant_id = ?1 AND changes() = 1").bind(tenantId));
    statements.push(db.prepare(`INSERT INTO tenant_audit_events (tenant_id, event_id, actor_id, action, request_id)
      SELECT ?1, ?2, ?3, '${isSale ? 'sale.voided' : 'purchase.voided'}', ?4 WHERE changes() = 1`)
      .bind(tenantId, auditId, session.sub, requestId));
    const result = await db.batch(statements);
    if (!(result[0]?.meta?.changes > 0 || result[0]?.changes > 0)) return json({ error: 'record_not_found_or_already_voided' }, 409);
    return json({ ok: true, action: isSale ? 'sale.voided' : 'purchase.voided', recordId: action.recordId });
  }
  if (action.type === 'record_sale' || action.type === 'record_purchase') {
    const isSale = action.type === 'record_sale';
    const ids = action.items.map(item => item.productId);
    const placeholders = ids.map((_, index) => `?${index + 2}`).join(',');
    const found = await db.prepare(`SELECT product_id, name, stock_on_hand, cost_price_minor FROM products
      WHERE tenant_id = ?1 AND active = 1 AND product_id IN (${placeholders})`).bind(tenantId, ...ids).all();
    const byId = new Map((found.results || []).map(product => [product.product_id, product]));
    if (byId.size !== action.items.length) return json({ error: 'product_not_found' }, 409);
    if (isSale && action.items.some(item => byId.get(item.productId).stock_on_hand < item.quantity))
      return json({ error: 'stock_conflict' }, 409);
    const recordId = crypto.randomUUID();
    const key = crypto.randomUUID();
    const table = isSale ? 'sales' : 'purchases';
    const itemTable = isSale ? 'sale_items' : 'purchase_items';
    const priceColumn = isSale ? 'unit_price_minor' : 'unit_cost_minor';
    const header = isSale
      ? db.prepare(`INSERT INTO sales (tenant_id, sale_id, customer_type, occurred_at, created_by, idempotency_key)
          SELECT ?1, ?2, 'retail', ?3, ?4, ?5 WHERE NOT EXISTS (
            SELECT 1 FROM products WHERE tenant_id = ?1 AND active = 0 AND product_id IN (${ids.map((_, i) => `?${i + 6}`).join(',')})
          ) ${action.items.map((_, index) => `AND (SELECT stock_on_hand FROM products WHERE tenant_id = ?1 AND product_id = ?${index + 6} AND active = 1) >= ?${index + 6 + ids.length}`).join(' ')}`)
        .bind(tenantId, recordId, action.occurredAt, session.sub, key, ...ids, ...action.items.map(item => item.quantity))
      : db.prepare(`INSERT INTO purchases (tenant_id, purchase_id, supplier_name, occurred_at, created_by, idempotency_key)
          VALUES (?1, ?2, ?3, ?4, ?5, ?6)`).bind(tenantId, recordId, action.supplierName, action.occurredAt, session.sub, key);
    const statements = [header];
    for (let index = 0; index < action.items.length; index += 1) {
      const item = action.items[index];
      const product = byId.get(item.productId);
      statements.push(db.prepare(`INSERT INTO ${itemTable} (tenant_id, ${isSale ? 'sale_id' : 'purchase_id'}, line_number, product_id, product_name_snapshot, quantity, ${priceColumn}${isSale ? ', unit_cost_minor' : ''})
        SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7${isSale ? ', ?8' : ''} WHERE EXISTS (SELECT 1 FROM ${table} WHERE tenant_id = ?1 AND ${isSale ? 'sale_id' : 'purchase_id'} = ?2)`)
        .bind(tenantId, recordId, index, item.productId, product.name, item.quantity, item.unitPrice,
          ...(isSale ? [product.cost_price_minor] : [])));
      statements.push(db.prepare(`UPDATE products SET stock_on_hand = stock_on_hand ${isSale ? '-' : '+'} ?1,
        ${!isSale ? 'cost_price_minor = ?2,' : ''} updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE tenant_id = ?${!isSale ? '3' : '2'} AND product_id = ?${!isSale ? '4' : '3'} AND active = 1
          AND EXISTS (SELECT 1 FROM ${table} WHERE tenant_id = ?${!isSale ? '3' : '2'} AND ${isSale ? 'sale_id' : 'purchase_id'} = ?${!isSale ? '5' : '4'})
          ${isSale ? 'AND stock_on_hand >= ?1' : ''}`)
        .bind(...(!isSale ? [item.quantity, item.unitPrice, tenantId, item.productId, recordId]
          : [item.quantity, tenantId, item.productId, recordId])));
      statements.push(db.prepare(`INSERT INTO inventory_movements
        (tenant_id, movement_id, product_id, quantity_delta, reason, source_id, actor_id, occurred_at)
        SELECT ?1, ?2, ?3, ?4, '${isSale ? 'sale' : 'purchase'}', ?5, ?6, ?7 WHERE changes() = 1`)
        .bind(tenantId, crypto.randomUUID(), item.productId, isSale ? -item.quantity : item.quantity, recordId, session.sub, action.occurredAt));
    }
    statements.push(db.prepare("UPDATE tenant_state SET revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE tenant_id = ?1 AND EXISTS (SELECT 1 FROM " + table + " WHERE tenant_id = ?1 AND " + (isSale ? 'sale_id' : 'purchase_id') + " = ?2)").bind(tenantId, recordId));
    statements.push(db.prepare(`INSERT INTO tenant_audit_events (tenant_id, event_id, actor_id, action, request_id)
      SELECT ?1, ?2, ?3, '${isSale ? 'sale.created' : 'purchase.created'}', ?4 WHERE changes() = 1`).bind(tenantId, auditId, session.sub, requestId));
    try {
      const result = await db.batch(statements);
      if (!(result[0]?.meta?.changes > 0 || result[0]?.changes > 0)) return json({ error: 'stock_conflict' }, 409);
    } catch { return json({ error: 'action_failed' }, 409); }
    return json({ ok: true, action: isSale ? 'sale.created' : 'purchase.created', recordId });
  }
  const prior = await db.prepare('SELECT stock_on_hand FROM products WHERE tenant_id = ?1 AND product_id = ?2 AND active = 1')
    .bind(tenantId, action.productId).first();
  if (!prior || prior.stock_on_hand + action.delta < 0) return json({ error: 'stock_conflict' }, 409);
  const statements = await db.batch([
    db.prepare(`UPDATE products SET stock_on_hand = stock_on_hand + ?1,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE tenant_id = ?2 AND product_id = ?3 AND active = 1 AND stock_on_hand = ?4
        AND stock_on_hand + ?1 >= 0 RETURNING stock_on_hand`)
      .bind(action.delta, tenantId, action.productId, prior.stock_on_hand),
    db.prepare(`INSERT INTO inventory_movements
      (tenant_id, movement_id, product_id, quantity_delta, reason, note_ciphertext, occurred_at)
      SELECT ?1, ?2, ?3, ?4, 'manual_adjustment', NULL, ?5 WHERE changes() = 1`)
      .bind(tenantId, crypto.randomUUID(), action.productId, action.delta, new Date().toISOString()),
    db.prepare(`UPDATE tenant_state SET revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE tenant_id = ?1 AND changes() = 1`).bind(tenantId),
    db.prepare(`INSERT INTO tenant_audit_events (tenant_id, event_id, actor_id, action, request_id)
      SELECT ?1, ?2, ?3, 'inventory.adjusted', ?4 WHERE changes() = 1`)
      .bind(tenantId, auditId, session.sub, requestId),
  ]);
  if (!(statements[0]?.meta?.changes > 0 || statements[0]?.changes > 0)) return json({ error: 'stock_conflict' }, 409);
  return json({ ok: true, action: 'inventory.adjusted', stock: prior.stock_on_hand + action.delta });
}

async function listMerchantDebts(env, session) {
  try {
    const keyring = fieldKeyringFromEnv(env);
    const result = await listD1MerchantDebts(await tenantD1DatabaseForStore(env, session.store), session.store, keyring);
    return json(result);
  } catch { return json({ error: 'debts_unavailable' }, 503); }
}

function validDebtDueDate(value) {
  if (value === null) return true;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function createMerchantDebt(request, env, session) {
  if (!csrfAllowed(request, session, env)) return json({ error: 'csrf_failed' }, 403);
  const body = await readJson(request, 4096);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'invalid_debt' }, 400);
  const debtorName = cleanText(body.debtorName, 2, 120);
  const debtorPhone = body.debtorPhone === undefined || body.debtorPhone === '' ? null : cleanText(body.debtorPhone, 6, 32);
  const phoneDigits = debtorPhone?.replace(/\D/gu, '') || '';
  const note = body.note === undefined || body.note === '' ? null : cleanText(body.note, 1, 500);
  const dueAt = body.dueAt === undefined || body.dueAt === '' ? null : body.dueAt;
  const amountMinor = body.amountMinor;
  const requestId = body.requestId;
  const validDueAt = validDebtDueDate(dueAt);
  if (!debtorName || (body.debtorPhone && (!debtorPhone || !/^[+0-9(). -]+$/u.test(debtorPhone) || phoneDigits.length < 6))
    || (body.note && !note) || !validDueAt || !Number.isSafeInteger(amountMinor) || amountMinor < 1
    || amountMinor > 100_000_000_000 || typeof requestId !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/u.test(requestId)) {
    return json({ error: 'invalid_debt' }, 400);
  }
  try {
    const budget = await d1TenantWritesAllowed(env.CONTROL_PLANE_DB);
    if (!budget.allowed) return json({ error: 'd1_write_budget_paused', retryable: true }, 503);
    const activeVersion = Number(env.FIELD_ENCRYPTION_ACTIVE_VERSION);
    const result = await createD1MerchantDebt(await tenantD1DatabaseForStore(env, session.store),
      session.store, session.sub, { debtorName, debtorPhone, note, dueAt, amountMinor, requestId,
        occurredAt: new Date().toISOString() }, { activeVersion, keyring: fieldKeyringFromEnv(env) });
    if (result.error) return json({ error: result.error }, 409);
    return json({ ok: true, debtId: result.debtId, idempotent: result.idempotent }, result.idempotent ? 200 : 201);
  } catch { return json({ error: 'debt_create_unavailable', retryable: true }, 503); }
}

async function voidMerchantDebt(request, env, session, debtId) {
  if (!csrfAllowed(request, session, env)) return json({ error: 'csrf_failed' }, 403);
  const body = await readJson(request, 2048);
  const requestId = body?.requestId;
  if (!body || typeof requestId !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/u.test(requestId)) {
    return json({ error: 'invalid_debt_void' }, 400);
  }
  try {
    const budget = await d1TenantWritesAllowed(env.CONTROL_PLANE_DB);
    if (!budget.allowed) return json({ error: 'd1_write_budget_paused', retryable: true }, 503);
    const result = await voidD1MerchantDebt(await tenantD1DatabaseForStore(env, session.store),
      session.store, session.sub, { debtId, requestId });
    if (result.error === 'debt_not_found') return json({ error: result.error }, 404);
    if (result.error === 'idempotency_key_reused') return json({ error: result.error }, 409);
    return json({ ok: true, ...result }, result.idempotent ? 200 : 201);
  } catch { return json({ error: 'debt_delete_unavailable', retryable: true }, 503); }
}

async function recordMerchantDebtPayment(request, env, session, debtId) {
  if (!csrfAllowed(request, session, env)) return json({ error: 'csrf_failed' }, 403);
  const body = await readJson(request, 2048);
  const amountMinor = body?.amountMinor;
  const requestId = body?.requestId;
  if (!body || !Number.isSafeInteger(amountMinor) || amountMinor < 1 || amountMinor > 100_000_000_000
    || typeof requestId !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/u.test(requestId)) {
    return json({ error: 'invalid_debt_payment' }, 400);
  }
  try {
    const budget = await d1TenantWritesAllowed(env.CONTROL_PLANE_DB);
    if (!budget.allowed) return json({ error: 'd1_write_budget_paused', retryable: true }, 503);
    const result = await recordD1MerchantDebtPayment(await tenantD1DatabaseForStore(env, session.store),
      session.store, session.sub, { debtId, amountMinor, requestId });
    if (result.error === 'debt_not_found') return json({ error: result.error }, 404);
    if (result.error === 'payment_exceeds_balance' || result.error === 'idempotency_key_reused' || result.error === 'debt_voided') return json({ error: result.error }, 409);
    return json({ ok: true, ...result }, result.idempotent ? 200 : 201);
  } catch { return json({ error: 'debt_payment_unavailable', retryable: true }, 503); }
}

function dailyAiUsageRecord(usageDate, used) {
  const resetsAt = new Date(Date.parse(`${usageDate}T00:00:00.000Z`) + DAY_MS).toISOString();
  return { used, limit: DAILY_AI_MESSAGE_LIMIT, remaining: Math.max(0, DAILY_AI_MESSAGE_LIMIT - used), resetsAt };
}

async function getDailyAiUsage(env, storeId, now = new Date()) {
  const usageDate = now.toISOString().slice(0, 10);
  const row = await env.CONTROL_PLANE_DB.prepare(`SELECT messages_used FROM merchant_ai_daily_usage
    WHERE store_id = ?1 AND usage_date = ?2`).bind(storeId, usageDate).first();
  return dailyAiUsageRecord(usageDate, row?.messages_used || 0);
}

async function reserveDailyAiMessage(env, storeId, now = new Date()) {
  const usageDate = now.toISOString().slice(0, 10);
  const row = await env.CONTROL_PLANE_DB.prepare(`INSERT INTO merchant_ai_daily_usage (store_id, usage_date, messages_used)
    VALUES (?1, ?2, 1)
    ON CONFLICT (store_id, usage_date) DO UPDATE SET
      messages_used = merchant_ai_daily_usage.messages_used + 1,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE merchant_ai_daily_usage.messages_used < ?3
    RETURNING messages_used`).bind(storeId, usageDate, DAILY_AI_MESSAGE_LIMIT).first();
  if (row) return { allowed: true, usage: dailyAiUsageRecord(usageDate, row.messages_used), usageDate };
  const usage = await getDailyAiUsage(env, storeId, now);
  return { allowed: false, usage, usageDate };
}

async function releaseDailyAiMessage(env, storeId, usageDate) {
  await env.CONTROL_PLANE_DB.prepare(`UPDATE merchant_ai_daily_usage
    SET messages_used = messages_used - 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE store_id = ?1 AND usage_date = ?2 AND messages_used > 0`).bind(storeId, usageDate).run();
  const row = await env.CONTROL_PLANE_DB.prepare(`SELECT messages_used FROM merchant_ai_daily_usage
    WHERE store_id = ?1 AND usage_date = ?2`).bind(storeId, usageDate).first();
  return dailyAiUsageRecord(usageDate, row?.messages_used || 0);
}

function dailyLimitResponse(usage) {
  const retryAfter = Math.max(1, Math.ceil((Date.parse(usage.resetsAt) - Date.now()) / 1000));
  return json({ error: 'daily_message_limit_reached', aiUsage: usage }, 429, { 'Retry-After': String(retryAfter) });
}

async function api(request, env, pathname) {
  if (pathname === '/api/merchant/register' && request.method === 'POST') return register(request, env);
  if (pathname === '/api/merchant/login' && request.method === 'POST') return login(request, env);
  if (pathname === '/api/merchant/logout' && request.method === 'POST') {
    const session = await authenticate(request, env);
    if (!session) return json({ error: 'unauthorized' }, 401);
    if (!csrfAllowed(request, session, env)) return json({ error: 'csrf_failed' }, 403);
    await env.CONTROL_PLANE_DB.prepare('UPDATE merchant_accounts SET session_version = session_version + 1 WHERE merchant_id = ?1')
      .bind(session.sub).run();
    return json({ authenticated: false }, 200, { 'Set-Cookie': `${COOKIE}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Strict` });
  }
  const session = await authenticate(request, env);
  if (!session) return json({ error: 'unauthorized' }, 401);
  if (pathname === '/api/merchant/session' && request.method === 'GET') {
    let aiUsage = null;
    try { aiUsage = await getDailyAiUsage(env, session.store); } catch { /* session auth remains available if usage display is temporarily unavailable */ }
    return json({ authenticated: true,
      access: { allowed: session.accessAllowed, endsAt: session.accessEndsAt,
        reason: session.accessAllowed ? null : session.storeInfo.status },
      store: { slug: session.slug, displayName: session.storeInfo.display_name, status: session.storeInfo.status,
        trialEndsAt: session.storeInfo.trial_ends_at, promotionActive: session.promotionActive,
        subscriptionEndsAt: session.storeInfo.last_subscription_ends_at || session.storeInfo.subscription_ends_at },
      aiUsage, csrfToken: session.csrf });
  }
  if (pathname === '/api/merchant/password' && request.method === 'POST') return changeMerchantPassword(request, env, session);
  if (pathname === '/api/merchant/payment/whatsapp-request' && request.method === 'POST') return requestWhatsAppPayment(request, env, session);
  if (!session.accessAllowed) return json({ error: 'subscription_required', status: session.storeInfo.status,
    endsAt: session.accessEndsAt, whatsapp: '213777845635' }, 402);
  if (pathname === '/api/merchant/invoices/batch' && request.method === 'POST') return applyMerchantInvoiceBatch(request, env, session);
  if (pathname === '/api/merchant/overview' && request.method === 'GET') {
    try {
      const workspace = await loadWorkspace(env, session);
      return json({ store: { slug: session.slug, displayName: session.storeInfo.display_name,
        status: session.storeInfo.status, trialEndsAt: session.storeInfo.trial_ends_at }, ...workspace });
    } catch { return json({ error: 'workspace_unavailable' }, 503); }
  }
  if (pathname === '/api/merchant/analytics' && request.method === 'GET') {
    const range = new URL(request.url).searchParams.get('range') || 'week';
    if (!['day', 'week', 'month', 'year'].includes(range)) return json({ error: 'invalid_analytics_range' }, 400);
    try { return json(await loadSalesTrend(env, session, range)); }
    catch { return json({ error: 'analytics_unavailable' }, 503); }
  }
  if (pathname === '/api/merchant/products' && request.method === 'GET') {
    try { const workspace = await loadWorkspace(env, session); return json({ products: workspace.products }); }
    catch { return json({ error: 'workspace_unavailable' }, 503); }
  }
  if (pathname === '/api/merchant/agent' && request.method === 'POST') {
    if (!csrfAllowed(request, session, env)) return json({ error: 'csrf_failed' }, 403);
    const body = await readJson(request, 1_000_000);
    const question = cleanText(body?.message, 1, 1_000_000);
    if (!question) return json({ error: 'invalid_message' }, 400);
    const history = safeAgentHistory(body.history);
    try {
      const workspace = await loadWorkspace(env, session);
      const reservation = await reserveDailyAiMessage(env, session.store);
      if (!reservation.allowed) return dailyLimitResponse(reservation.usage);
      const result = await merchantAgentReply(env, { store: session.storeInfo,
        summary: { ...workspace.summary, recentSales: workspace.sales.slice(0, 30), recentPurchases: workspace.purchases.slice(0, 30) },
        stats: workspace.stats, products: workspace.products }, question, history);
      if (result.error === 'agent_unavailable') {
        const aiUsage = await releaseDailyAiMessage(env, session.store, reservation.usageDate);
        return json({ ...result, aiUsage }, 503);
      }
      return result.error ? json({ ...result, aiUsage: reservation.usage }, 503)
        : json({ ...result, aiUsage: reservation.usage });
    } catch { return json({ error: 'agent_temporarily_unavailable' }, 503); }
  }
  if (pathname === '/api/merchant/agent/audio' && request.method === 'POST') {
    if (!csrfAllowed(request, session, env)) return json({ error: 'csrf_failed' }, 403);
    const mimeType = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
    if (!['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/wav', 'audio/mpeg'].includes(mimeType)) return json({ error: 'audio_type_unsupported' }, 415);
    const bytes = await readBytes(request, MAX_AUDIO_BYTES);
    if (!bytes || !bytes.byteLength) return json({ error: 'audio_too_large' }, 413);
    if (!hasConfiguredAiProvider(env)) return json({ error: 'transcription_unavailable' }, 503);
    const reservation = await reserveDailyAiMessage(env, session.store);
    if (!reservation.allowed) return dailyLimitResponse(reservation.usage);
    const history = agentHistoryFromHeader(request);
    const workspace = await loadWorkspace(env, session);
    const result = await merchantAgentAudioReply(env, { store: session.storeInfo,
      summary: { ...workspace.summary, recentSales: workspace.sales.slice(0, 30), recentPurchases: workspace.purchases.slice(0, 30) },
      stats: workspace.stats, products: workspace.products }, bytes, mimeType, history);
    return result.error ? json({ ...result, aiUsage: reservation.usage }, 503)
      : json({ ...result, aiUsage: reservation.usage });
  }
  if (pathname === '/api/merchant/agent/action' && request.method === 'POST') return applyAgentAction(request, env, session);
  if (pathname === '/api/merchant/debts' && request.method === 'GET') return listMerchantDebts(env, session);
  if (pathname === '/api/merchant/debts' && request.method === 'POST') return createMerchantDebt(request, env, session);
  const debtVoidMatch = /^\/api\/merchant\/debts\/([A-Za-z0-9_-]{16,64})\/void$/u.exec(pathname);
  if (debtVoidMatch && request.method === 'POST') return voidMerchantDebt(request, env, session, debtVoidMatch[1]);
  const debtPaymentMatch = /^\/api\/merchant\/debts\/([A-Za-z0-9_-]{16,64})\/payments$/u.exec(pathname);
  if (debtPaymentMatch && request.method === 'POST') return recordMerchantDebtPayment(request, env, session, debtPaymentMatch[1]);
  if (pathname.startsWith('/api/merchant/settings')) return json({ error: 'not_found' }, 404);
  return json({ error: 'not_found' }, 404);
}

export async function handleMerchantApi(request, env, pathname) {
  try { return await api(request, env, pathname); }
  catch { return json({ error: 'service_unavailable' }, 503); }
}

export function isMerchantWorkspacePath(pathname) {
  return /^\/s\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\/?$/u.test(pathname);
}
