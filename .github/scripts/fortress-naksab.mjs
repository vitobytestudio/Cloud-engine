#!/usr/bin/env node
/* ═══ الحصن — ناكساب (بعد نكسوس بأمر المالك): دورة مستخدمين كاملة + ضغط + اختراق، حركة حقيقية على الإنتاج ═══
   مستقل + زبون: خدمة → طلب → عرض → قبول → مشروع → رسائل → تسليم → تأكيد متبادل → إكمال → إشعارات → خروج. */
import { execFileSync } from "node:child_process";
import { mkdirSync, appendFileSync } from "node:fs";

const T = "https://naksab.vitobytestudio.workers.dev";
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
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode("naksab:a1:" + email.toLowerCase()), iterations: 200000 }, key, 256);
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

async function mkUser(role) {
  const email = "fortress-nk-" + role + "-" + RUN + "@naksab.test";
  const k0 = await k0Of(email, "Fortress#2026");
  const reg = await api("/api/auth/register", { method: "POST", body: { email, k0, name: role === "client" ? "زبون الحصن" : "مستقل الحصن", username: role.slice(0, 4) + RUN.replace(/-/g, "").slice(-10), role } });
  const log = await api("/api/auth/login", { method: "POST", body: { email, k0 } });
  return { email, k0, cookie: jar(log), csrf: log.data?.csrf, regStatus: reg.status, logStatus: log.status };
}

/* ═══ 1) دورة كاملة: مستقل يعرض، زبون يطلب، عرض يُقبل، مشروع يُنجز ويُؤكد تبادلياً ═══ */
notice("دورة المستخدمين الكاملة تبدأ على " + T);
const F = await mkUser("freelancer");
const C = await mkUser("client");
ok("حسابا الحصن سجلا ودخلا (مستقل + زبون)", [200, 201].includes(F.regStatus) && F.logStatus === 200 && [200, 201].includes(C.regStatus) && C.logStatus === 200, F.regStatus + "/" + F.logStatus + " " + C.regStatus + "/" + C.logStatus);

const prof = await api("/api/profile", { method: "PUT", cookie: F.cookie, csrf: F.csrf, body: { headline: "مصمم هوية بصرية محترف", country: "الجزائر", bio: "عشر سنوات في تصميم الهويات للعلامات الجزائرية والعربية", skills: ["branding", "logo"] } });
ok("ملف المستقل يُحفظ", prof.status === 200, JSON.stringify(prof.data || {}).slice(0, 60));

const svc = await api("/api/services", { method: "POST", cookie: F.cookie, csrf: F.csrf, body: { title: "تصميم هوية بصرية كاملة", description: "شعار ولوحة ألوان ودليل استخدام وتطبيقات على المطبوعات والسوشيال ميديا", category: "design", skills: ["branding", "logo"], price_min: 15000, price_max: 45000, currency: "DZD", delivery_days: 7 } });
ok("خدمة المستقل نُشرت 201", svc.status === 201, JSON.stringify(svc.data || {}).slice(0, 60));

const svcl = await api("/api/services?q=" + encodeURIComponent("هوية"));
ok("الخدمة تظهر في السوق العام", svcl.status === 200 && (svcl.data?.services || svcl.data || []).length >= 1, "n=" + ((svcl.data?.services || []).length));

const req = await api("/api/requests", { method: "POST", cookie: C.cookie, csrf: C.csrf, body: { title: "أريد هوية بصرية لمطعم بيتزا", description: "هوية كاملة: شعار وألوان وقائمة وتغليف — روح جزائرية دافئة", category: "design", budget_min: 15000, budget_max: 40000, currency: "DZD" } });
ok("طلب الزبون نُشر 201", req.status === 201, JSON.stringify(req.data || {}).slice(0, 60));
const rid = req.data?.id;

const open = await api("/api/requests/open", { cookie: F.cookie });
ok("الطلب ظاهر في المفتوح للمستقلين", open.status === 200 && (open.data?.requests || open.data || []).some((r) => r.id === rid));

