/* ═══ الخزينة — Service Worker: الصدفة والأصول تعيش في كاش الجهاز ═══
   التنقل: شبكة أولاً (يدعم تدوير الرابط) وكاش عند الفشل — الأصول: كاش أولاً.
   الواجهات /api و /health و /rates: شبكة حصراً — لا تُخزَّن أبداً. */
"use strict";
const CACHE = "kz-v6";
const STATIC = ["/app.css?v=106", "/ledger.js?v=106", "/app.js?v=106"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(STATIC)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (u.pathname.includes("/api/") || u.pathname === "/health" || u.pathname.endsWith("/rates")) return; /* الشبكة حصراً */
  if (u.hostname === "fonts.googleapis.com" || u.hostname === "fonts.gstatic.com") {
    e.respondWith(caches.open(CACHE).then(async (c) => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      try { const r = await fetch(e.request); if (r.ok) c.put(e.request, r.clone()); return r; } catch { return hit || Response.error(); }
    }));
    return;
  }
  if (e.request.mode === "navigate") {
    e.respondWith((async () => {
      try { const r = await fetch(e.request); if (r.ok) { const c = await caches.open(CACHE); c.put(e.request, r.clone()); } return r; }
      catch { const hit = await caches.match(e.request); return hit || Response.error(); }
    })());
    return;
  }
  /* الأصول المحلية — كاش أولاً */
  if (u.origin === self.location.origin && (u.pathname.startsWith("/app.") || u.pathname.startsWith("/ledger.") || u.pathname.startsWith("/icon") || u.pathname === "/sw.js")) {
    e.respondWith(caches.open(CACHE).then(async (c) => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok) c.put(e.request, r.clone());
      return r;
    }));
  }
});
