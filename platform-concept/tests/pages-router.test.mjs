import assert from 'node:assert/strict';
import test from 'node:test';
import { onRequest } from '../functions/[[path]].js';

const request = (path, init = {}) => new Request(`https://sayyer-public-site.pages.dev${path}`, init);
const staticNext = async incoming => new Response(`asset:${new URL(incoming.url).pathname}`, {
  headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=60' },
});

test('Pages routes clean public paths to their existing static documents without private cache rules', async () => {
  for (const [path, expected] of [['/about', '/about.html'], ['/terms/', '/terms.html'], ['/privacy', '/privacy.html']]) {
    let rewritten;
    const response = await onRequest({ request: request(path), env: {}, next: async req => {
      rewritten = new URL(req.url).pathname;
      return staticNext(req);
    } });
    assert.equal(rewritten, expected);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'public, max-age=60');
    assert.equal(response.headers.get('X-Robots-Tag'), null);
  }
});

test('Pages preserves private merchant and manager route protections while rewriting only safe reads', async () => {
  for (const [path, expected] of [['/login', '/merchant-login.html'], ['/join/', '/merchant-signup.html'], ['/s/store-123/', '/merchant.html']]) {
    let rewritten;
    const response = await onRequest({ request: request(path), env: {}, next: async req => {
      rewritten = new URL(req.url).pathname;
      return staticNext(req);
    } });
    assert.equal(rewritten, expected);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow, noarchive');
    assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
    assert.equal(response.headers.get('X-Frame-Options'), 'DENY');
  }
  for (const path of ['/admin.html', '/admin', '/admin/', '/merchant.html', '/merchant', '/merchant-login.html', '/merchant-login', '/merchant-signup.html', '/merchant-signup']) {
    const response = await onRequest({ request: request(path), env: {}, next: staticNext });
    assert.equal(response.status, 404, `${path} must not expose a private asset by filename`);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
  }
  const post = await onRequest({ request: request('/login', { method: 'POST' }), env: {}, next: staticNext });
  assert.equal(post.status, 404, 'private HTML rewrites never answer non-read methods');
});

test('Pages proxies API requests to the Worker binding unchanged and fails closed if binding is absent', async () => {
  const incoming = request('/api/merchant/session?source=pages', { headers: {
    Origin: 'https://sayyer-public-site.pages.dev', Cookie: '__Host-platform_admin=fixture',
  } });
  let forwarded;
  const env = { SAYYER_API: { fetch: async value => {
    forwarded = value;
    return new Response('{"error":"unauthorized"}', { status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  } } };
  const response = await onRequest({ request: incoming, env, next: staticNext });
  assert.equal(response.status, 401);
  assert.equal(new URL(forwarded.url).origin, 'https://sayyer-public-site.pages.dev');
  assert.equal(new URL(forwarded.url).pathname, '/api/merchant/session');
  assert.equal(forwarded.headers.get('Origin'), 'https://sayyer-public-site.pages.dev');
  assert.equal(forwarded.headers.get('Cookie'), '__Host-platform_admin=fixture');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null, 'same-origin proxy does not add permissive CORS headers');
  const missing = await onRequest({ request: request('/api/health'), env: {}, next: staticNext });
  assert.equal(missing.status, 503);
  assert.equal(await missing.text(), '{"error":"api_unavailable"}');
});

test('Pages preview host is marked noindex while the production Pages host remains indexable', async () => {
  const previewRequest = new Request('https://branch-name.sayyer-public-site.pages.dev/');
  const preview = await onRequest({ request: previewRequest, env: {}, next: req => staticNext(req || previewRequest) });
  assert.equal(preview.headers.get('X-Robots-Tag'), 'noindex, nofollow, noarchive');
  const productionRequest = request('/');
  const production = await onRequest({ request: productionRequest, env: {}, next: req => staticNext(req || productionRequest) });
  assert.equal(production.headers.get('X-Robots-Tag'), null);
});

test('Pages serves the scoped service worker without allowing cross-origin registration', async () => {
  const response = await onRequest({ request: request('/merchant-sw.js'), env: {}, next: staticNext });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'application/javascript; charset=utf-8');
  assert.equal(response.headers.get('Cache-Control'), 'no-cache');
  assert.equal(response.headers.get('Service-Worker-Allowed'), '/s/');
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
});
