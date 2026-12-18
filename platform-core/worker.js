import { encryptField, fieldKeyringFromEnv } from './field-crypto.js';
import { handleMerchantApi, isMerchantWorkspacePath } from './merchant.js';
import { initializeTenantData, removeTenantDataRegistry, selectTenantD1Shard, tenantDataBackendConfigured } from './database/tenant-data-backend.js';

const SESSION_COOKIE = '__Host-platform_admin';
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const LOGIN_WINDOW_SECONDS = 15 * 60;
const LOGIN_BLOCK_SECONDS = 30 * 60;
const LOGIN_MAX_ATTEMPTS = 5;
const MAX_LOGIN_BODY_BYTES = 2048;
const ADMIN_ROUTE_SHA256 = 'f69bc843206dcd52b31e345604ea7f3a24a8f27ea04a43e1cb3a36c72b5e03a2';
const ADMIN_ROUTE_LENGTH = 14;
const encoder = new TextEncoder();

async function isManagerRoute(pathname) {
  if (pathname.length !== ADMIN_ROUTE_LENGTH) return false;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(pathname)));
  const hex = [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('');
  return hex === ADMIN_ROUTE_SHA256;
}

function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
      ...extraHeaders,
    },
  });
}

function base64urlEncode(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

function base64urlDecode(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/u.test(value)) throw new Error('invalid encoding');
  const normalized = value.replaceAll('-', '+').replaceAll('_', '/');
  const binary = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4));
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  if (base64urlEncode(bytes) !== value) throw new Error('non-canonical encoding');
  return bytes;
}

function constantTimeEqual(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}

function validOrigin(request, env) {
  if (!env.ADMIN_ORIGIN) return false;
  try {
    const configured = new URL(env.ADMIN_ORIGIN);
    const actual = new URL(request.url);
    const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(configured.hostname);
    return configured.origin === actual.origin
      && request.headers.get('Origin') === configured.origin
      && (configured.protocol === 'https:' || (isLocal && configured.protocol === 'http:'));
  } catch {
    return false;
  }
}

function cookieValue(request) {
  const cookie = request.headers.get('Cookie') || '';
  for (const part of cookie.split(';')) {
    const separator = part.indexOf('=');
    if (separator > 0 && part.slice(0, separator).trim() === SESSION_COOKIE) {
      return part.slice(separator + 1).trim();
    }
  }
  return null;
}

function decodeBase32(value) {
  const normalized = value.toUpperCase().replace(/=+$/u, '');
  if (!/^[A-Z2-7]{16,128}$/u.test(normalized)) throw new Error('invalid TOTP secret');
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const result = [];
  let accumulator = 0;
  let bits = 0;
  for (const character of normalized) {
    accumulator = (accumulator << 5) | alphabet.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      result.push((accumulator >> bits) & 0xff);
    }
  }
  return Uint8Array.from(result);
}

async function hmac(secret, value, hash = 'SHA-256') {
  const key = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, value));
}

async function verifyAdminSecret(candidate, env) {
  const key = encoder.encode(env.SESSION_SECRET);
  const [provided, expected] = await Promise.all([
    hmac(key, encoder.encode(`admin-login:${candidate}`)),
    hmac(key, encoder.encode(`admin-login:${env.ADMIN_LOGIN_SECRET}`)),
  ]);
  return constantTimeEqual(provided, expected);
}

async function verifyTotp(candidate, secret, nowSeconds) {
  if (!/^\d{6}$/u.test(candidate)) return null;
  const key = decodeBase32(secret);
  const supplied = encoder.encode(candidate);
  let matchedStep = null;
  for (const offset of [-1, 0, 1]) {
    const counter = BigInt(Math.floor(nowSeconds / 30) + offset);
    const message = new Uint8Array(8);
    new DataView(message.buffer).setBigUint64(0, counter, false);
    const digest = await hmac(key, message, 'SHA-1');
    const index = digest[digest.length - 1] & 0x0f;
    const binary = ((digest[index] & 0x7f) << 24)
      | ((digest[index + 1] & 0xff) << 16)
      | ((digest[index + 2] & 0xff) << 8)
      | (digest[index + 3] & 0xff);
    const expected = encoder.encode(String(binary % 1_000_000).padStart(6, '0'));
    if (constantTimeEqual(supplied, expected)) {
      const step = Number(counter);
      matchedStep = matchedStep === null ? step : Math.max(matchedStep, step);
    }
  }
  return matchedStep;
}

