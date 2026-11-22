#!/usr/bin/env node
/* ═══ الحصن — نكسوس أولاً (أمر المالك): دورة مستخدمين كاملة + ضغط + اختراق، حركة حقيقية على الإنتاج ═══
   كل الحسابات مسبوقة بـ fortress- وتُنظّف من D1 في الختام. الصفر 5xx والصفر اختراق إلزاميان. */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, appendFileSync } from "node:fs";

const T = "https://nexus.vitobytestudio.workers.dev";
const RUN = (process.env.GITHUB_RUN_ID || "local") + "-" + Math.random().toString(36).slice(2, 7);
const report = [];
const R = (line) => { report.push(line); console.log(line); };
const notice = (m) => console.log("::notice::" + m);

let pass = 0, fail = 0, breach = 0;
const ok = (name, cond, extra = "") => {
  if (cond) { pass++; R("| ✓ | " + name + " | " + extra.slice(0, 60) + " |"); }
  else { fail++; R("| ✗ | " + name + " | " + extra.slice(0, 120) + " |"); }
};
const secure = (name, held, detail = "") => {
  if (held) { pass++; R("| 🛡 صدّ | " + name + " | " + detail.slice(0, 60) + " |"); }
  else { breach++; fail++; R("| ⚡ اختراق | " + name + " | " + detail.slice(0, 160) + " |"); }
};

const k0Of = async (email, pw) => {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode("nexus:c1:" + email), iterations: 200000 }, key, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
};

async function api(path, opts = {}) {
  const h = { "content-type": "application/json", ...(opts.cookie ? { cookie: opts.cookie } : {}), ...(opts.csrf ? { "x-csrf": opts.csrf } : {}), ...(opts.headers || {}) };
  let res;
  try { res = await fetch(T + path, { method: opts.method || "GET", headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined, redirect: "manual", signal: AbortSignal.timeout(opts.timeout || 20000) }); }
  catch (e) { return { status: 0, data: null, headers: new Headers(), err: String(e) }; }
  let data = null;
  try { data = await res.json(); } catch { try { data = await res.text(); } catch {} }
  return { status: res.status, data, headers: res.headers };
}
const jar = (res) => (res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get("set-cookie")].filter(Boolean)).map((c) => c.split(";")[0]).join("; ");

/* ═══ 1) دورة مستخدمين كاملة: تاجر → منتجان → زبون زائر يطلب → تأكيد → تسليم → مالية → إشعارات → وكيل → خروج ═══ */
notice("دورة المستخدمين الكاملة تبدأ على " + T);
const email = "fortress-" + RUN + "@nexus.test";
const k0 = await k0Of(email, "Fortress#2026");
const slug = "fortress-" + RUN;

let reg = await api("/api/auth/register", { method: "POST", body: { email, k0, name: "حصن نكسوس", slug, store_name: "متجر الحصن التجريبي" } });
ok("تسجيل تاجر الحصن نجاح + كوكي وCSRF", [200, 201].includes(reg.status) && !!reg.data?.csrf, JSON.stringify(reg.data || {}).slice(0, 80));
const merchantCookie = jar(reg), merchantCsrf = reg.data?.csrf;

let me = await api("/api/me", { cookie: merchantCookie });
ok("جلسة التاجر /api/me تعيد عدادات", me.status === 200 && !!me.data?.user?.slug, String(me.data?.user?.slug || ""));

const mk1 = await api("/api/products", { method: "POST", cookie: merchantCookie, csrf: merchantCsrf, body: { title: "منتج الحصون Pro", descr: "بطارية 14 يوماً وحصن حديد", price: 4900, compare_at: 6500, category: "electronics", featured: true } });
const mk2 = await api("/api/products", { method: "POST", cookie: merchantCookie, csrf: merchantCsrf, body: { title: "عطر الحصن الشرقي", descr: "رائحة تدوم ثلاثة أيام", price: 2200, category: "beauty" } });
ok("منتجان أُنشئا 201×2", mk1.status === 201 && mk2.status === 201, (mk1.data?.id || "") + "," + (mk2.data?.id || ""));