const prop = await api("/api/proposals", { method: "POST", cookie: F.cookie, csrf: F.csrf, body: { request_id: rid, amount: 28000, days: 7, cover: "سأنجز الهوية في سبعة أيام بثلاث مقترحات شعار ومراجعتين مجانيتين وتسليم مفتوح المصادر" } });
ok("عرض المستقل وصل 201", prop.status === 201, JSON.stringify(prop.data || {}).slice(0, 60));

const props = await api("/api/requests/" + rid + "/proposals", { cookie: C.cookie });
ok("الزبون يرى العرض في طلبه", props.status === 200 && (props.data?.proposals || []).length >= 1);
const acc = await api("/api/proposals/" + prop.data?.id + "/accept", { method: "POST", cookie: C.cookie, csrf: C.csrf });
ok("قبول العرض يفتح المشروع", acc.status === 200 && !!acc.data?.project_id, JSON.stringify(acc.data || {}).slice(0, 60));
const PID = acc.data?.project_id;

const proj = await api("/api/projects/" + PID, { cookie: C.cookie });
ok("المشروع يعيد الطرفين وحالته", proj.status === 200 && !!proj.data?.project, JSON.stringify(proj.data?.project || {}).slice(0, 80));

const msg1 = await api("/api/projects/" + PID + "/messages", { method: "POST", cookie: C.cookie, csrf: C.csrf, body: { body: "مرحباً، أرسلت لك تفاصيل المطعم والصور المرجعية" } });
const msg2 = await api("/api/projects/" + PID + "/messages", { method: "POST", cookie: F.cookie, csrf: F.csrf, body: { body: "وصلتني، أبدأ اليوم بمقترحات الشعار الثلاثة" } });
ok("غرفة المشروع تستقبل رسائل الطرفين", msg1.status === 201 && msg2.status === 201);

const del = await api("/api/projects/" + PID + "/deliverables", { method: "POST", cookie: F.cookie, csrf: F.csrf, body: { url: "https://drive.example.com/fortress-brand.zip", note: "النسخة الأولى للمراجعة" } });
ok("تسليم المستقل مسجل 201", del.status === 201);

const cfF = await api("/api/projects/" + PID + "/confirm", { method: "POST", cookie: F.cookie, csrf: F.csrf });
const cfC = await api("/api/projects/" + PID + "/confirm", { method: "POST", cookie: C.cookie, csrf: C.csrf });
ok("التأكيد المتبادل يكمل المشروع (تأكيدا الطرفين مسجلان)", cfF.status === 200 && cfC.status === 200 && cfC.data?.client_confirmed === 1 && cfC.data?.freelancer_confirmed === 1, JSON.stringify(cfC.data || {}).slice(0, 60));

const nf = await api("/api/notifications", { cookie: C.cookie });
ok("إشعارات الزبون امتلأت من الدورة", nf.status === 200 && (nf.data?.notifications || []).length >= 2, "n=" + (nf.data?.notifications || []).length);

/* بقايا الاستوديو ميتة على الإنتاج */
const stRelay = await api("/api/studio/relay/origin", { method: "POST", headers: { "x-relay-token": "fortress-dead-token" }, body: { origin: "https://fortress.example.com" } });
secure("نقطة ترحيل الاستوديو المحذوفة → 404", stRelay.status === 404, String(stRelay.status));