async function signSession(payload, secret) {
  const body = base64urlEncode(encoder.encode(JSON.stringify(payload)));
  const signature = base64urlEncode(await hmac(encoder.encode(secret), encoder.encode(body)));
  return `${body}.${signature}`;
}

async function verifySession(token, env, nowSeconds) {
  if (!token || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32) return null;
  try {
    const [body, signature, extra] = token.split('.');
    if (!body || !signature || extra !== undefined) return null;
    const expected = await hmac(encoder.encode(env.SESSION_SECRET), encoder.encode(body));
    if (!constantTimeEqual(base64urlDecode(signature), expected)) return null;
    const payload = JSON.parse(new TextDecoder().decode(base64urlDecode(body)));
    if (payload.v !== 1 || payload.sub !== 'platform-owner' || payload.role !== 'owner'
      || !Number.isSafeInteger(payload.iat) || !Number.isSafeInteger(payload.exp)
      || payload.iat > nowSeconds + 60 || payload.exp <= nowSeconds
      || payload.exp - payload.iat > SESSION_TTL_SECONDS || typeof payload.csrf !== 'string') return null;
    const admin = await env.CONTROL_PLANE_DB.prepare(
      'SELECT active, session_version FROM admin_accounts WHERE admin_id = ?1 AND role = ?2',
    ).bind(payload.sub, payload.role).first();
    if (!admin || admin.active !== 1 || admin.session_version !== payload.sv) return null;
    return payload;
  } catch {
    return null;
  }
}

async function readLimitedJson(request, maxBytes = MAX_LOGIN_BODY_BYTES) {
  const declared = Number(request.headers.get('Content-Length') || 0);
  if (declared > maxBytes) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(new TextDecoder().decode(BufferlessConcat(chunks, length)));
  } catch {
    return null;
  }
}

