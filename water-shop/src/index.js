const COOKIE = 'qatra_session';
const SESSION_SECONDS = 7 * 24 * 60 * 60;
const enc = new TextEncoder();

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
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
  if (!origin) return true;
  try { return new URL(origin).host === new URL(request.url).host; } catch { return false; }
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
    let body; try { body = await request.json(); } catch { return json({ error: 'بيانات غير صالحة' }, 400); }
    if (typeof body.pin !== 'string' || body.pin.length > 128 || !await equalSecret(body.pin, env.APP_PIN)) return json({ error: 'رمز الدخول غير صحيح' }, 401);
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
    const result = await env.DB.prepare('SELECT data, updated_at FROM app_state WHERE id = 1').first();
    if (!result) return json({ state: null });
    try { return json({ state: JSON.parse(result.data), updatedAt: result.updated_at }); } catch { return json({ error: 'تعذر قراءة بيانات المحل' }, 500); }
  }
  if (!originOkay(request)) return json({ error: 'طلب غير مسموح' }, 403);
  const length = Number(request.headers.get('Content-Length') || 0);
  if (length > 1_500_000) return json({ error: 'حجم البيانات أكبر من المسموح' }, 413);
  let state; try { state = await request.json(); } catch { return json({ error: 'بيانات غير صالحة' }, 400); }
  if (!state || typeof state !== 'object' || !state.shop || !Array.isArray(state.products) || !Array.isArray(state.sales) || state.products.length > 100 || state.sales.length > 10000) return json({ error: 'صيغة بيانات المحل غير صحيحة' }, 400);
  const data = JSON.stringify(state);
  if (enc.encode(data).length > 1_500_000) return json({ error: 'حجم البيانات أكبر من المسموح' }, 413);
  await env.DB.prepare('INSERT INTO app_state (id, data, updated_at) VALUES (1, ?, datetime(\'now\')) ON CONFLICT(id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at').bind(data).run();
  return json({ ok: true, updatedAt: new Date().toISOString() });
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await api(request, env); }
      catch { return json({ error: 'حدث خطأ أثناء الاتصال بقاعدة البيانات' }, 500); }
    }
    return env.ASSETS.fetch(request);
  }
};