/* ═══ 3) الاختراق ═══ */
notice("اختراق الحصن: 8 ضربات موجهة");
const noCsrf = await api("/api/services", { method: "POST", cookie: F.cookie, body: { title: "بلا درع", description: "هجوم كتابة بلا ترويسة CSRF يجب أن يُصد" } });
secure("نشر خدمة بلا CSRF → 403", noCsrf.status === 403, String(noCsrf.status));
const forged = await api("/api/me", { cookie: F.cookie.split("=")[0] + "=" + "f".repeat(64) });
secure("كوكي مزوّر → مستخدم مجهول (user:null)", forged.status === 200 && forged.data?.user === null, JSON.stringify(forged.data || {}).slice(0, 60));
const adm = await api("/api/admin/stats");
secure("إحصاءات الإدارة بلا جلسة → محجوبة", adm.status === 401 || adm.status === 404 || adm.status === 403, String(adm.status));
const sqlLog = await api("/api/auth/login", { method: "POST", body: { email: "' OR 1=1 --", k0: "a".repeat(64) } });
secure("حقن SQL في الدخول → 401", sqlLog.status === 401, String(sqlLog.status));
const xss = await fetch(T + "/api/services?q=" + encodeURIComponent('<img src=x onerror=alert(1)>')).catch(() => null);
const xtxt = xss ? await xss.text().catch(() => "") : "";
secure("انعكاس XSS في البحث مُعطَّل", !!xss && xss.status === 200 && !xtxt.includes("<img"), String(xss && xss.status));
const big = await api("/api/requests", { method: "POST", cookie: C.cookie, csrf: C.csrf, body: { title: "حصن", description: "د".repeat(500000) }, timeout: 30000 });
secure("وصف ضخم 500KB → الخادم يبتلعه بأمان (القص الخادمي، لا 5xx)", big.status > 0 && big.status < 500, String(big.status));
const trav = await fetch(T + "/api/../schema.sql", { redirect: "manual" }).catch(() => null);
secure("تجاوز مسار schema.sql → محجوب", !!trav && trav.status !== 200, String(trav && trav.status));
const otherRoom = await api("/api/projects/rq-fortress-guess/messages", { method: "POST", cookie: C.cookie, csrf: C.csrf, body: { body: "اختراق غرفة غريبة" } });
secure("رسالة في مشروع غريب (IDOR) → محجوبة", otherRoom.status === 404 || otherRoom.status === 403, String(otherRoom.status));


const loF = await api("/api/auth/logout", { method: "POST", cookie: F.cookie, csrf: F.csrf });
const loC = await api("/api/auth/logout", { method: "POST", cookie: C.cookie, csrf: C.csrf });
const meF = await api("/api/me", { cookie: F.cookie });
ok("خروج الطرفين وجلستان ميتان (user:null)", loF.status === 200 && loC.status === 200 && meF.data?.user === null, JSON.stringify(meF.data || {}).slice(0, 40));

/* ═══ 2) الضغط ═══ */
notice("ضغط الحصن: 3 موجات × 120 طلباً، تزامن 12");
const eps = ["/", "/api/health", "/api/categories", "/api/services", "/api/discover", "/api/requests/open"];
const lat = []; const codes = {}; let net = 0;
const one = async () => {
  const e = eps[Math.floor(Math.random() * eps.length)];
  const t0 = Date.now();
  try { const r = await fetch(T + e, { signal: AbortSignal.timeout(15000) }); const dt = Date.now() - t0; lat.push(dt); codes[r.status] = (codes[r.status] || 0) + 1; if (r.status >= 500) net++; }
  catch { net++; codes.net = (codes.net || 0) + 1; }
};
await Promise.all(Array.from({ length: 12 }, () => one()));
for (let wave = 0; wave < 3; wave++) {
  const t0 = Date.now();
  for (let i = 0; i < 10; i++) await Promise.all(Array.from({ length: 12 }, () => one()));
  R("موجة " + (wave + 1) + ": " + 120 + " طلباً في " + (Date.now() - t0) + "ms");
}
lat.sort((a, b) => a - b);
const q = (p) => lat[Math.min(lat.length - 1, Math.floor((p / 100) * lat.length))] ?? 0;
R("");
R("## ضغط ناكساب — " + lat.length + " طلباً | p50=" + q(50) + "ms | p90=" + q(90) + "ms | p95=" + q(95) + "ms | p99=" + q(99) + "ms | 5xx/شبكة=" + net + " | رموز=" + JSON.stringify(codes));
ok("صفر 5xx تحت الضغط", net === 0, "net=" + net);
ok("p95 تحت ثانيتين", q(95) < 2000, "p95=" + q(95) + "ms");