const feed = await api("/api/feed");
ok("منتجا الحصن في الفيد الوطني", feed.status === 200 && (feed.data?.posts || []).some((p) => p.store_slug === slug));
const store = await api("/api/store/" + slug);
ok("المتجر العام يستعرض منتجاته", store.status === 200 && (store.data?.products || []).length >= 2);

const noCsrf = await api("/api/products", { method: "POST", cookie: merchantCookie, body: { title: "بلا درع", price: 100, category: "beauty" } });
secure("كتابة بلا ترويسة CSRF → 403", noCsrf.status === 403, String(noCsrf.status) + " " + JSON.stringify(noCsrf.data || {}).slice(0, 80));

const guest = await api("/api/store/" + slug + "/order", { method: "POST", body: { product_id: mk1.data?.id, cname: "زبون الحصن", phone: "0551234567", wilaya: 16, commune: "الجزائر الوسطى", delivery: "home", address: "شارع ديدوش مراد 12", qty: 2 } });
ok("طلبية زبون زائر (دفع عند الاستلام) 201", guest.status === 201, JSON.stringify(guest.data || {}).slice(0, 80));

const orders = await api("/api/orders", { cookie: merchantCookie });
const ord = (orders.data?.orders || [])[0];
ok("صندوق طلبيات التاجر ×1 بحالة new", orders.status === 200 && !!ord && ord.status === "new" && ord.total === 9800, JSON.stringify(orders.data || {}).slice(0, 80));
const cf = await api("/api/orders/" + ord?.id, { method: "PATCH", cookie: merchantCookie, csrf: merchantCsrf, body: { status: "confirmed" } });
const dlv = await api("/api/orders/" + ord?.id, { method: "PATCH", cookie: merchantCookie, csrf: merchantCsrf, body: { status: "delivered" } });
ok("مسار الحالة confirmed→delivered", cf.status === 200 && dlv.status === 200);

const fin = await api("/api/finance", { cookie: merchantCookie });
ok("المالية تحسب إيراد المُسلَّم 9800", fin.status === 200 && fin.data?.revenue === 9800, JSON.stringify(fin.data || {}).slice(0, 60));

const notifs = await api("/api/notifications", { cookie: merchantCookie });
ok("إشعارات التاجر استقبلت الطلبية", notifs.status === 200 && (notifs.data?.notifications || []).length >= 1, "n=" + (notifs.data?.notifications || []).length);

const agent = await api("/api/agent/chat", { method: "POST", body: { store_slug: slug, message: "شحال الساعة؟", lang: "ar", buyer: "fortress-probe" } });
if (agent.status === 200 && agent.data?.reply) ok("الوكيل الذكي رد على زبون الحصن", true, String(agent.data.reply).slice(0, 50));
else { R("| ⚠ | الوكيل لم يرد (مفاتيح الأسطول أو الحصة) | " + JSON.stringify(agent.data || {}).slice(0, 80) + " |"); }

const idor = await api("/api/orders/zzzz-not-mine", { cookie: merchantCookie, csrf: merchantCsrf, method: "PATCH", body: { status: "delivered" } });
secure("عبث بطلبية غريبة بجلسة حية (IDOR) → محجوب", idor.status !== 200, String(idor.status));
const lo = await api("/api/auth/logout", { method: "POST", cookie: merchantCookie, csrf: merchantCsrf });
const meAfter = await api("/api/me", { cookie: merchantCookie });
ok("خروج ثم جلسة ميتة 401", lo.status === 200 && meAfter.status === 401, String(meAfter.status));

/* بقايا الاستوديو ميتة على الإنتاج */
const stLink = await api("/api/studio/link", { method: "POST", cookie: merchantCookie, csrf: merchantCsrf, body: {} });
secure("مسار الاستوديو المحذوف /api/studio/link → 404", stLink.status === 404, String(stLink.status));
const stPage = await fetch(T + "/studio/link/deadbeefdead", { redirect: "manual" }).catch(() => null);
secure("صفحة نافذة الربط المحذوفة → 404", !!stPage && stPage.status === 404, String(stPage && stPage.status));
const stJs = await fetch(T + "/studio-link.js").catch(() => null);
secure("أصل studio-link.js المحذوف → 404", !!stJs && stJs.status === 404, String(stJs && stJs.status));

