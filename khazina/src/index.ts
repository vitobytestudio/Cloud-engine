/* ═══ الخزينة — نظام تتبع مالي شخصي مشفر صفر-معرفة (خاص بالمالك حصراً) ═══
   طبقات الحماية: 1) رابط سري لا يُخمَّن (hex24 في D1) 2) كلمة سر → PBKDF2 مزدوج (مصادقة + مفتاح بيانات في المتصفح)
   3) جلسة كوكي Strict + CSRF. الخادم أعمى: يخزن iv+ct فقط — لا مبلغ ولا عملة ولا ملاحظة تُقرأ هنا. */
import type { Env } from "./env";
import { now, hex, str, sha256hex, ctEqual, setting, setSetting, rl, createSession, getSession, destroySession, sessionCookie, clearCookie, rates } from "./lib";

const json = (b: unknown, st = 200, h: Record<string, string> = {}) =>
  new Response(JSON.stringify(b), { status: st, headers: { "content-type": "application/json", "cache-control": "no-store", ...h } });
const bad = (e: string, st = 400) => json({ error: e }, st);
const body = async (req: Request): Promise<Record<string, unknown>> => { try { return (await req.json()) as Record<string, unknown>; } catch { return {}; } };

async function linkToken(env: Env): Promise<string | null> {
  return setting(env, "link_token");
}

/* ─── الصدفة الواحدة: هيكل التطبيق — بلا بيانات، الكل يعمل بالجافاسكربت في المتصفح ─── */
const SHELL_HTML = (token: string) => `<!doctype html><html lang="ar" dir="rtl"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>الخزينة — خاص</title>
<script>try{document.documentElement.dataset.theme=localStorage.getItem("kz_theme")==="light"?"light":"dark"}catch(e){}</script>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%23000'/%3E%3Ccircle cx='16' cy='16' r='7' fill='%23f26207'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Reem+Kufi:wght@400;500;600;700&family=Tajawal:wght@400;500;700;800&family=Space+Grotesk:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/app.css?v=106">
</head><body data-token="${token}">
<div id="app"></div>
<div id="modal-root"></div>
<div id="toast-root"></div>
<script src="/ledger.js?v=106" defer></script>
<script src="/app.js?v=106" defer></script>
<script>if("serviceWorker" in navigator)navigator.serviceWorker.register("/sw.js").catch(()=>{});</script>
</body></html>`;