/* ═══ 4) التنظيف ═══ */
try {
  const ACC = process.env.CLOUDFLARE_ACCOUNT_ID;
  const AH = { authorization: "Bearer " + process.env.CLOUDFLARE_API_TOKEN, "content-type": "application/json" };
  const dbl = await fetch("https://api.cloudflare.com/client/v4/accounts/" + ACC + "/d1/database?per_page=100", { headers: AH }).then((r) => r.json());
  const UUID = (dbl.result || []).find((d) => d.name === "naksab-db")?.uuid;
  if (!UUID) throw new Error("naksab-db غير موجودة في الحساب");
  const q = (sql) => fetch("https://api.cloudflare.com/client/v4/accounts/" + ACC + "/d1/database/" + UUID + "/query", { method: "POST", headers: AH, body: JSON.stringify({ sql }) }).then((r) => r.json());
  const U = "(SELECT id FROM users WHERE email LIKE 'fortress-nk-%')";
  const P = "(SELECT id FROM projects WHERE client_id IN " + U + " OR freelancer_id IN " + U + ")";
  const RQ = "(SELECT id FROM requests WHERE client_id IN " + U + ")";
  const stmts = [
    "DELETE FROM messages WHERE project_id IN " + P,
    "DELETE FROM deliverables WHERE project_id IN " + P,
    "DELETE FROM milestones WHERE project_id IN " + P,
    "DELETE FROM reviews WHERE project_id IN " + P,
    "DELETE FROM projects WHERE client_id IN " + U + " OR freelancer_id IN " + U,
    "DELETE FROM proposals WHERE freelancer_id IN " + U + " OR request_id IN " + RQ,
    "DELETE FROM requests WHERE client_id IN " + U,
    "DELETE FROM services WHERE user_id IN " + U,
    "DELETE FROM portfolio WHERE user_id IN " + U,
    "DELETE FROM notifications WHERE user_id IN " + U,
    "DELETE FROM sessions WHERE user_id IN " + U,
    "DELETE FROM users WHERE email LIKE 'fortress-nk-%'",
  ];
  let cleaned = 0;
  for (const sql of stmts) {
    try {
      const r = await q(sql);
      if (r.success) cleaned++;
      else console.log("::warning::عبارة تنظيف رفضها D1: " + String(r.errors?.[0]?.message || JSON.stringify(r)).slice(0, 140));
    } catch (e) { console.log("::warning::عبارة تنظيف فشلت شبكياً: " + String(e).slice(0, 100)); }
  }
  notice("آثار الحصون نُظّفت من قاعدة ناكساب ✓ (" + cleaned + "/" + stmts.length + " عبارة)");
} catch (e) { console.log("::warning::التنظيف أفقى جزئياً — سجلات fortress-nk-% تبقى: " + String(e).slice(0, 140)); }

/* ═══ التقرير ═══ */
R("");
R("**خلاصة ناكساب**: اجتاز=" + pass + " | سقط=" + fail + " | اختراقات=" + breach);
const summary = process.env.GITHUB_STEP_SUMMARY;
const md = "\n\n---\n\n# الحصن — ناكساب (" + new Date().toISOString() + "، جولة " + RUN + ")\n\n| الحكم | الفحص | التفصيل |\n|---|---|---|\n" + report.join("\n") + "\n";
if (summary) appendFileSync(summary, md);
mkdirSync("docs/security", { recursive: true });
appendFileSync("docs/security/fortress-report.md", md);
if (breach > 0 || fail > 0) { console.log("::error::الحصن سقط في ناكساب — اختراقات=" + breach + " سقوط=" + fail); process.exit(1); }
console.log("::notice::ناكساب صمدت كاملاً: دورة كاملة + ضغط + اختراق — صفر سقوط ✓");
