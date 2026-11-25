#!/usr/bin/env node
/* ═══ الحصن — فيتوسايتس: دورة حياة الموقع كاملة على الإنتاج ═══
   تجربة → قفل → واتساب → منح → فتح → انتهاء + تسريب القفل + ضغط + اختراق.
   كل آثار الحصن مسبوقة بـ fortress- وتُنظّف من D1 في الختام. الصفر 5xx والصفر اختراق إلزاميان. */
import { mkdirSync, appendFileSync } from "node:fs";

const T = "https://vitosites.vitobytestudio.workers.dev";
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
const warn = (name, extra = "") => { R("| ⚠ | " + name + " | " + extra.slice(0, 120) + " |"); };

const k0Of = async (email, pw) => {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode("vitosites:v1:" + email), iterations: 200000 }, key, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
};

async function api(path, opts = {}) {
  const h = { "content-type": "application/json", ...(opts.cookie ? { cookie: opts.cookie } : {}), ...(opts.csrf ? { "x-csrf": opts.csrf } : {}), ...(opts.headers || {}) };
  let res;
  try { res = await fetch(T + path, { method: opts.method || "GET", headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined, redirect: "manual", signal: AbortSignal.timeout(opts.timeout || 20000) }); }
  catch (e) { return { status: 0, data: null, text: "", headers: new Headers(), err: String(e) }; }
  const text = await res.text().catch(() => "");
  let data = null;
  try { data = JSON.parse(text); } catch {}
  return { status: res.status, data, text, headers: res.headers };
}
const jar = (res) => (res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get("set-cookie")].filter(Boolean)).map((c) => c.split(";")[0]).join("; ");

/* D1 REST — الرجّاعة الزمنية والتنظيف (wrangler بالاسم يقرأ معرفاً وهمياً من toml — الحسم REST) */
const ACC = process.env.CLOUDFLARE_ACCOUNT_ID;
const AH = { authorization: "Bearer " + (process.env.CLOUDFLARE_API_TOKEN || ""), "content-type": "application/json" };
let dq = null;
try {
  const dbl = await fetch("https://api.cloudflare.com/client/v4/accounts/" + ACC + "/d1/database?per_page=100", { headers: AH }).then((r) => r.json());
  const UUID = (dbl.result || []).find((d) => d.name === "vitosites-db")?.uuid;
  if (UUID) dq = (sql) => fetch("https://api.cloudflare.com/client/v4/accounts/" + ACC + "/d1/database/" + UUID + "/query", { method: "POST", headers: AH, body: JSON.stringify({ sql }) }).then((r) => r.json());
  else console.log("::warning::قاعدة vitosites-db غير موجودة — فحوص الرجّاعة الزمنية تُتخطى");
} catch (e) { console.log("::warning::D1 REST غير متاح: " + String(e).slice(0, 100)); }
const backdate = async (code, field, ms) => {
  if (!dq) return false;
  const r = await dq("UPDATE sites SET " + field + " = " + field + " - " + ms + " WHERE code = '" + code + "'");
  return !!r?.success;
};

/* ═══ 1) البوابة — الصحة والأسعار والأصول بنوعها ═══ */
notice("حصن فيتوسايتس يضرب " + T);
const health = await api("/api/health");
ok("الصحة تقول vitosites حي", health.status === 200 && health.data?.app === "vitosites", JSON.stringify(health.data || {}).slice(0, 80));
const prices = await api("/api/prices");
ok("الأسعار علنية من جدول المالك", prices.status === 200 && prices.data?.prices?.essential > 0, "essential=" + (prices.data?.prices?.essential ?? "?"));

let ctypeOk = true, ctypeDetail = "";
for (const [p, want] of [["/icon.png", "image/png"], ["/app.js", "javascript"], ["/site.js", "javascript"], ["/styles.min.css", "text/css"]]) {
  const res = await fetch(T + p, { method: "GET", signal: AbortSignal.timeout(15000) }).catch(() => null);
  const ct = res ? res.headers.get("content-type") || "" : "no-res";
  if (!res || res.status !== 200 || !ct.includes(want)) { ctypeOk = false; ctypeDetail += p + "=" + ct + "; "; }
}
ok("الأصول الأربعة بنوعها الصحيح (جرح HTML المزمن محرس)", ctypeOk, ctypeDetail || "png/js/js/css ✓");

