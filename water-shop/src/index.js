const COOKIE = 'qatra_session';
const SESSION_SECONDS = 7 * 24 * 60 * 60;
const MAX_STATE_BYTES = 20_000_000;
const STATE_CHUNK_BYTES = 1_200_000;
const MAX_SALES = 100_000;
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
function cookieValue(request) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) { const [key, ...value] = part.trim().split('='); if (key === COOKIE) return value.join('='); }
  return '';
}
async function authorized(request, env) {
  if (!env.APP_PIN || !env.SESSION_SECRET) return false;
  const token = cookieValue(request); const dot = token.indexOf('.'); if (dot < 1) return false;
  const payload = token.slice(0, dot), signature = token.slice(dot + 1);
  try {
    const decoded = new TextDecoder().decode(fromB64url(payload));
    const expiry = Number(decoded);
    if (!Number.isSafeInteger(expiry) || expiry <= Math.floor(Date.now() / 1000)) return false;
    return await equalSecret(signature, await hmac(env.SESSION_SECRET, payload));
  } catch { return false; }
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
async function api(request, env) {
  const { pathname } = new URL(request.url);
  if (request.method === 'POST' && pathname === '/api/login') {
    if (!originOkay(request)) return json({ error: 'طلب غير مسموح' }, 403);
    if (!env.APP_PIN || !env.SESSION_SECRET) return json({ error: 'إعدادات الدخول غير مكتملة' }, 503);
    const now = Math.floor(Date.now() / 1000), ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const ipHash = b64url(await crypto.subtle.digest('SHA-256', enc.encode(ip)));
    const attempts = await env.DB.prepare("INSERT INTO auth_attempts (ip_hash, window_started, attempts) VALUES (?, ?, 1) ON CONFLICT(ip_hash) DO UPDATE SET attempts=CASE WHEN auth_attempts.window_started <= ? THEN 1 ELSE auth_attempts.attempts + 1 END, window_started=CASE WHEN auth_attempts.window_started <= ? THEN ? ELSE auth_attempts.window_started END RETURNING attempts").bind(ipHash, now, now - 900, now - 900, now).first();
    if ((attempts?.attempts || 0) > 10) return json({ error: 'محاولات كثيرة. انتظر 15 دقيقة ثم حاول مجدداً.' }, 429);
    const loginLength = Number(request.headers.get('Content-Length') || 0);
    if (loginLength > 1024) return json({ error: 'حجم الطلب أكبر من المسموح' }, 413);
    let body; try { const raw = await request.text(); if (enc.encode(raw).length > 1024) return json({ error: 'حجم الطلب أكبر من المسموح' }, 413); body = JSON.parse(raw); } catch { return json({ error: 'بيانات غير صالحة' }, 400); }
    if (!body || typeof body !== 'object' || typeof body.pin !== 'string' || body.pin.length > 128 || !await equalSecret(body.pin, env.APP_PIN)) return json({ error: 'رمز الدخول غير صحيح' }, 401);
    await env.DB.prepare('DELETE FROM auth_attempts WHERE ip_hash = ?').bind(ipHash).run();
    const payload = b64url(enc.encode(String(Math.floor(Date.now() / 1000) + SESSION_SECONDS)));
    const token = `${payload}.${await hmac(env.SESSION_SECRET, payload)}`;
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie(request, token, SESSION_SECONDS) });
  }
  if (request.method === 'POST' && pathname === '/api/logout') {
    if (!originOkay(request)) return json({ error: 'طلب غير مسموح' }, 403);
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie(request, '', 0) });
  }
  if (pathname !== '/api/state' || !['GET', 'PUT'].includes(request.method)) return json({ error: 'غير موجود' }, 404);
  if (!await authorized(request, env)) return json({ error: 'تسجيل الدخول مطلوب' }, 401);
  if (request.method === 'GET') {
    try {
      const pointer = await env.DB.prepare('SELECT generation FROM app_state_pointer WHERE id = 1').first();
      if (pointer?.generation) {
        const count = await env.DB.prepare('SELECT COUNT(*) AS count FROM app_state_chunks WHERE generation = ?').bind(pointer.generation).first();
        const chunks = [];
        for (let index = 0; index < Number(count?.count || 0); index++) {
          const part = await env.DB.prepare('SELECT data FROM app_state_chunks WHERE generation = ? AND chunk_index = ?').bind(pointer.generation, index).first();
          if (!part) return json({ error: 'بيانات المحل غير مكتملة؛ أعد المحاولة' }, 503);
          chunks.push(part.data);
        }
        if (!chunks.length) return json({ error: 'تعذر العثور على نسخة البيانات الحالية' }, 503);
        return json({ state: JSON.parse(chunks.join('')) });
      }
      const legacy = await env.DB.prepare('SELECT data, updated_at FROM app_state WHERE id = 1').first();
      if (!legacy) return json({ state: null });
      return json({ state: JSON.parse(legacy.data), updatedAt: legacy.updated_at });
    } catch { return json({ error: 'تعذر قراءة بيانات المحل' }, 500); }
  }
  if (!originOkay(request)) return json({ error: 'طلب غير مسموح' }, 403);
  const length = Number(request.headers.get('Content-Length') || 0);
  if (length > MAX_STATE_BYTES) return json({ error: 'اقتربت البيانات من حد السعة المسموح (20 ميغابايت)' }, 413);
  let state; try { state = await request.json(); } catch { return json({ error: 'بيانات غير صالحة' }, 400); }
  if (!state || typeof state !== 'object' || !state.shop || !Array.isArray(state.products) || !Array.isArray(state.sales) || state.products.length > 100 || state.sales.length > MAX_SALES || (state.purchases && (!Array.isArray(state.purchases) || state.purchases.length > MAX_SALES))) return json({ error: 'صيغة بيانات المحل غير صحيحة أو تجاوز عدد العمليات 100,000' }, 400);
  const data = JSON.stringify(state), byteLength = enc.encode(data).length;
  if (byteLength > MAX_STATE_BYTES) return json({ error: 'اقتربت البيانات من حد السعة المسموح (20 ميغابايت)' }, 413);
  const chunks = splitUtf8(data), generation = crypto.randomUUID();
  const previous = await env.DB.prepare('SELECT generation FROM app_state_pointer WHERE id = 1').first();
  for (let index = 0; index < chunks.length; index++) await env.DB.prepare('INSERT INTO app_state_chunks (generation, chunk_index, data, updated_at) VALUES (?, ?, ?, datetime(\'now\'))').bind(generation, index, chunks[index]).run();
  await env.DB.prepare('INSERT INTO app_state_pointer (id, generation) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET generation=excluded.generation').bind(generation).run();
  if (previous?.generation) await env.DB.prepare('DELETE FROM app_state_chunks WHERE generation = ?').bind(previous.generation).run();
  await env.DB.prepare('DELETE FROM app_state WHERE id = 1').run();
  return json({ ok: true, updatedAt: new Date().toISOString(), bytes: byteLength, chunks: chunks.length });
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (env.QATRA_MIGRATION_TARGET) {
      let destination;
      try {
        destination = new URL(env.QATRA_MIGRATION_TARGET);
        if (destination.protocol !== 'https:' || destination.hostname !== 'sayyer.vitobytestudio.workers.dev'
          || destination.pathname !== '/s/qatra-water' || destination.search || destination.hash) destination = null;
      } catch { destination = null; }
      if (!destination) return json({ error: 'migration_target_unavailable' }, 503);
      if (!['GET', 'HEAD'].includes(request.method)) {
        return json({ error: 'read_only_after_migration', destination: destination.href }, 410);
      }
      if (!url.pathname.startsWith('/api/')) return Response.redirect(destination.href, 308);
    }
    if (url.pathname.startsWith('/api/')) {
      try { return await api(request, env); }
      catch { return json({ error: 'حدث خطأ أثناء الاتصال بقاعدة البيانات' }, 500); }
    }
    return env.ASSETS.fetch(request);
  }
};
