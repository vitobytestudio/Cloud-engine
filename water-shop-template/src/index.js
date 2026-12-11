const COOKIE = 'customer_shop_template_session';
const SESSION_SECONDS = 7 * 24 * 60 * 60;
// Cloudflare Workers' Web Crypto currently rejects PBKDF2 counts above 100,000.
const PIN_ITERATIONS = 100_000;
const PIN_MIN_LENGTH = 12;
const PIN_MAX_BYTES = 128;
const MAX_STATE_BYTES = 20_000_000;
const STATE_CHUNK_BYTES = 1_200_000;
const MAX_SALES = 100_000;
const MAX_PATCH_BYTES = 1_000_000;
const MAX_PATCH_MUTATIONS = 80;
const STATE_OVERHEAD_BYTES = 256;
const DEFAULT_SHOP = { name: 'اسم المتجر', owner: 'المالك', logo: '' };
const DEFAULT_SETTINGS = { theme: 'orange' };
const enc = new TextEncoder();

function splitUtf8(text, maxBytes = STATE_CHUNK_BYTES) {
  const chunks = []; let chunk = '', bytes = 0;
  for (const char of text) { const point = char.codePointAt(0), size = point <= 0x7f ? 1 : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4; if (bytes + size > maxBytes) { chunks.push(chunk); chunk = ''; bytes = 0; } chunk += char; bytes += size; }
  if (chunk || !chunks.length) chunks.push(chunk);
  return chunks;
}
function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'strict-origin-when-cross-origin', 'permissions-policy': 'camera=(), microphone=(), geolocation=()', 'strict-transport-security': 'max-age=31536000', ...headers } });
}
function b64url(bytes) { let s = ''; for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function fromB64url(s) { return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0)); }
async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}
async function equalSecret(a, b) {
  const dig = async v => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(v)));
  const [x, y] = await Promise.all([dig(a), dig(b)]); let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}