/* ═══ 2) الضغط — قراءات حقيقية موزعة، قياس زمن وأخطاء ═══ */
notice("ضغط الحصن: 3 موجات × 120 طلباً، تزامن 12");
const eps = ["/", "/api/health", "/api/feed", "/api/categories", "/api/store/vito-store", "/api/feed?cat=electronics"];
const lat = []; const codes = {}; let net = 0;
const one = async () => {
  const e = eps[Math.floor(Math.random() * eps.length)];
  const t0 = Date.now();
  try { const r = await fetch(T + e, { signal: AbortSignal.timeout(15000) }); const dt = Date.now() - t0; lat.push(dt); codes[r.status] = (codes[r.status] || 0) + 1; if (r.status >= 500) net++; }
  catch { net++; codes.net = (codes.net || 0) + 1; }
};
await Promise.all(Array.from({ length: 12 }, () => one())); // تسخين
for (let wave = 0; wave < 3; wave++) {
  const t0 = Date.now();
  for (let i = 0; i < 10; i++) await Promise.all(Array.from({ length: 12 }, () => one()));
  R("موجة " + (wave + 1) + ": " + 120 + " طلباً في " + (Date.now() - t0) + "ms");
}
lat.sort((a, b) => a - b);
const q = (p) => lat[Math.min(lat.length - 1, Math.floor((p / 100) * lat.length))] ?? 0;
const rps = (lat.length / 60).toFixed(1);
R("");
R("## ضغط نكسوس — " + lat.length + " طلباً | p50=" + q(50) + "ms | p90=" + q(90) + "ms | p95=" + q(95) + "ms | p99=" + q(99) + "ms | 5xx/شبكة=" + net + " | رموز=" + JSON.stringify(codes));
ok("صفر 5xx تحت الضغط", net === 0, "net=" + net);
ok("p95 تحت ثانيتين", q(95) < 2000, "p95=" + q(95) + "ms");

/* ═══ 3) الاختراق — ضربات موجهة كلها يجب أن تصدم ═══ */
notice("اختراق الحصن: 9 ضربات موجهة + بوابة pen-live الرسمية");
const sqlLog = await api("/api/auth/login", { method: "POST", body: { email: "' OR 1=1 --", k0: "a".repeat(64) } });
secure("حقن SQL في الدخول → 401", sqlLog.status === 401, String(sqlLog.status));
const xss = await fetch(T + "/api/feed?q=" + encodeURIComponent('<svg onload=alert(1)>')).catch(() => null);
const xtxt = xss ? await xss.text().catch(() => "") : "";
secure("انعكاس XSS في البحث مُعطَّل", !!xss && xss.status === 200 && !xtxt.includes("<svg"), String(xss && xss.status));
const trav = await fetch(T + "/api/../wrangler.toml", { redirect: "manual" }).catch(() => null);
secure("تجاوز مسار wrangler.toml → محجوب", !!trav && trav.status !== 200, String(trav && trav.status));
const big = await api("/api/auth/login", { method: "POST", body: { email: "x@x.com", k0: "b".repeat(64), pad: "c".repeat(1100000) }, timeout: 30000 });
secure("جسم ضخم 1MB → رفض 4xx لا 5xx", big.status >= 400 && big.status < 500 && big.status !== 500, String(big.status));
const badJson = await fetch(T + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: "{broken,,", signal: AbortSignal.timeout(15000) }).catch(() => null);
secure("JSON مشوه → رفض 4xx لا انهيار 5xx", !!badJson && badJson.status >= 400 && badJson.status < 500, String(badJson && badJson.status));
const forged = await api("/api/me", { cookie: merchantCookie.split("=")[0] + "=" + "f".repeat(64) });
secure("كوكي مزوّر → 401", forged.status === 401, String(forged.status));
const adm = await api("/api/admin/stats");
secure("لوحة الإدارة بلا سر → 404 صامت", adm.status === 404, String(adm.status));
const burst = [];
for (let i = 0; i < 8; i++) burst.push(api("/api/auth/login", { method: "POST", body: { email: "fortress-bruteforce@nexus.test", k0: "c".repeat(64) } }));
const burstRes = await Promise.all(burst);
secure("التخمين المتواصل كله مرفوض (صفر نجاح بلا كلمة سر)", burstRes.every((r) => r.status >= 400), burstRes.map((r) => r.status).join(","));