/* ═══ المسارات ═══ */
export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const p = url.pathname;
    const ip = req.headers.get("cf-connecting-ip") ?? "x";
    const https = url.protocol === "https:";

    if (p === "/health") return json({ ok: true, app: "vito-khazina", env: env.ENVIRONMENT || "production" });
    if (p === "/app.css" || p === "/app.js" || p === "/ledger.js" || p === "/sw.js" || p.startsWith("/icon")) {
      return env.ASSETS ? env.ASSETS.fetch(req) : new Response(null, { status: 404 });
    }
    if (p === "/" || p === "/favicon.ico") return new Response(null, { status: 404 }); /* لا شيء للعابرين */

    /* الرابط السري — البوابة الأولى: /v/<hex24>/... */
    const m = /^\/v\/([0-9a-f]{48})(\/.*)?$/.exec(p);
    if (!m) return new Response(null, { status: 404 });
    const tok = m[1];
    const real = await linkToken(env);
    if (!real || !ctEqual(tok, real)) return new Response(null, { status: 404 });
    const api = m[2] || "/";

    if (api === "/" && req.method === "GET") {
      if (!(await rl(env, "shell:" + ip, 60, 3600))) return new Response(null, { status: 429 });
      return new Response(SHELL_HTML(tok), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "referrer-policy": "no-referrer" } });
    }

    if (!api.startsWith("/api/")) return new Response(null, { status: 404 });

    /* ═══ قبل الجلسة ═══ */
    if (api === "/api/state" && req.method === "GET") {
      const s = await getSession(env, req);
      const v = await setting(env, "verifier");
      return json({ link: true, has_verifier: !!v, authed: !!s, csrf: s?.csrf ?? null });
    }
    if (api === "/api/setup" && req.method === "POST") {
      if (await setting(env, "verifier")) return bad("already_setup", 409);
      if (!(await rl(env, "setup:" + ip, 5, 3600))) return bad("too_many", 429);
      const b = await body(req);
      const k0 = str(b, "k0auth");
      if (!/^[0-9a-f]{64}$/.test(k0)) return bad("invalid");
      await setSetting(env, "verifier", await sha256hex(k0));
      return json({ ok: true });
    }
    if (api === "/api/login" && req.method === "POST") {
      if (!(await rl(env, "login:" + ip, 10, 3600))) return bad("too_many", 429);
      const b = await body(req);
      const k0 = str(b, "k0auth");
      if (!/^[0-9a-f]{64}$/.test(k0)) return bad("invalid");
      const v = await setting(env, "verifier");
      if (!v) return bad("not_setup", 409);
      if (!ctEqual(await sha256hex(k0), v)) return bad("wrong_password", 401);
      const s = await createSession(env);
      return json({ ok: true, csrf: s.csrf }, 200, { "set-cookie": sessionCookie(s.tok, https) });
    }

    /* ═══ بعد الجلسة — كل مسار يتطلب جلسة + CSRF للمطابقات ═══ */
    const s = await getSession(env, req);
    if (!s) return bad("auth_required", 401);
    const csrf = req.headers.get("x-csrf") || "";
    if (req.method !== "GET" && !ctEqual(csrf, s.csrf)) return bad("bad_csrf", 403);

    if (api === "/api/me" && req.method === "GET") return json({ ok: true, csrf: s.csrf });
    if (api === "/api/logout" && req.method === "POST") {
      await destroySession(env, req);
      return json({ ok: true }, 200, { "set-cookie": clearCookie });
    }

    if (api === "/api/rates" && req.method === "GET") {
      const r = await rates(env);
      if (!r) return bad("fx_unavailable", 503);
      return json(r);
    }

    if (api === "/api/recs" && req.method === "GET") {
      if (!(await rl(env, "recs:" + ip, 120, 3600))) return bad("too_many", 429);
      const rows = await env.DB.prepare("SELECT id, ts, iv, ct FROM recs ORDER BY ts DESC LIMIT 5000").all<{ id: string; ts: number; iv: string; ct: string }>();
      return json({ ok: true, recs: rows.results ?? [] });
    }
    if (api === "/api/rec" && req.method === "POST") {
      if (!(await rl(env, "write:" + ip, 200, 3600))) return bad("too_many", 429);
      const b = await body(req);
      const iv = str(b, "iv"), ct = str(b, "ct"), cid = str(b, "cid");
      if (!/^[0-9a-zA-Z+/]{16,32}={0,2}$/.test(iv) || ct.length < 24 || ct.length > 4000) return bad("invalid");
      if (cid) {
        /* إزالة التكرار للمعلق المزامن: نفس cid مرتين → يرد بمعرف القائم بلا كتابة (المزامنة آمنة للتكرار) */
        const c0 = await env.DB.prepare("SELECT id FROM recs WHERE id LIKE ?1").bind("dup_" + cid + "_%").first<{ id: string }>();
        if (c0?.id) {
          const real = c0.id.slice(4 + cid.length + 1);
          return json({ ok: true, id: real, ts: 0, dupe: true });
        }
      }
      const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM recs").first<{ n: number }>();
      if ((c?.n ?? 0) >= 8000) return bad("full", 409);
      const id = cid ? "dup_" + cid + "_" + hex(12) : hex(12), ts = now();
      await env.DB.prepare("INSERT INTO recs (id, ts, iv, ct) VALUES (?1, ?2, ?3, ?4)").bind(id, ts, iv, ct).run();
      return json({ ok: true, id, ts }, 201);
    }
    if (api === "/api/del" && req.method === "POST") {
      const b = await body(req);
      const id = str(b, "id");
      if (!/^[0-9a-f]{24}$/.test(id)) return bad("invalid");
      await env.DB.prepare("DELETE FROM recs WHERE id = ?1").bind(id).run();
      return json({ ok: true });
    }

    return new Response(null, { status: 404 });
  },
}