async function derivePin(pin, salt, iterations = PIN_ITERATIONS) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return b64url(bits);
}
async function hashPin(pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { salt: b64url(salt), hash: await derivePin(pin, salt), iterations: PIN_ITERATIONS };
}
async function getCredential(env, shopId) {
  return env.DB.prepare('SELECT pin_salt, pin_hash, iterations, session_version FROM auth_credentials WHERE shop_id = ?').bind(shopId).first();
}
async function verifyPin(pin, env, credential) {
  if (credential) {
    try {
      const iterations = Number(credential.iterations), salt = fromB64url(credential.pin_salt);
      if (!Number.isSafeInteger(iterations) || iterations < 100_000 || iterations > PIN_ITERATIONS || salt.length !== 16) return false;
      return await equalSecret(await derivePin(pin, salt, iterations), credential.pin_hash);
    }
    catch { return false; }
  }
  return typeof env.APP_PIN === 'string' && await equalSecret(pin, env.APP_PIN);
}
function validPin(pin) {
  return typeof pin === 'string' && [...pin].length >= PIN_MIN_LENGTH && enc.encode(pin).length <= PIN_MAX_BYTES;
}
function ipDigest(request) {
  return crypto.subtle.digest('SHA-256', enc.encode(request.headers.get('CF-Connecting-IP') || 'unknown')).then(b64url);
}
async function checkAuthRateLimit(request, env, shopId) {
  const now = Math.floor(Date.now() / 1000), ipHash = await ipDigest(request);
  // Bound stale rate-limit rows without adding a cleanup write to every login attempt.
  if ((crypto.getRandomValues(new Uint8Array(1))[0] & 63) === 0) {
    await env.DB.prepare('DELETE FROM auth_attempts WHERE shop_id = ? AND rowid IN (SELECT rowid FROM auth_attempts WHERE shop_id = ? AND window_started < ? LIMIT 100)').bind(shopId, shopId, now - 86_400).run();
  }
  const result = await env.DB.prepare("INSERT INTO auth_attempts (shop_id, ip_hash, window_started, attempts) VALUES (?, ?, ?, 1) ON CONFLICT(shop_id, ip_hash) DO UPDATE SET attempts=CASE WHEN auth_attempts.window_started <= ? THEN 1 ELSE auth_attempts.attempts + 1 END, window_started=CASE WHEN auth_attempts.window_started <= ? THEN ? ELSE auth_attempts.window_started END RETURNING attempts").bind(shopId, ipHash, now, now - 900, now - 900, now).first();
  return { ipHash, blocked: Number(result?.attempts || 0) > 10 };
}
function sessionToken(version, expiry) { return b64url(enc.encode(`${version}:${expiry}`)); }
function cookieValue(request) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) { const [key, ...value] = part.trim().split('='); if (key === COOKIE) return value.join('='); }
  return '';
}
async function authorized(request, env, shopId) {
  if (!env.SESSION_SECRET) return null;
  const token = cookieValue(request); const dot = token.indexOf('.'); if (dot < 1) return null;
  const payload = token.slice(0, dot), signature = token.slice(dot + 1);
  try {
    const decoded = new TextDecoder().decode(fromB64url(payload));
    // Accept old expiry-only cookies as version zero so existing sessions survive the update.
    const match = /^(?:(\d+):)?(\d+)$/.exec(decoded);
    if (!match) return null;
    const version = Number(match[1] || 0), expiry = Number(match[2]);
    if (!Number.isSafeInteger(version) || !Number.isSafeInteger(expiry) || expiry <= Math.floor(Date.now() / 1000)) return null;
    if (!await equalSecret(signature, await hmac(env.SESSION_SECRET, payload))) return null;
    const credential = await getCredential(env, shopId);
    if ((!credential && !env.APP_PIN) || version !== Number(credential?.session_version || 0)) return null;
    return version;
  } catch { return null; }
}
function originOkay(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return false;
  try { const parsed = new URL(origin), target = new URL(request.url); return parsed.origin === target.origin; } catch { return false; }
}
function sessionCookie(request, token, maxAge) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}
async function ensureStore(env, shopId) {
  const shopJson = JSON.stringify(DEFAULT_SHOP), settingsJson = JSON.stringify(DEFAULT_SETTINGS);
  const profileBytes = enc.encode(shopJson).length + enc.encode(settingsJson).length;
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO store_meta (shop_id, revision, write_token, last_request_id, state_bytes, product_count, sale_count, purchase_count, updated_at) VALUES (?, 0, '', '', ?, 0, 0, 0, datetime('now'))").bind(shopId, STATE_OVERHEAD_BYTES + profileBytes),
    env.DB.prepare('INSERT OR IGNORE INTO store_profiles (shop_id, shop_json, settings_json, payload_bytes) VALUES (?, ?, ?, ?)').bind(shopId, shopJson, settingsJson, profileBytes)
  ]);
}
async function readStoreState(env, shopId) {
  await ensureStore(env, shopId);
  const [meta, profile, rows] = await Promise.all([
    env.DB.prepare('SELECT revision, state_bytes FROM store_meta WHERE shop_id = ?').bind(shopId).first(),
    env.DB.prepare('SELECT shop_json, settings_json FROM store_profiles WHERE shop_id = ?').bind(shopId).first(),
    env.DB.prepare('SELECT record_type, data_json FROM shop_records WHERE shop_id = ? ORDER BY record_type, rowid').bind(shopId).all()
  ]);
  if (!meta || !profile) throw new Error('store initialization failed');
  const state = { shop: JSON.parse(profile.shop_json), settings: JSON.parse(profile.settings_json), products: [], sales: [], purchases: [] };
  const arrays = { product: state.products, sale: state.sales, purchase: state.purchases };
  for (const row of rows.results || []) {
    if (!arrays[row.record_type]) throw new Error('invalid record type');
    arrays[row.record_type].push(JSON.parse(row.data_json));
  }
  if (state.products.length > 1000 || state.sales.length > MAX_SALES || state.purchases.length > MAX_SALES || enc.encode(JSON.stringify(state)).length > MAX_STATE_BYTES) {
    return { error: json({ error: 'حجم بيانات المتجر تجاوز السعة الآمنة؛ أوقف المزامنة وصدّر نسخة احتياطية.' }, 413) };
  }
  return { state, revision: Number(meta.revision || 0) };
}
function validId(value) { return typeof value === 'string' && value.length > 0 && value.length <= 200; }
function validText(value, maxLength, { nonEmpty = true } = {}) {
  return typeof value === 'string' && value.length <= maxLength && (!nonEmpty || Boolean(value.trim()));
}
function validMoney(value, minimum = 0) { return typeof value === 'number' && Number.isFinite(value) && value >= minimum; }
function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}
function validImage(value) {
  return typeof value === 'string' && value.length <= 1_500_000 && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
}
function validRecordData(data, kind) {
  if (!data || typeof data !== 'object' || Array.isArray(data) || !validId(data.id)) return false;
  if (kind === 'product') {
    return validText(data.name, 80) && validText(data.detail, 100, { nonEmpty: false }) && validMoney(data.price, 1)
      && (data.wholesalePrice == null || validMoney(data.wholesalePrice, 1))
      && (data.cost == null || validMoney(data.cost))
      && (data.image == null || data.image === '' || validImage(data.image))
      && (data.icon == null || validText(data.icon, 32, { nonEmpty: false }));
  }
  if (kind === 'sale') {
    if (!validDate(data.date) || !Array.isArray(data.items) || data.items.length < 1 || data.items.length > 1000
      || (data.customerType != null && !['retail', 'wholesale'].includes(data.customerType))
      || (data.time != null && (typeof data.time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(data.time)))) return false;
    const ids = new Set();
    return data.items.every(item => {
      if (!item || typeof item !== 'object' || Array.isArray(item) || !validId(item.id) || ids.has(item.id)
        || !validText(item.name, 80) || !Number.isSafeInteger(item.qty) || item.qty < 1 || !validMoney(item.price)
        || (item.cost != null && !validMoney(item.cost))
        || (item.costSource != null && !['purchase', 'product'].includes(item.costSource))) return false;
      ids.add(item.id);
      return true;
    });
  }
  if (kind === 'purchase') {
    if (!validDate(data.date) || !validText(data.name, 120) || !Array.isArray(data.items) || data.items.length < 1 || data.items.length > 1000) return false;
    const productIds = new Set();
    return data.items.every(item => {
      if (!item || typeof item !== 'object' || Array.isArray(item) || !validId(item.productId) || productIds.has(item.productId)
        || !validText(item.name, 80) || !Number.isSafeInteger(item.qty) || item.qty < 1 || !validMoney(item.unitCost)) return false;
      productIds.add(item.productId);
      return true;
    });
  }
  return false;
}
export { validRecordData };
function validRecordMutation(item, kind) {
  if (!item || typeof item !== 'object' || Array.isArray(item) || !validId(item.id) || !Number.isSafeInteger(item.position) || item.position < 0 || !item.data || typeof item.data !== 'object' || Array.isArray(item.data)) return false;
  if (item.data.id !== undefined && item.data.id !== item.id) return false;
  return validRecordData(item.data, kind);
}
async function applyStorePatch(request, env, shopId) {
  const length = Number(request.headers.get('Content-Length') || 0);
  if (length > MAX_PATCH_BYTES) return json({ error: 'دفعة التغييرات أكبر من المسموح؛ حاول المزامنة مجدداً.' }, 413);
  let body;
  try {
    const raw = await request.text();
    if (enc.encode(raw).length > MAX_PATCH_BYTES) return json({ error: 'دفعة التغييرات أكبر من المسموح؛ حاول المزامنة مجدداً.' }, 413);
    body = JSON.parse(raw);
  } catch { return json({ error: 'بيانات المزامنة غير صالحة' }, 400); }
  if (!body || typeof body !== 'object' || !Number.isSafeInteger(body.baseRevision) || body.baseRevision < 0 || typeof body.requestId !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(body.requestId)) return json({ error: 'إصدار المزامنة أو معرّف الطلب غير صالح' }, 400);
  const profile = body.profile;
  if (profile !== null && profile !== undefined && (!profile || typeof profile !== 'object' || Array.isArray(profile) || !profile.shop || typeof profile.shop !== 'object' || Array.isArray(profile.shop) || !profile.settings || typeof profile.settings !== 'object' || Array.isArray(profile.settings))) return json({ error: 'بيانات إعدادات المتجر غير صالحة' }, 400);
  const upserts = Array.isArray(body.upserts) ? body.upserts : null, deletes = Array.isArray(body.deletes) ? body.deletes : null;
  if (!upserts || !deletes || upserts.length + deletes.length + (profile ? 1 : 0) > MAX_PATCH_MUTATIONS || upserts.some(item => !item || !validRecordMutation(item, item.type)) || deletes.some(item => !item || !['product', 'sale', 'purchase'].includes(item.type) || typeof item.id !== 'string' || !item.id || item.id.length > 200)) return json({ error: 'دفعة المزامنة كبيرة أو تحتوي سجلات غير صالحة' }, 400);
  const keys = new Set();
  for (const item of [...upserts, ...deletes]) {
    const key = `${item.type}\u0000${item.id}`;
    if (keys.has(key)) return json({ error: 'تكرر سجل في دفعة المزامنة' }, 400);
    keys.add(key);
  }
  const meta = await env.DB.prepare('SELECT revision, write_token, last_request_id, state_bytes, product_count, sale_count, purchase_count FROM store_meta WHERE shop_id = ?').bind(shopId).first();
  if (!meta) return json({ error: 'مساحة المتجر غير مهيأة' }, 503);
  if (meta.last_request_id === body.requestId) return json({ ok: true, revision: Number(meta.revision), duplicate: true });
  if (Number(meta.revision) !== body.baseRevision) return json({ error: 'تغيّرت بيانات المتجر من جلسة أخرى', revision: Number(meta.revision) }, 409);

  const profileRow = profile ? await env.DB.prepare('SELECT payload_bytes FROM store_profiles WHERE shop_id = ?').bind(shopId).first() : null;
  const changedRecords = [...upserts.map(item => ({ type: item.type, id: item.id })), ...deletes];
  let existingRows = [];
  if (changedRecords.length) {
    const predicates = changedRecords.map(() => '(record_type = ? AND record_id = ?)').join(' OR ');
    const values = changedRecords.flatMap(item => [item.type, item.id]);
    const result = await env.DB.prepare(`SELECT record_type, record_id, byte_length FROM shop_records WHERE shop_id = ? AND (${predicates})`).bind(shopId, ...values).all();
    existingRows = result.results || [];
  }
  const existing = new Map(existingRows.map(row => [`${row.record_type}\u0000${row.record_id}`, row]));
  const counts = { product: Number(meta.product_count || 0), sale: Number(meta.sale_count || 0), purchase: Number(meta.purchase_count || 0) };
  let stateBytes = Number(meta.state_bytes || 0), nextProfile = null;
  if (profile) {
    const shopJson = JSON.stringify(profile.shop), settingsJson = JSON.stringify(profile.settings);
    const bytes = enc.encode(shopJson).length + enc.encode(settingsJson).length;
    stateBytes += bytes - Number(profileRow?.payload_bytes || 0);
    nextProfile = { shopJson, settingsJson, bytes };
  }
  for (const item of upserts) {
    const key = `${item.type}\u0000${item.id}`, previous = existing.get(key), dataJson = JSON.stringify(item.data);
    const byteLength = enc.encode(dataJson).length + 1;
    stateBytes += byteLength - Number(previous?.byte_length || 0);
    if (!previous) counts[item.type]++;
    item._dataJson = dataJson;
    item._byteLength = byteLength;
  }
  for (const item of deletes) {
    const previous = existing.get(`${item.type}\u0000${item.id}`);
    if (previous) { stateBytes -= Number(previous.byte_length || 0); counts[item.type]--; }
  }
  if (counts.product > 1000 || counts.sale > MAX_SALES || counts.purchase > MAX_SALES || stateBytes > MAX_STATE_BYTES) return json({ error: 'تجاوزت بيانات المتجر السعة المسموح بها؛ نزّل نسخة احتياطية وقلّل البيانات.' }, 413);
  if (!profile && !upserts.length && !deletes.length) return json({ ok: true, revision: Number(meta.revision) });

  const nextRevision = body.baseRevision + 1, writeToken = crypto.randomUUID();
  const statements = [env.DB.prepare("UPDATE store_meta SET revision = ?, write_token = ?, last_request_id = ?, state_bytes = ?, product_count = ?, sale_count = ?, purchase_count = ?, updated_at = datetime('now') WHERE shop_id = ? AND revision = ?").bind(nextRevision, writeToken, body.requestId, stateBytes, counts.product, counts.sale, counts.purchase, shopId, body.baseRevision)];
  if (nextProfile) statements.push(env.DB.prepare('UPDATE store_profiles SET shop_json = ?, settings_json = ?, payload_bytes = ? WHERE shop_id = ? AND EXISTS (SELECT 1 FROM store_meta WHERE shop_id = ? AND revision = ? AND write_token = ?)').bind(nextProfile.shopJson, nextProfile.settingsJson, nextProfile.bytes, shopId, shopId, nextRevision, writeToken));
  for (const item of upserts) statements.push(env.DB.prepare('INSERT INTO shop_records (shop_id, record_type, record_id, position, data_json, byte_length) SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM store_meta WHERE shop_id = ? AND revision = ? AND write_token = ?) ON CONFLICT(shop_id, record_type, record_id) DO UPDATE SET position = excluded.position, data_json = excluded.data_json, byte_length = excluded.byte_length WHERE EXISTS (SELECT 1 FROM store_meta WHERE shop_id = ? AND revision = ? AND write_token = ?)').bind(shopId, item.type, item.id, item.position, item._dataJson, item._byteLength, shopId, nextRevision, writeToken, shopId, nextRevision, writeToken));
  for (const item of deletes) statements.push(env.DB.prepare('DELETE FROM shop_records WHERE shop_id = ? AND record_type = ? AND record_id = ? AND EXISTS (SELECT 1 FROM store_meta WHERE shop_id = ? AND revision = ? AND write_token = ?)').bind(shopId, item.type, item.id, shopId, nextRevision, writeToken));
  statements.push(env.DB.prepare("INSERT INTO audit_events (shop_id, event_id, action, request_id) SELECT ?, ?, 'state.patch', ? WHERE EXISTS (SELECT 1 FROM store_meta WHERE shop_id = ? AND revision = ? AND write_token = ?)").bind(shopId, crypto.randomUUID(), body.requestId, shopId, nextRevision, writeToken));
  statements.push(env.DB.prepare("DELETE FROM audit_events WHERE shop_id = ? AND created_at < datetime('now', '-180 days') AND event_id IN (SELECT event_id FROM audit_events WHERE shop_id = ? AND created_at < datetime('now', '-180 days') LIMIT 100)").bind(shopId, shopId));
  const results = await env.DB.batch(statements);
  if (Number(results[0]?.meta?.changes || 0) !== 1) {
    const latest = await env.DB.prepare('SELECT revision, last_request_id FROM store_meta WHERE shop_id = ?').bind(shopId).first();
    if (latest?.last_request_id === body.requestId) return json({ ok: true, revision: Number(latest.revision), duplicate: true });
    return json({ error: 'تغيّرت بيانات المتجر من جلسة أخرى', revision: Number(latest?.revision || 0) }, 409);
  }
  return json({ ok: true, revision: nextRevision });
}
async function api(request, env) {
  const shopId = typeof env.SHOP_ID === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(env.SHOP_ID) && !env.SHOP_ID.startsWith('REPLACE_') ? env.SHOP_ID : null;
  if (!shopId) return json({ error: 'إعداد مساحة المتجر غير مكتمل' }, 503);
  const { pathname } = new URL(request.url);
  if (request.method === 'POST' && pathname === '/api/login') {
    if (!originOkay(request)) return json({ error: 'طلب غير مسموح' }, 403);
    if (!env.SESSION_SECRET) return json({ error: 'إعداد الجلسة غير مكتمل' }, 503);
    const credential = await getCredential(env, shopId);
    if (!credential && !env.APP_PIN) return json({ error: 'إعداد رمز الدخول الأولي غير مكتمل' }, 503);
    const limit = await checkAuthRateLimit(request, env, shopId);
    if (limit.blocked) return json({ error: 'محاولات كثيرة. انتظر 15 دقيقة ثم حاول مجدداً.' }, 429);
    const loginLength = Number(request.headers.get('Content-Length') || 0);
    if (loginLength > 1024) return json({ error: 'حجم الطلب أكبر من المسموح' }, 413);
    let body; try { const raw = await request.text(); if (enc.encode(raw).length > 1024) return json({ error: 'حجم الطلب أكبر من المسموح' }, 413); body = JSON.parse(raw); } catch { return json({ error: 'بيانات غير صالحة' }, 400); }
    if (!body || typeof body !== 'object' || typeof body.pin !== 'string' || enc.encode(body.pin).length > PIN_MAX_BYTES || !await verifyPin(body.pin, env, credential)) return json({ error: 'رمز الدخول غير صحيح' }, 401);
    await env.DB.prepare('DELETE FROM auth_attempts WHERE shop_id = ? AND ip_hash = ?').bind(shopId, limit.ipHash).run();
    const version = Number(credential?.session_version || 0), payload = sessionToken(version, Math.floor(Date.now() / 1000) + SESSION_SECONDS);
    const token = `${payload}.${await hmac(env.SESSION_SECRET, payload)}`;
    return json({ ok: true, shopId }, 200, { 'set-cookie': sessionCookie(request, token, SESSION_SECONDS) });
  }
  if (request.method === 'POST' && pathname === '/api/change-pin') {
    if (!originOkay(request)) return json({ error: 'طلب غير مسموح' }, 403);
    const version = await authorized(request, env, shopId);
    if (version === null) return json({ error: 'انتهت الجلسة؛ سجّل الدخول مجدداً' }, 401);
    const limit = await checkAuthRateLimit(request, env, shopId);
    if (limit.blocked) return json({ error: 'محاولات كثيرة. انتظر 15 دقيقة ثم حاول مجدداً.' }, 429);
    const length = Number(request.headers.get('Content-Length') || 0);
    if (length > 1024) return json({ error: 'حجم الطلب أكبر من المسموح' }, 413);
    let body; try { const raw = await request.text(); if (enc.encode(raw).length > 1024) return json({ error: 'بيانات غير صالحة' }, 400); body = JSON.parse(raw); } catch { return json({ error: 'بيانات غير صالحة' }, 400); }
    if (!body || typeof body.currentPin !== 'string' || typeof body.newPin !== 'string') return json({ error: 'أكمل رمز الدخول الحالي والجديد' }, 400);
    const credential = await getCredential(env, shopId);
    if (!await verifyPin(body.currentPin, env, credential)) return json({ error: 'رمز الدخول الحالي غير صحيح' }, 401);
    if (!validPin(body.newPin)) return json({ error: 'اختر عبارة دخول من 12 حرفاً على الأقل، وبحد أقصى 128 بايت.' }, 400);
    if (await equalSecret(body.currentPin, body.newPin)) return json({ error: 'اختر رمزاً جديداً مختلفاً عن الحالي' }, 400);
    const hashed = await hashPin(body.newPin), nextVersion = version + 1;
    const payload = sessionToken(nextVersion, Math.floor(Date.now() / 1000) + SESSION_SECONDS), token = `${payload}.${await hmac(env.SESSION_SECRET, payload)}`;
    const results = await env.DB.batch([
      env.DB.prepare("INSERT INTO auth_credentials (shop_id, pin_salt, pin_hash, iterations, session_version, updated_at) VALUES (?, ?, ?, ?, ?, datetime('now')) ON CONFLICT(shop_id) DO UPDATE SET pin_salt=excluded.pin_salt, pin_hash=excluded.pin_hash, iterations=excluded.iterations, session_version=auth_credentials.session_version + 1, updated_at=datetime('now') WHERE auth_credentials.session_version = ?").bind(shopId, hashed.salt, hashed.hash, hashed.iterations, nextVersion, version),
      env.DB.prepare('DELETE FROM auth_attempts WHERE shop_id = ? AND ip_hash = ?').bind(shopId, limit.ipHash),
      env.DB.prepare("INSERT INTO audit_events (shop_id, event_id, action) SELECT ?, ?, 'auth.pin_change' WHERE EXISTS (SELECT 1 FROM auth_credentials WHERE shop_id = ? AND session_version = ?)").bind(shopId, crypto.randomUUID(), shopId, nextVersion),
      env.DB.prepare("DELETE FROM audit_events WHERE shop_id = ? AND created_at < datetime('now', '-180 days') AND event_id IN (SELECT event_id FROM audit_events WHERE shop_id = ? AND created_at < datetime('now', '-180 days') LIMIT 100)").bind(shopId, shopId)
    ]);
    if (Number(results[0]?.meta?.changes || 0) !== 1) return json({ error: 'تغيرت بيانات الدخول في جلسة أخرى. سجّل الدخول مجدداً.' }, 409);
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie(request, token, SESSION_SECONDS) });
  }
  if (request.method === 'POST' && pathname === '/api/logout') {
    if (!originOkay(request)) return json({ error: 'طلب غير مسموح' }, 403);
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie(request, '', 0) });
  }
  if (pathname !== '/api/state' || !['GET', 'PATCH'].includes(request.method)) return json({ error: 'غير موجود' }, 404);
  if (await authorized(request, env, shopId) === null) return json({ error: 'تسجيل الدخول مطلوب' }, 401);
  if (request.method === 'GET') {
    try { return json({ ...(await readStoreState(env, shopId)), shopId, demoMode: env.DEMO_MODE === 'true' }); }
    catch { return json({ error: 'تعذر قراءة بيانات المتجر' }, 500); }
  }
  if (!originOkay(request)) return json({ error: 'طلب غير مسموح' }, 403);
  await ensureStore(env, shopId);
  return applyStorePatch(request, env, shopId);
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await api(request, env); }
      catch (error) {
        const reference = crypto.randomUUID();
        const detail = String(error?.message || '').replace(/[\r\n\t]+/g, ' ').slice(0, 240);
        console.error('template-api-failure', reference, request.method, url.pathname, error?.name || 'UnknownError', detail);
        return json({ error: 'تعذر إتمام الطلب في قاعدة المعاينة. لم يتم تأكيد تغيير الرمز.', reference }, 500);
      }
    }
    return env.ASSETS.fetch(request);
  }
};