function BufferlessConcat(chunks, length) {
  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

async function fingerprintIp(ip, secret) {
  const digest = await hmac(encoder.encode(secret), encoder.encode(`login-ip:${ip}`));
  return base64urlEncode(digest);
}

async function allowLoginAttempt(db, fingerprint, nowSeconds) {
  const current = await db.prepare(
    'SELECT window_started_at, attempts, blocked_until FROM admin_login_attempts WHERE ip_fingerprint = ?1',
  ).bind(fingerprint).first();
  if (current?.blocked_until && current.blocked_until > nowSeconds) return false;

  const result = await db.prepare(`
    INSERT INTO admin_login_attempts (ip_fingerprint, window_started_at, attempts, blocked_until)
    VALUES (?1, ?2, 1, NULL)
    ON CONFLICT(ip_fingerprint) DO UPDATE SET
      attempts = CASE WHEN admin_login_attempts.window_started_at <= ?3 THEN 1 ELSE admin_login_attempts.attempts + 1 END,
      window_started_at = CASE WHEN admin_login_attempts.window_started_at <= ?3 THEN ?2 ELSE admin_login_attempts.window_started_at END,
      blocked_until = CASE
        WHEN (CASE WHEN admin_login_attempts.window_started_at <= ?3 THEN 1 ELSE admin_login_attempts.attempts + 1 END) >= ?4
        THEN ?2 + ?5 ELSE NULL END
    RETURNING attempts, blocked_until
  `).bind(fingerprint, nowSeconds, nowSeconds - LOGIN_WINDOW_SECONDS, LOGIN_MAX_ATTEMPTS, LOGIN_BLOCK_SECONDS).first();
  return Boolean(result && result.attempts <= LOGIN_MAX_ATTEMPTS);
}

async function handleLogin(request, env, nowSeconds) {
  if (!validOrigin(request, env)) return json({ error: 'forbidden_origin' }, 403);
  if (!env.CONTROL_PLANE_DB || !env.ADMIN_LOGIN_SECRET || encoder.encode(env.ADMIN_LOGIN_SECRET).byteLength < 32
    || !env.SESSION_SECRET || encoder.encode(env.SESSION_SECRET).byteLength < 32 || !env.ADMIN_ORIGIN) {
    return json({ error: 'authentication_unavailable' }, 503);
  }
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) {
    return json({ error: 'unsupported_media_type' }, 415);
  }
  const body = await readLimitedJson(request);
  if (!body || typeof body.password !== 'string' || typeof body.totp !== 'string'
    || body.password.length > 512 || body.totp.length > 16) return json({ error: 'invalid_request' }, 400);

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const fingerprint = await fingerprintIp(ip, env.SESSION_SECRET);
  if (!await allowLoginAttempt(env.CONTROL_PLANE_DB, fingerprint, nowSeconds)) {
    return json({ error: 'too_many_attempts' }, 429, { 'Retry-After': String(LOGIN_BLOCK_SECONDS) });
  }
  let passwordValid = false;
  let totpStep = null;
  try {
    if (env.ADMIN_TOTP_SECRET) {
      [passwordValid, totpStep] = await Promise.all([
        verifyAdminSecret(body.password, env),
        verifyTotp(body.totp, env.ADMIN_TOTP_SECRET, nowSeconds),
      ]);
    } else {
      passwordValid = await verifyAdminSecret(body.password, env);
    }
  } catch {
    return json({ error: 'authentication_unavailable' }, 503);
  }
  if (!passwordValid || (env.ADMIN_TOTP_SECRET && totpStep === null)) return json({ error: 'invalid_credentials' }, 401);

  const admin = await env.CONTROL_PLANE_DB.prepare(
    "SELECT admin_id, role, session_version FROM admin_accounts WHERE admin_id = 'platform-owner' AND active = 1",
  ).first();
  if (!admin || admin.role !== 'owner') return json({ error: 'authentication_unavailable' }, 503);
  if (env.ADMIN_TOTP_SECRET) {
    const replayCheck = await env.CONTROL_PLANE_DB.prepare(`
      INSERT INTO admin_totp_counters (admin_id, last_used_step)
      VALUES (?1, ?2)
      ON CONFLICT(admin_id) DO UPDATE SET
        last_used_step = excluded.last_used_step,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE admin_totp_counters.last_used_step < excluded.last_used_step
      RETURNING admin_id
    `).bind(admin.admin_id, totpStep).first();
    if (!replayCheck) return json({ error: 'invalid_credentials' }, 401);
  }
  await env.CONTROL_PLANE_DB.prepare('DELETE FROM admin_login_attempts WHERE ip_fingerprint = ?1').bind(fingerprint).run();

  const csrf = base64urlEncode(crypto.getRandomValues(new Uint8Array(32)));
  const session = await signSession({
    v: 1,
    sub: 'platform-owner',
    role: 'owner',
    sv: admin.session_version,
    iat: nowSeconds,
    exp: nowSeconds + SESSION_TTL_SECONDS,
    csrf,
  }, env.SESSION_SECRET);
  const cookie = `${SESSION_COOKIE}=${session}; Path=/; Max-Age=${SESSION_TTL_SECONDS}; Secure; HttpOnly; SameSite=Strict`;
  return json({ authenticated: true, role: admin.role, csrfToken: csrf }, 200, { 'Set-Cookie': cookie });
}

