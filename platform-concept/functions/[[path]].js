const MANAGER_PATH_SHA256 = '1b68902fb62ec5a6cf5e00b5117478561c737d6d7bcc03d964fb9aaec2deeaf8';
const PRIVATE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};
const privateHtml = new Set([
  '/admin.html', '/merchant.html', '/merchant-signup.html', '/merchant-login.html',
  '/merchant', '/merchant-signup', '/merchant-login',
]);
const cleanPages = new Map([
  ['/about', '/about.html'], ['/about/', '/about.html'],
  ['/terms', '/terms.html'], ['/terms/', '/terms.html'],
  ['/privacy', '/privacy.html'], ['/privacy/', '/privacy.html'],
  ['/login', '/merchant-login.html'], ['/login/', '/merchant-login.html'],
  ['/signup', '/merchant-signup.html'], ['/signup/', '/merchant-signup.html'],
  ['/join', '/merchant-signup.html'], ['/join/', '/merchant-signup.html'],
]);

function jsonError(status, error) {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...PRIVATE_HEADERS },
  });
}

async function isManagerPath(pathname) {
  if (pathname.length !== 14) return false;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pathname)));
  const hex = [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('');
  return hex === MANAGER_PATH_SHA256;
}

function rewriteRequest(request, pathname) {
  const target = new URL(request.url);
  target.pathname = pathname;
  return new Request(target, request);
}

function withHeaders(response, additions) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(additions)) headers.set(name, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export async function onRequest({ request, env, next }) {
  const url = new URL(request.url);
  const isPreviewHost = url.hostname !== 'sayyer-public-site.pages.dev';
  const markPreview = response => isPreviewHost
    ? withHeaders(response, { 'X-Robots-Tag': 'noindex, nofollow, noarchive' })
    : response;
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    if (!env.SAYYER_API || typeof env.SAYYER_API.fetch !== 'function') return jsonError(503, 'api_unavailable');
    try { return await env.SAYYER_API.fetch(request); }
    catch { return jsonError(503, 'api_unavailable'); }
  }

  if (!['GET', 'HEAD'].includes(request.method)) return jsonError(404, 'not_found');
  if (privateHtml.has(url.pathname) || ['/admin', '/admin/'].includes(url.pathname)) return jsonError(404, 'not_found');

  let targetPath = cleanPages.get(url.pathname);
  let isPrivate = ['/login', '/login/', '/signup', '/signup/', '/join', '/join/'].includes(url.pathname);
  if (url.pathname === '/merchant-sw.js') {
    const response = await next(request);
    return markPreview(withHeaders(response, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Service-Worker-Allowed': '/s/',
      'X-Content-Type-Options': 'nosniff',
    }));
  }
  if (!targetPath && /^\/s\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\/?$/u.test(url.pathname)) {
    targetPath = '/merchant.html';
    isPrivate = true;
  }
  if (!targetPath && await isManagerPath(url.pathname)) {
    targetPath = '/admin.html';
    isPrivate = true;
  }
  if (!targetPath) return markPreview(await next());

  const response = await next(rewriteRequest(request, targetPath));
  return markPreview(isPrivate ? withHeaders(response, PRIVATE_HEADERS) : response);
}