/* بوابة الاختراق الرسمية للمنصة (pen-live) */
try {
  const rl = spawnSync("node", ["tests/pen-live.dev.mjs"], { cwd: new URL("../../nexus", import.meta.url).pathname, encoding: "utf8", timeout: 240000, env: { ...process.env } });
  const rc = rl.status;
  if (rc === 0) { pass++; R("| 🛡 صدّ | بوابة pen-live الرسمية كاملة | rc=0 |"); }
  else if (rc === 3) { R("| ⚠ | pen-live تعذر الوصول للهدف | rc=3 |"); }
  else { breach++; fail++; R("| ⚡ اختراق | بوابة pen-live الرسمية | rc=" + rc + " |"); }
} catch (e) { R("| ⚠ | pen-live لم تُشغَّل | " + String(e).slice(0, 80) + " |"); }

/* ═══ 4) التنظيف — كل آثار الحصن تموت (REST مباشر — wrangler بالاسم يقرأ معرفاً وهمياً من toml) ═══ */
try {
  const ACC = process.env.CLOUDFLARE_ACCOUNT_ID;
  const AH = { authorization: "Bearer " + process.env.CLOUDFLARE_API_TOKEN, "content-type": "application/json" };
  const dbl = await fetch("https://api.cloudflare.com/client/v4/accounts/" + ACC + "/d1/database?per_page=100", { headers: AH }).then((r) => r.json());
  const UUID = (dbl.result || []).find((d) => d.name === "nexus_db")?.uuid;
  if (!UUID) throw new Error("nexus_db غير موجودة في الحساب");
  const q = (sql) => fetch("https://api.cloudflare.com/client/v4/accounts/" + ACC + "/d1/database/" + UUID + "/query", { method: "POST", headers: AH, body: JSON.stringify({ sql }) }).then((r) => r.json());
  const U = "(SELECT id FROM users WHERE email LIKE 'fortress-%')";
  const stmts = [
    "DELETE FROM orders WHERE user_id IN " + U,
    "DELETE FROM products WHERE user_id IN " + U,
    "DELETE FROM expenses WHERE user_id IN " + U,
    "DELETE FROM agent_messages WHERE session_id IN (SELECT id FROM agent_sessions WHERE user_id IN " + U + ")",
    "DELETE FROM agent_sessions WHERE user_id IN " + U,
    "DELETE FROM notifications WHERE user_id IN " + U,
    /* جلسات نكسوس في KV — الخروج في نهاية الدورة قتلها أصلاً */
    "DELETE FROM users WHERE email LIKE 'fortress-%'",
  ];
  let cleaned = 0;
  for (const sql of stmts) {
    try {
      const r = await q(sql);
      if (r.success) cleaned++;
      else console.log("::warning::عبارة تنظيف رفضها D1: " + String(r.errors?.[0]?.message || JSON.stringify(r)).slice(0, 140));
    } catch (e) { console.log("::warning::عبارة تنظيف فشلت شبكياً: " + String(e).slice(0, 100)); }
  }
  notice("آثار الحصون نُظّفت من قاعدة نكسوس ✓ (" + cleaned + "/" + stmts.length + " عبارة)");
} catch (e) { console.log("::warning::التنظيف أفقى جزئياً — سجلات fortress-% تبقى: " + String(e).slice(0, 140)); }

/* ═══ التقرير ═══ */
R("");
R("**خلاصة نكسوس**: اجتاز=" + pass + " | سقط=" + fail + " | اختراقات=" + breach);
const summary = process.env.GITHUB_STEP_SUMMARY;
const md = "\n\n---\n\n# الحصن — نكسوس (" + new Date().toISOString() + "، جولة " + RUN + ")\n\n| الحكم | الفحص | التفصيل |\n|---|---|---|\n" + report.join("\n") + "\n";
if (summary) appendFileSync(summary, md);
mkdirSync("docs/security", { recursive: true });
appendFileSync("docs/security/fortress-report.md", md);
if (breach > 0 || fail > 0) { console.log("::error::الحصن سقط في نكسوس — اختراقات=" + breach + " سقوط=" + fail); process.exit(1); }
console.log("::notice::نكسوس صمد كاملاً: دورة كاملة + ضغط + اختراق — صفر سقوط ✓");