async function createTrialStore(request, env, session) {
  if (!validCsrf(request, session, env)) return json({ error: 'csrf_failed' }, 403);
  if (!env.CONTROL_PLANE_DB || !env.INITIAL_TENANT_SHARD_KEY) {
    return json({ error: 'provisioning_unavailable' }, 503);
  }
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) {
    return json({ error: 'unsupported_media_type' }, 415);
  }
  const body = await readLimitedJson(request, 4096);
  if (!body || typeof body.slug !== 'string' || typeof body.displayName !== 'string') {
    return json({ error: 'invalid_request' }, 400);
  }
  const slug = body.slug.trim();
  const displayName = body.displayName.trim();
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])$/u.test(slug)
    || [...displayName].length < 1 || [...displayName].length > 100) {
    return json({ error: 'invalid_store_details' }, 400);
  }
  const ownerName = body.ownerName === undefined || body.ownerName === '' ? null : body.ownerName;
  const ownerContact = body.ownerContact === undefined || body.ownerContact === '' ? null : body.ownerContact;
  if ((ownerName !== null && (typeof ownerName !== 'string' || [...ownerName.trim()].length > 120))
    || (ownerContact !== null && (typeof ownerContact !== 'string' || ownerContact.length > 254))) {
    return json({ error: 'invalid_owner_details' }, 400);
  }
  const existing = await env.CONTROL_PLANE_DB.prepare('SELECT 1 AS found FROM stores WHERE slug = ?1').bind(slug).first();
  if (existing) return json({ error: 'slug_unavailable' }, 409);
  const storeId = crypto.randomUUID();
  const shard = await selectTenantD1Shard(env, storeId);
  if (!shard || !tenantDataBackendConfigured(env, 'd1', shard.binding_name)) {
    return json({ error: 'provisioning_unavailable' }, 503);
  }
  let ownerNameCiphertext = null;
  let ownerContactCiphertext = null;
  let keyVersion = null;
  if (ownerName || ownerContact) {
    const activeVersion = Number(env.FIELD_ENCRYPTION_ACTIVE_VERSION);
    if (!Number.isSafeInteger(activeVersion) || activeVersion < 1) return json({ error: 'field_encryption_unavailable' }, 503);
    let keyring;
    try {
      keyring = fieldKeyringFromEnv(env);
      if (ownerName) {
        const encrypted = await encryptField(ownerName.trim(), {
          activeVersion, keyring, context: `control-plane:store:${storeId}:owner_name`,
        });
        ownerNameCiphertext = encrypted.ciphertext;
        keyVersion = encrypted.keyVersion;
      }
      if (ownerContact) {
        const encrypted = await encryptField(ownerContact.trim(), {
          activeVersion, keyring, context: `control-plane:store:${storeId}:owner_contact`,
        });
        ownerContactCiphertext = encrypted.ciphertext;
        keyVersion = encrypted.keyVersion;
      }
    } catch {
      return json({ error: 'field_encryption_unavailable' }, 503);
    }
  }

  const start = new Date();
  const trialStartedAt = start.toISOString();
  const trialEndsAt = new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const eventId = crypto.randomUUID();
  const requestId = crypto.randomUUID();
  try {
    await initializeTenantData(env, storeId, shard.backend, shard.binding_name);
    await env.CONTROL_PLANE_DB.batch([
      env.CONTROL_PLANE_DB.prepare(`
        INSERT INTO stores (
          store_id, slug, display_name, owner_name_ciphertext, owner_contact_ciphertext,
          encryption_key_version, status, trial_started_at, trial_ends_at, created_by_admin_id
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'trial', ?7, ?8, ?9)
      `).bind(storeId, slug, displayName, ownerNameCiphertext, ownerContactCiphertext, keyVersion,
        trialStartedAt, trialEndsAt, session.sub),
      env.CONTROL_PLANE_DB.prepare(`
        INSERT INTO store_shard_assignments (assignment_id, store_id, shard_key)
        VALUES (?1, ?2, ?3)
      `).bind(crypto.randomUUID(), storeId, shard.shard_key),
      env.CONTROL_PLANE_DB.prepare(`
        INSERT INTO platform_audit_events (event_id, actor_admin_id, store_id, action, request_id, metadata_json)
        VALUES (?1, ?2, ?3, 'store.created', ?4, '{"status":"trial"}')
      `).bind(eventId, session.sub, storeId, requestId),
    ]);
  } catch {
    try {
      await removeTenantDataRegistry(env, storeId, shard.backend, shard.binding_name);
    } catch {
      // A stray empty tenant registry row is safer than exposing raw database errors.
    }
    return json({ error: 'store_creation_failed' }, 503);
  }
  return json({
    store: {
      storeId,
      slug,
      displayName,
      status: 'trial',
      trialStartedAt,
      trialEndsAt,
      shardKey: shard.shard_key,
    },
  }, 201);
}