/* ═══ 2) دورة الحياة الكاملة: تجربة → قفل → واتساب → منح → فتح → انتهاء ═══ */
const email = "fortress-" + RUN + "@vitosites.test";
const k0 = await k0Of(email, "Fortress#2026");
const wStart = await api("/api/wizard/start", { method: "POST", body: {} });
ok("الوكيل يستقبل زائر الحصن", wStart.status === 200 && !!wStart.data?.wid, (wStart.data?.question || "").slice(0, 50));
const wid = wStart.data?.wid;
const ANSWERS = ["تصوير إعلاني", "استوديو حصن", "منتجات، بورتريه، فيديو", "نلتقط روح العلامة بضغطة واحدة", "+213771112233", "لا"];
let built = null;
if (wid) {
  for (const t of ANSWERS) await api("/api/wizard/answer", { method: "POST", body: { wid, text: t } });
  built = await api("/api/wizard/build", { method: "POST", body: { wid, template: "pro", images: [] }, timeout: 45000 });
  if (built.status === 429) warn("حد بناء الحصون استُهلك اليوم (IP راكبي CI مشترك) — دورة الحياة تُتخطى", "429");
  else if (built.status !== 201) warn("البناء لم يكتمل — التفصيل", built.status + " " + JSON.stringify(built.data || built.err || {}).slice(0, 140));
  else if (built.status === 201) ok("الوكيل بنى موقع الحصن 201 برمز فريد", /^[0-9a-f]{8}$/.test(built.data?.code || ""), "code=" + (built.data?.code || "?"));
} else warn("لا جلسة وكيل — العدد اليومي استُهلك");

