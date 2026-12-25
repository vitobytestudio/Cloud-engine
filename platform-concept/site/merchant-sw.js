const CACHE_NAME = 'sayyer-merchant-shell-v17';
const SHELL = [
  '/merchant.html', '/merchant.css', '/merchant-template.css', '/merchant-agent-ui.css',
  '/voice-preview.css', '/merchant-pos.css', '/operation-history.css', '/merchant-i18n.css',
  '/merchant-typography.css', '/merchant-analytics.css', '/merchant-offline.css', '/merchant-debts.css', '/merchant.js', '/merchant-i18n.js',
  '/assets/producer-company-mark.jpg', '/favicon.svg',
];
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(SHELL.filter(path => path !== '/merchant.html').map(path => cache.add(path).catch(() => undefined)));
    const workspace = new URL(self.location.href).searchParams.get('workspace') || '';
    if (/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u.test(workspace)) {
      try { const response = await fetch(`/s/${encodeURIComponent(workspace)}`); if (response.ok) await cache.put('/merchant.html', response); } catch { /* shell may be refreshed on a later online visit */ }
    }
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('sayyer-merchant-') && key !== CACHE_NAME) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || request.method !== 'GET' || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate' && /^\/s\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\/?$/u.test(url.pathname)) {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) { const cache = await caches.open(CACHE_NAME); await cache.put('/merchant.html', response.clone()); }
        return response;
      } catch { return (await caches.match('/merchant.html')) || Response.error(); }
    })());
    return;
  }
  if (SHELL.includes(url.pathname) || /\.(?:woff2|svg|png|jpg|jpeg)$/u.test(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cacheKey = new Request(`${url.origin}${url.pathname}`);
      try {
        const shouldRevalidate = SHELL.includes(url.pathname) && /\.(?:html|js|css)$/u.test(url.pathname);
        const networkRequest = shouldRevalidate ? new Request(request, { cache: 'no-store' }) : request;
        const response = await fetch(networkRequest);
        if (response.ok && response.type === 'basic') {
          await cache.put(cacheKey, response.clone());
          return response;
        }
        return (await cache.match(cacheKey)) || response;
      } catch { return (await cache.match(cacheKey)) || Response.error(); }
    })());
  }
});