function validCsrf(request, session, env) {
  const supplied = request.headers.get('X-CSRF-Token') || '';
  return validOrigin(request, env) && constantTimeEqual(encoder.encode(supplied), encoder.encode(session.csrf));
}

async function activateStoreSubscription(request, env, session) {
  if (!validCsrf(request, session, env)) return json({ error: 'csrf_failed' }, 403);
  const body = await readLimitedJson(request, 4096);
  const storeId = typeof body?.storeId === 'string' && body.storeId.length <= 64 ? body.storeId : '';
  const idempotencyKey = typeof body?.idempotencyKey === 'string' ? body.idempotencyKey : '';
  const paymentReference = body?.paymentReference === undefined || body.paymentReference === ''
    ? null : typeof body.paymentReference === 'string' && body.paymentReference.trim().length <= 160
      && !/[\u0000-\u001f\u007f]/u.test(body.paymentReference) ? body.paymentReference.trim() : false;
  if (!storeId || !/^[A-Za-z0-9_-]{8,64}$/u.test(storeId)
    || !/^[A-Za-z0-9_-]{16,128}$/u.test(idempotencyKey) || paymentReference === false) {
    return json({ error: 'invalid_request' }, 400);
  }
  const prior = await env.CONTROL_PLANE_DB.prepare(`
    SELECT verification_id, store_id FROM payment_verifications WHERE idempotency_key = ?1
  `).bind(idempotencyKey).first();
  if (prior) {
    if (prior.store_id !== storeId) return json({ error: 'idempotency_conflict' }, 409);
    const activated = await env.CONTROL_PLANE_DB.prepare(`
      SELECT subscription_id, starts_at, ends_at FROM subscriptions
      WHERE payment_verification_id = ?1 AND store_id = ?2
    `).bind(prior.verification_id, storeId).first();
    return activated ? json({ activated: true, ...activated, idempotent: true }) : json({ error: 'activation_incomplete' }, 409);
  }
  const store = await env.CONTROL_PLANE_DB.prepare(`
    SELECT store_id, status FROM stores WHERE store_id = ?1
  `).bind(storeId).first();
  if (!store) return json({ error: 'store_not_found' }, 404);
  if (['suspended', 'cancelled'].includes(store.status)) return json({ error: 'store_not_eligible' }, 409);

  const now = new Date();
  const nowIso = now.toISOString();
  const active = await env.CONTROL_PLANE_DB.prepare(`
    SELECT subscription_id, starts_at, ends_at FROM subscriptions
    WHERE store_id = ?1 AND status = 'active'
  `).bind(storeId).first();
  const currentSubscription = active && active.ends_at > nowIso ? active : null;
  const startsAt = currentSubscription ? currentSubscription.starts_at : nowIso;
  const anchor = currentSubscription ? new Date(currentSubscription.ends_at) : now;
  const endsAt = new Date(anchor.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const verificationId = crypto.randomUUID();
  const subscriptionId = currentSubscription?.subscription_id || crypto.randomUUID();
  let referenceCiphertext = null;
  let keyVersion = null;
  if (paymentReference) {
    try {
      const activeVersion = Number(env.FIELD_ENCRYPTION_ACTIVE_VERSION);
      const keyring = fieldKeyringFromEnv(env);
      const encrypted = await encryptField(paymentReference, {
        activeVersion, keyring, context: `control-plane:payment:${verificationId}:reference`,
      });
      referenceCiphertext = encrypted.ciphertext;
      keyVersion = encrypted.keyVersion;
    } catch { return json({ error: 'payment_reference_encryption_unavailable' }, 503); }
  }
  const statements = [env.CONTROL_PLANE_DB.prepare(`
    INSERT INTO payment_verifications
      (verification_id, store_id, verified_by_admin_id, verified_at, reference_ciphertext, encryption_key_version, idempotency_key)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
  `).bind(verificationId, storeId, session.sub, nowIso, referenceCiphertext, keyVersion, idempotencyKey)];
  if (active && !currentSubscription) {
    statements.push(env.CONTROL_PLANE_DB.prepare("UPDATE subscriptions SET status = 'expired' WHERE subscription_id = ?1 AND status = 'active'")
      .bind(active.subscription_id));
  }
  statements.push(currentSubscription
    ? env.CONTROL_PLANE_DB.prepare(`UPDATE subscriptions
        SET ends_at = ?1, payment_verification_id = ?2
        WHERE subscription_id = ?3 AND store_id = ?4 AND status = 'active'`)
      .bind(endsAt, verificationId, subscriptionId, storeId)
    : env.CONTROL_PLANE_DB.prepare(`INSERT INTO subscriptions
        (subscription_id, store_id, status, starts_at, ends_at, payment_verification_id, activated_by_admin_id)
        VALUES (?1, ?2, 'active', ?3, ?4, ?5, ?6)`)
      .bind(subscriptionId, storeId, startsAt, endsAt, verificationId, session.sub));
  statements.push(env.CONTROL_PLANE_DB.prepare("UPDATE stores SET status = 'active', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE store_id = ?1")
    .bind(storeId));
  statements.push(env.CONTROL_PLANE_DB.prepare(`
    INSERT INTO platform_audit_events (event_id, actor_admin_id, store_id, action, request_id, metadata_json)
    VALUES (?1, ?2, ?3, 'payment.verified', ?4, json_object('method', 'whatsapp_manual', 'reference_encrypted', ?5))
  `).bind(crypto.randomUUID(), session.sub, storeId, `verify-${idempotencyKey}`, paymentReference ? 1 : 0));
  statements.push(env.CONTROL_PLANE_DB.prepare(`
    INSERT INTO platform_audit_events (event_id, actor_admin_id, store_id, action, request_id, metadata_json)
    VALUES (?1, ?2, ?3, 'subscription.activated', ?4, '{"days":30}')
  `).bind(crypto.randomUUID(), session.sub, storeId, `activate-${idempotencyKey}`));
  try {
    await env.CONTROL_PLANE_DB.batch(statements);
  } catch {
    return json({ error: 'activation_conflict' }, 409);
  }
  return json({ activated: true, subscriptionId, startsAt, endsAt, durationDays: 30 });
}

async function expireDueAccess(env) {
  const now = new Date().toISOString();
  const due = await env.CONTROL_PLANE_DB.prepare(`
    SELECT s.store_id, s.status, sub.subscription_id
    FROM stores s LEFT JOIN subscriptions sub ON sub.store_id = s.store_id AND sub.status = 'active'
    WHERE (s.status = 'trial' AND s.trial_ends_at <= ?1)
       OR (s.status = 'active' AND (sub.subscription_id IS NULL OR sub.ends_at <= ?1))
  `).bind(now).all();
  for (const store of due.results || []) {
    const statements = [];
    if (store.subscription_id) statements.push(env.CONTROL_PLANE_DB.prepare(
      "UPDATE subscriptions SET status = 'expired' WHERE subscription_id = ?1 AND status = 'active'",
    ).bind(store.subscription_id));
    statements.push(env.CONTROL_PLANE_DB.prepare(`
      UPDATE stores SET status = 'expired', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE store_id = ?1 AND status IN ('trial', 'active')
    `).bind(store.store_id));
    if (store.subscription_id) statements.push(env.CONTROL_PLANE_DB.prepare(`
      INSERT INTO platform_audit_events (event_id, actor_admin_id, store_id, action, request_id, metadata_json)
      VALUES (?1, 'platform-owner', ?2, 'subscription.expired', ?3, '{"reason":"term_ended"}')
    `).bind(crypto.randomUUID(), store.store_id, `expire-${crypto.randomUUID()}`));
    statements.push(env.CONTROL_PLANE_DB.prepare(`
      INSERT INTO platform_audit_events (event_id, actor_admin_id, store_id, action, request_id, metadata_json)
      VALUES (?1, 'platform-owner', ?2, 'store.status_changed', ?3, '{"status":"expired","automatic":true}')
    `).bind(crypto.randomUUID(), store.store_id, `expire-store-${crypto.randomUUID()}`));
    await env.CONTROL_PLANE_DB.batch(statements);
  }
}

async function route(request, env) {
  const url = new URL(request.url);
  if (url.pathname === '/api/health' && request.method === 'GET') return json({ status: 'ok' });
  if (env.HYPERDRIVE_INTEGRATION_SMOKE === 'true' && url.pathname === '/api/__integration/hyperdrive-direct'
    && request.method === 'POST' && env.HYPERDRIVE_INTEGRATION_TOKEN
    && request.headers.get('Authorization') === `Bearer ${env.HYPERDRIVE_INTEGRATION_TOKEN}`) {
    const startedAt = Date.now();
    let client;
    try {
      const { default: postgres } = await import('postgres');
      client = postgres(env.TENANT_POSTGRES.connectionString, {
        max: 1, connect_timeout: 10, idle_timeout: 5, prepare: false, fetch_types: false,
      });
      const result = await client.unsafe('SELECT 1 AS ready');
      return json({ ready: Number(result[0]?.ready) === 1, elapsedMs: Date.now() - startedAt });
    } catch (error) {
      const code = /^[0-9A-Z]{5}$/u.test(String(error?.code || '')) ? error.code : null;
      const name = /^[A-Za-z]+Error$/u.test(String(error?.name || '')) ? error.name : 'Error';
      return json({ ready: false, error: name, code, elapsedMs: Date.now() - startedAt }, 503);
    } finally { if (client) await client.end({ timeout: 1 }).catch(() => {}); }
  }
  if (url.pathname.startsWith('/api/merchant/')) return handleMerchantApi(request, env, url.pathname);
  if (url.pathname === '/api/admin/login' && request.method === 'POST') {
    return handleLogin(request, env, Math.floor(Date.now() / 1000));
  }
  if (url.pathname === '/api/admin/session' && request.method === 'GET') {
    const session = await verifySession(cookieValue(request), env, Math.floor(Date.now() / 1000));
    return session
      ? json({ authenticated: true, role: session.role, csrfToken: session.csrf })
      : json({ error: 'unauthorized' }, 401);
  }
  if (url.pathname === '/api/admin/logout' && request.method === 'POST') {
    const session = await verifySession(cookieValue(request), env, Math.floor(Date.now() / 1000));
    if (!session) return json({ error: 'unauthorized' }, 401);
    if (!validCsrf(request, session, env)) return json({ error: 'csrf_failed' }, 403);
    const revokedAt = Math.floor(Date.now() / 1000);
    await env.CONTROL_PLANE_DB.batch([
      env.CONTROL_PLANE_DB.prepare(`
        UPDATE admin_accounts
        SET session_version = session_version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE admin_id = ?1 AND session_version = ?2
      `).bind(session.sub, session.sv),
      env.CONTROL_PLANE_DB.prepare(`
        INSERT INTO platform_audit_events (event_id, actor_admin_id, action, request_id, metadata_json, occurred_at)
        VALUES (?1, ?2, 'admin.session_revoked', ?3, '{}', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      `).bind(crypto.randomUUID(), session.sub, `logout-${revokedAt}-${crypto.randomUUID()}`),
    ]);
    return json({ authenticated: false }, 200, {
      'Set-Cookie': `${SESSION_COOKIE}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Strict`,
    });
  }
  if (url.pathname === '/api/admin/subscriptions/activate' && request.method === 'POST') {
    const session = await verifySession(cookieValue(request), env, Math.floor(Date.now() / 1000));
    if (!session) return json({ error: 'unauthorized' }, 401);
    return activateStoreSubscription(request, env, session);
  }
  if (url.pathname === '/api/admin/stores' && request.method === 'POST') {
    const session = await verifySession(cookieValue(request), env, Math.floor(Date.now() / 1000));
    if (!session) return json({ error: 'unauthorized' }, 401);
    return createTrialStore(request, env, session);
  }
  if (url.pathname === '/api/admin/stores' && request.method === 'GET') {
    const session = await verifySession(cookieValue(request), env, Math.floor(Date.now() / 1000));
    if (!session) return json({ error: 'unauthorized' }, 401);
    await expireDueAccess(env);
    const result = await env.CONTROL_PLANE_DB.prepare(`
      SELECT s.store_id, s.slug, s.display_name, s.status,
        s.trial_started_at, s.trial_ends_at,
        (SELECT latest.ends_at FROM subscriptions latest WHERE latest.store_id = s.store_id ORDER BY latest.ends_at DESC LIMIT 1) AS subscription_ends_at,
        s.created_at, a.shard_key
      FROM stores AS s
      LEFT JOIN store_shard_assignments AS a
        ON a.store_id = s.store_id AND a.retired_at IS NULL
      ORDER BY s.created_at DESC, s.store_id ASC
      LIMIT 200
    `).all();
    return json({ stores: result.results || [] });
  }
  return json({ error: 'not_found' }, 404);
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      if (url.pathname.startsWith('/api/')) return await route(request, env);
      if (!env.ASSETS) return json({ error: 'not_found' }, 404);
      if (['/admin.html', '/admin', '/admin/', '/merchant.html', '/merchant-signup.html', '/merchant-login.html'].includes(url.pathname)) return json({ error: 'not_found' }, 404);
      const companyPages = { '/about': '/about.html', '/about/': '/about.html', '/terms': '/terms.html', '/terms/': '/terms.html', '/privacy': '/privacy.html', '/privacy/': '/privacy.html' };
      if (Object.hasOwn(companyPages, url.pathname)) {
        if (!['GET', 'HEAD'].includes(request.method)) return json({ error: 'not_found' }, 404);
        const pageUrl = new URL(request.url); pageUrl.pathname = companyPages[url.pathname];
        return await env.ASSETS.fetch(new Request(pageUrl, { method: request.method, headers: request.headers }));
      }
      if (!['GET', 'HEAD'].includes(request.method) && (['/signup', '/signup/', '/join', '/join/', '/login', '/login/'].includes(url.pathname) || isMerchantWorkspacePath(url.pathname))) return json({ error: 'not_found' }, 404);
      if (['/login', '/login/'].includes(url.pathname)) {
        const loginUrl = new URL(request.url); loginUrl.pathname = '/merchant-login.html';
        const asset = await env.ASSETS.fetch(new Request(loginUrl, { method: request.method, headers: request.headers }));
        const headers = new Headers(asset.headers); headers.set('Cache-Control', 'no-store');
        headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive'); headers.set('Referrer-Policy', 'no-referrer');
        return new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers });
      }
      if (['/signup', '/signup/', '/join', '/join/'].includes(url.pathname)) {
        const signupUrl = new URL(request.url); signupUrl.pathname = '/merchant-signup.html';
        const asset = await env.ASSETS.fetch(new Request(signupUrl, { method: request.method, headers: request.headers }));
        const headers = new Headers(asset.headers); headers.set('Cache-Control', 'no-store');
        headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive'); headers.set('Referrer-Policy', 'no-referrer');
        return new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers });
      }
      if (isMerchantWorkspacePath(url.pathname)) {
        const merchantUrl = new URL(request.url); merchantUrl.pathname = '/merchant.html';
        const asset = await env.ASSETS.fetch(new Request(merchantUrl, { method: request.method, headers: request.headers }));
        const headers = new Headers(asset.headers); headers.set('Cache-Control', 'no-store');
        headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive'); headers.set('Referrer-Policy', 'no-referrer');
        return new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers });
      }
      if (await isManagerRoute(url.pathname)) {
        if (!['GET', 'HEAD'].includes(request.method)) return json({ error: 'not_found' }, 404);
        const adminUrl = new URL(request.url);
        adminUrl.pathname = '/admin';
        const asset = await env.ASSETS.fetch(new Request(adminUrl, request));
        const headers = new Headers(asset.headers);
        headers.set('Cache-Control', 'no-store');
        headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
        headers.set('Referrer-Policy', 'no-referrer');
        return new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers });
      }
      return await env.ASSETS.fetch(request);
    } catch {
      return json({ error: 'service_unavailable' }, 503);
    }
  },
};