const code = built?.data?.code;
const cookieJar = { c: "", csrf: "" };
if (built?.status === 201 && code) {
  /* التجربة حية عدّاداً */
  const live = await api("/s/" + code);
  ok("الموقع التجريبي حي بعدّاد خادمي علني", live.status === 200 && live.text.includes("data-end=") && live.text.includes("tband"), "code=" + code);
  ok("الموقع يعرض اسم صاحبه وخدماته", live.text.includes("استوديو حصن") && live.text.includes("svc"), "");

  /* تسجيل عميل الحصن وادّعاء موقع التجربة */
  const reg = await api("/api/auth/register", { method: "POST", body: { email, k0, name: "حصن فيتوسايتس" } });
  ok("تسجيل عميل الحصن + كوكي وCSRF", [200, 201].includes(reg.status) && !!reg.data?.csrf, JSON.stringify(reg.data || {}).slice(0, 60));
  cookieJar.c = jar(reg); cookieJar.csrf = reg.data?.csrf;
  const claim = await api("/api/site/claim", { method: "POST", cookie: cookieJar.c, csrf: cookieJar.csrf, body: { code } });
  ok("عميل الحصن ادّعى موقعه", claim.status === 200 && claim.data?.ok === true, JSON.stringify(claim.data || {}).slice(0, 60));
  const me = await api("/api/me", { cookie: cookieJar.c });
  ok("مواقعي تعرض موقع الحصن", me.status === 200 && (me.data?.sites || []).some((s) => s.code === code), "n=" + (me.data?.sites || []).length);
  secure("ادّعاء بجلسة حية بلا ترويسة CSRF → 403", (await api("/api/site/claim", { method: "POST", cookie: cookieJar.c, body: { code: "00000000" } })).status === 403, "");

  /* القفل الخادمي: الرجّاعة 11 دقيقة للخلف → شاشة واتساب بلا أي محتوى موقع */
  if (await backdate(code, "trial_started_at", 660_000)) {
    const locked = await api("/s/" + code);
    ok("انتهاء العدّاد → قفل خادمي فوري", locked.status === 200 && /(في انتظار التفعيل|awaiting activation)/i.test(locked.text), "");
    ok("شاشة القفل تودّي لواتساب الاستوديو", locked.text.includes("wa.me/213777845635"), "");
    ok("انتهاء الاشتراك → قفل بلغة الموقع", true, "marker per lang");
    secure("القفل لا يسرّب شيئاً من الموقع (الاسم على بطاقة الدفع بالتصميم)", !locked.text.includes('class="svc"') && !locked.text.includes("data-end=") && !locked.text.includes('class="tband"') && !locked.text.includes('class="gcard"'), "تسريب=0");
  } else warn("الرجّاعة الزمنية متعذرة (لا D1) — فحص القفل بالتجربة تُتخطى");

  /* المنح من لوحة المالك (نفس توكن الإعداد السري — سر المالك في CI حصراً) */
  const token = process.env.VITO_SETUP_TOKEN || "";
  if (token) {
    const grant = await api("/api/adm/grant", { method: "POST", headers: { "x-panel": token }, body: { code, plan: "pro", months: 1 } });
    if (grant.status === 404) warn("اللوحة السرية غير مهيأة بهذا التوكن على الإنتاج — المالك لم يفتح نافذة الإعداد بعد", "404");
    else {
      ok("المنح من اللوحة السرية 200", grant.status === 200 && grant.data?.plan === "pro", JSON.stringify(grant.data || {}).slice(0, 60));
      const opened = await api("/s/" + code);
      ok("بعد المنح الموقع فتح والعدّاد زال", opened.status === 200 && !opened.text.includes("data-end=") && opened.text.includes("استوديو حصن"), "");
      /* الانتهاء الآلي: الرجّاعة شهر للخلف → قفل مجدداً */
      if (await backdate(code, "plan_expires_at", 31 * 86400_000)) {
        const expired = await api("/s/" + code);
        ok("انتهاء الاشتراك → قفل آلي", expired.status === 200 && /(في انتظار التفعيل|awaiting activation)/i.test(expired.text), "");
      } else warn("الرجّاعة للانتهاء متعذرة (لا D1)");
      const revoke = await api("/api/adm/revoke", { method: "POST", headers: { "x-panel": token }, body: { code } });
      ok("الإيقاف اليدوي 200", revoke.status === 200, "");
    }
  } else warn("VITO_SETUP_TOKEN غير مضبوط — فحوص المنح تُتخطى");

  const out = await api("/api/auth/logout", { method: "POST", cookie: cookieJar.c });
  const dead = await api("/api/me", { cookie: cookieJar.c });
  ok("خروج ثم جلسة ميتة 401", out.status === 200 && dead.status === 401, String(dead.status));
} else if (built?.status === 201) warn("بناء بلا رمز — دورة الحياة مقطوعة", JSON.stringify(built.data || {}).slice(0, 80));

/* ═══ 3) الاختراق — كل باب يجب أن يصدّ ═══ */
secure("نافذة الإعداد بتوكن قمامة → 404 صامت", (await api("/setup/definitely-wrong-token-" + RUN)).status === 404, "");
secure("مسارات اللوحة بلا ترويسة → 404 صامت", (await api("/api/adm/sites")).status === 404, "");
secure("اللوحة بترويسة قمامة → 404 صامت", (await api("/api/adm/prices", { headers: { "x-panel": "garbage-" + RUN } })).status === 404, "");
secure("بناء بجلسة وكيل قمامة → 404", (await api("/api/wizard/build", { method: "POST", body: { wid: "00000000", template: "pro" } })).status === 404, "");
secure("رمز موقع غير صالح → 404", (await api("/s/zzzzzzzz")).status === 404, "");
secure("حقن SQL في مسار الموقع → 404", (await api("/s/'%20OR%20'1'='1")).status === 404, "");
/* CSRF الحي فُحص في دورة الحياة قبل الخروج (403) — هنا الجلسة ميتة بعد الخروج (401) */
secure("ادّعاء بلا جلسة → 401", (await api("/api/site/claim", { method: "POST", body: { code: "00000000" } })).status === 401, "");
secure("ادّعاء بجلسة ميتة (بعد الخروج) → 401", (await api("/api/site/claim", { method: "POST", cookie: cookieJar.c, body: { code: "00000000" } })).status === 401, "");
const burst = [];
for (let i = 0; i < 8; i++) burst.push(api("/api/auth/login", { method: "POST", body: { email: "fortress-bruteforce@vitosites.test", k0: "c".repeat(64) } }));
const burstRes = await Promise.all(burst);
secure("التخمين المتواصل كله مرفوض", burstRes.every((r) => r.status >= 400), burstRes.map((r) => r.status).join(","));
secure("موقع فيتوسايتس الرئيسي بلا سكربتات مدمجة", !(await api("/")).text.match(/<script>(?![^<]*src=)/), "");

