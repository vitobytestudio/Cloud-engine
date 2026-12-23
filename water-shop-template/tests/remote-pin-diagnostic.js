import app from '../src/index.js';

let diagnosticResult = { state: 'pending' };
let apiFailure = null;
const originalConsoleError = console.error.bind(console);
console.error = (...args) => {
  if (args[0] === 'template-api-failure') {
    apiFailure = { name: String(args[4] || 'UnknownError'), detail: String(args[5] || '').slice(0, 220) };
  }
  originalConsoleError(...args);
};

const origin = 'https://pin-diagnostic.invalid';

async function post(env, path, body, cookie = '') {
  const headers = new Headers({ 'content-type': 'application/json', origin });
  if (cookie) headers.set('cookie', cookie);
  const response = await app.fetch(new Request(`${origin}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body)
  }), env);
  let result = {};
  try { result = await response.json(); } catch {}
  const setCookie = response.headers.get('set-cookie') || '';
  return { status: response.status, result, cookie: setCookie.split(';', 1)[0] };
}

async function getState(env, cookie) {
  const response = await app.fetch(new Request(`${origin}/api/state`, { headers: { cookie } }), env);
  return { status: response.status, body: await response.json() };
}

async function patchState(env, cookie, patch) {
  const response = await app.fetch(new Request(`${origin}/api/state`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', origin, cookie },
    body: JSON.stringify(patch)
  }), env);
  return { status: response.status, body: await response.json() };
}

export default {
  async fetch(request) {
    if (new URL(request.url).pathname === '/__diagnostic-result') {
      return Response.json(diagnosticResult, { headers: { 'cache-control': 'no-store' } });
    }
    return new Response('Not found', { status: 404 });
  },
  async scheduled(_event, env) {
    let step = 'bootstrap-login';
    try {
      const login = await post(env, '/api/login', { pin: env.APP_PIN });
      if (login.status !== 200 || !login.cookie) throw new Error(`bootstrap login HTTP ${login.status}`);
      step = 'tenant-id';
      const state = await getState(env, login.cookie);
      if (state.status !== 200 || state.body.shopId !== env.SHOP_ID || typeof state.body.demoMode !== 'boolean') throw new Error(`state tenant metadata HTTP ${state.status}`);
      step = 'tenant-scoped-restore';
      const seed = await patchState(env, login.cookie, {
        baseRevision: state.body.revision,
        requestId: crypto.randomUUID(),
        profile: { shop: { name: 'Backup seed', owner: 'Test owner', logo: '' }, settings: { theme: 'orange' } },
        upserts: [{ type: 'product', id: 'restore-probe', position: 0, data: { id: 'restore-probe', name: 'Restore probe', detail: 'Unit', price: 10, wholesalePrice: 8, cost: 5, image: '', icon: '◉' } }],
        deletes: []
      });
      if (seed.status !== 200 || !seed.body.ok) throw new Error(`backup seed PATCH HTTP ${seed.status}`);
      const seededState = await getState(env, login.cookie);
      const restore = await patchState(env, login.cookie, {
        baseRevision: seededState.body.revision,
        requestId: crypto.randomUUID(),
        profile: { shop: { name: 'Backup restored', owner: 'Test owner', logo: '' }, settings: { theme: 'green' } },
        upserts: [],
        deletes: [{ type: 'product', id: 'restore-probe' }]
      });
      if (restore.status !== 200 || !restore.body.ok) throw new Error(`tenant restore PATCH HTTP ${restore.status}`);
      const restoredState = await getState(env, login.cookie);
      if (restoredState.status !== 200 || restoredState.body.shopId !== env.SHOP_ID || restoredState.body.state.shop.name !== 'Backup restored' || restoredState.body.state.products.length !== 0) throw new Error('tenant restore did not replace only the diagnostic tenant state');
      step = 'change-pin';
      const change = await post(env, '/api/change-pin', {
        currentPin: env.APP_PIN,
        newPin: env.DIAG_NEXT_PIN
      }, login.cookie);
      if (change.status !== 200 || !change.result.ok || !change.cookie) {
        throw new Error(`change-pin HTTP ${change.status}: ${change.result.error || 'no confirmation'}`);
      }
      step = 'logout';
      const logout = await post(env, '/api/logout', {}, change.cookie);
      if (logout.status !== 200) throw new Error(`logout HTTP ${logout.status}`);
      step = 'new-pin-login';
      const relogin = await post(env, '/api/login', { pin: env.DIAG_NEXT_PIN });
      if (relogin.status !== 200) throw new Error(`new PIN login HTTP ${relogin.status}`);
      step = 'old-bootstrap-rejection';
      const oldLogin = await post(env, '/api/login', { pin: env.APP_PIN });
      if (oldLogin.status !== 401) throw new Error(`old bootstrap unexpectedly returned HTTP ${oldLogin.status}`);
      diagnosticResult = { state: 'complete', ok: true, tested: ['bootstrap-login', 'isolated-tenant-id', 'tenant-scoped-restore', 'change-pin', 'new-pin-login', 'old-pin-rejected'] };
      console.log('PIN_DIAG_PASSED', JSON.stringify(diagnosticResult));
    } catch (error) {
      diagnosticResult = {
        state: 'complete',
        ok: false,
        step,
        error: String(error?.message || 'unknown').replace(/[\r\n\t]+/g, ' ').slice(0, 220),
        apiFailure
      };
      console.error('PIN_DIAG_FAILED', JSON.stringify(diagnosticResult));
    } finally {
      try {
        await env.DB.batch([
          env.DB.prepare('DELETE FROM auth_attempts WHERE shop_id = ?').bind(env.SHOP_ID),
          env.DB.prepare('DELETE FROM auth_credentials WHERE shop_id = ?').bind(env.SHOP_ID),
          env.DB.prepare('DELETE FROM shop_records WHERE shop_id = ?').bind(env.SHOP_ID),
          env.DB.prepare('DELETE FROM store_profiles WHERE shop_id = ?').bind(env.SHOP_ID),
          env.DB.prepare('DELETE FROM store_meta WHERE shop_id = ?').bind(env.SHOP_ID)
        ]);
      } catch (error) {
        console.error('PIN_DIAG_CLEANUP_FAILED', error?.name || 'Error', String(error?.message || 'unknown').slice(0, 160));
      }
    }
  }
};