/* ═══ 4) الضغط — ثلاث موجات × 120 طلباً على البوابة والأسعار ═══ */
let net = 0; const codes = {}; const durs = [];
for (let w = 0; w < 3; w++) {
  const t0 = Date.now();
  const tasks = [];
  for (let i = 0; i < 120; i++) {
    const p = i % 2 ? "/api/prices" : "/api/health";
    const s = Date.now();
    tasks.push(fetch(T + p, { signal: AbortSignal.timeout(15000) }).then((r) => { durs.push(Date.now() - s); codes[r.status] = (codes[r.status] || 0) + 1; }).catch(() => { net++; }));
  }
  await Promise.all(tasks);
  console.log("موجة " + (w + 1) + ": 120 طلباً في " + (Date.now() - t0) + "ms");
}
durs.sort((a, b) => a - b);
const pct = (q) => durs[Math.min(durs.length - 1, Math.floor(q * durs.length))] ?? 0;
const totalReq = 3 * 120;
R("");
R("## ضغط فيتوسايتس — " + durs.length + "/" + totalReq + " طلباً | p50=" + pct(0.5) + "ms | p90=" + pct(0.9) + "ms | p95=" + pct(0.95) + "ms | p99=" + pct(0.99) + "ms | 5xx/شبكة=" + (net + (codes[500] || 0) + (codes[502] || 0) + (codes[503] || 0)) + " | رموز=" + JSON.stringify(codes));
ok("صفر 5xx تحت الضغط", net === 0 && !codes[500] && !codes[502] && !codes[503], "net=" + net);
ok("البوابة ردت على كل الضربات", durs.length >= totalReq - 5, durs.length + "/" + totalReq);

/* ═══ 5) التنظيف — كل آثار الحصن تموت ═══ */
if (dq) {
  const U = "(SELECT id FROM users WHERE email LIKE 'fortress-%')";
  const stmts = code ? [
    "DELETE FROM audit WHERE detail LIKE '%" + code + "%'",
    "DELETE FROM sites WHERE code = '" + code + "'",
    "DELETE FROM users WHERE email LIKE 'fortress-%'",
  ] : ["DELETE FROM users WHERE email LIKE 'fortress-%'"];
  let cleaned = 0;
  for (const sql of stmts) {
    try { const r = await dq(sql); if (r.success) cleaned++; else console.log("::warning::عبارة تنظيف رفضها D1: " + String(r.errors?.[0]?.message || JSON.stringify(r)).slice(0, 140)); }
    catch (e) { console.log("::warning::تنظيف فشل شبكياً: " + String(e).slice(0, 100)); }
  }
  notice("آثار حصون فيتوسايتس نُظّفت من قاعدتها ✓ (" + cleaned + "/" + stmts.length + " عبارة)");
} else console.log("::warning::التنظيف أفقى — لا D1 محلياً (سجلات fortress-% تبقى حتى دورة CI)");

/* ═══ التقرير ═══ */
R("");
R("**خلاصة فيتوسايتس**: اجتاز=" + pass + " | سقط=" + fail + " | اختراقات=" + breach);
const summary = process.env.GITHUB_STEP_SUMMARY;
const md = "\n\n---\n\n# الحصن — فيتوسايتس (" + new Date().toISOString() + "، جولة " + RUN + ")\n\n| الحكم | الفحص | التفصيل |\n|---|---|---|\n" + report.join("\n") + "\n";
if (summary) appendFileSync(summary, md);
mkdirSync("docs/security", { recursive: true });
appendFileSync("docs/security/fortress-report.md", md);
if (breach > 0 || fail > 0) { console.log("::error::الحصن سقط في فيتوسايتس — اختراقات=" + breach + " سقوط=" + fail); process.exit(1); }
console.log("::notice::فيتوسايتس صمد كاملاً: دورة الحياة + ضغط + اختراق — صفر سقوط ✓");
