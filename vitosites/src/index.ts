/* ═══════════════════════════════════════════════════════════════════
   VITOSITES — منصة بيع المواقع البريميم (قرار المالك)
   الرحلة: الوكيل يسأل ← يبني الموقع ← تجربة حية 10 دقائق علنية بالرابط
   ← عند الصفر قفل خادمي تام ← شاشة واتساب ← المالك يمنح الباقة من لوحته السرية
   ═══════════════════════════════════════════════════════════════════ */
import type { Env } from "./env";
import { AGENT_SYS, brainSite, fleetChat } from "./brain";
import { audit, bad, clip, createSession, ctEqual, destroySession, getSetting, getSession, hex, isCode, isEmail, isHttpsUrl, isK0, isStr, json, now, parseCookies, rl, sessionCookie, clearCookie, sha256hex, type Session } from "./lib";
import { isPlanActive, isTrialActive, renderLock, renderSite, type SiteData } from "./templates";

const DAY_S = 86400;
const PLANS = ["essential", "pro", "super"] as const;
const MONTHS = [1, 3, 6, 12] as const;

/* ─── الحماية: ترويسات أمنية على كل رد ─── */
const SEC: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "content-security-policy": "default-src 'self'; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; script-src 'self'; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
};
function secure(res: Response): Response {
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries(SEC)) h.set(k, v);
  return new Response(res.body, { status: res.status, headers: h });
}

/* ─── الجدولة ─── */
type Route = { m: string; pat: string[]; h: (r: Request, e: Env, s: Session | null, p: Record<string, string>) => Promise<Response>; auth?: boolean; csrf?: boolean; panel?: boolean };
const R: Route[] = [];
function route(m: string, pat: string, h: Route["h"], opts: { auth?: boolean; csrf?: boolean; panel?: boolean } = {}): void {
  R.push({ m, pat: pat.split("/").filter(Boolean), h, ...opts });
}
function matchPath(pat: string[], path: string): Record<string, string> | null {
  const seg = path.split("/").filter(Boolean);
  if (seg.length !== pat.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < pat.length; i++) {
    if (pat[i].startsWith(":")) params[pat[i].slice(1)] = decodeURIComponent(seg[i]);
    else if (pat[i] !== seg[i]) return null;
  }
  return params;
}

const body = async (req: Request): Promise<Record<string, unknown>> => { try { return (await req.json()) as Record<string, unknown>; } catch { return {}; } };
const str = (b: Record<string, unknown>, k: string) => (typeof b[k] === "string" ? (b[k] as string) : "");

/* ─── لوحة المالك السرية: عنوان مشتق + ترويسة الرابط (نمط نكسوس) ─── */
async function panelHash(env: Env): Promise<string | null> {
  const r = await env.DB.prepare("SELECT v FROM admin_meta WHERE k = 'panel_hash'").first<{ v: string }>();
  return r?.v ?? null;
}
async function requirePanel(env: Env, req: Request): Promise<boolean> {
  const ph = await panelHash(env);
  const xp = (req.headers.get("x-panel") ?? "").trim();
  return !!ph && !!xp && (await sha256hex(xp)) === ph;
}
const PANEL_HTML = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>لوحة VITOSITES — المالك</title>
<style>
body{margin:0;background:#07080d;color:#f4f6fb;font-family:system-ui,'IBM Plex Sans Arabic',sans-serif;padding:22px}
h1{font-size:20px;letter-spacing:.06em}h2{font-size:15px;border-inline-start:3px solid #7a5cff;padding-inline-start:10px;margin:26px 0 10px}
table{width:100%;border-collapse:collapse;font-size:13px;background:#0e1017;border-radius:10px;overflow:hidden}
th,td{padding:9px 10px;border-bottom:1px solid #1c1930;text-align:right}
th{color:#939ab1;font-weight:600}
.badge{padding:2px 8px;border-radius:8px;font-size:11px;background:#1c1930}
.b-e{color:#22d3ee}.b-p{color:#7a5cff}.b-s{color:#ffd700}
input,select{background:#12141d;border:1px solid #1c1930;color:#f4f6fb;border-radius:9px;padding:9px 11px;font-size:13.5px;font-family:inherit}
button{background:linear-gradient(135deg,#7a5cff,#2ad4f6);border:0;color:#fff;font-weight:700;border-radius:9px;padding:10px 20px;cursor:pointer;font-family:inherit}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.msg{font-size:12.5px;color:#22d3ee;min-height:16px;margin-top:8px}
.warn{color:#fbbf24}
</style></head><body>
<h1>👑 لوحة VITOSITES — حصراً للمالك</h1>
<div class="row" style="margin:6px 0 4px"><span class="msg" id="msg"></span></div>
<h2>المواقع والعملاء</h2><div id="tbl">جارٍ الجلب…</div>
<h2>منح باقة أو تجديد</h2>
<div class="row">
  <input id="g-code" placeholder="رمز الموقع (8 أحرف)" dir="ltr" size="12"/>
  <select id="g-plan"><option value="essential">Essential</option><option value="pro">PRO</option><option value="super">THE SUPER</option></select>
  <select id="g-months"><option value="1">شهر</option><option value="3">3 أشهر</option><option value="6">6 أشهر</option><option value="12">سنة</option></select>
  <button onclick="grant()">تفعيل</button>
  <button style="background:#331b1b" onclick="revoke()">إيقاف</button>
</div><div class="msg" id="gmsg"></div>
<h2>الأسعار (دج/شهر) — بيدك حصراً</h2>
<div class="row">
  <label>Essential <input id="p-e" dir="ltr" size="7"/></label>
  <label>PRO <input id="p-p" dir="ltr" size="7"/></label>
  <label>THE SUPER <input id="p-s" dir="ltr" size="7"/></label>
  <button onclick="savePrices()">حفظ</button>
</div><div class="msg" id="pmsg"></div>
<h2>سجل الأعمال</h2><div id="aud">…</div>
<script>
const H = () => ({ "x-panel": sessionStorage.getItem("vitosites_panel") || "", "content-type": "application/json" });
const M = (id, t, warn) => { const el = document.getElementById(id); el.textContent = t; el.className = "msg" + (warn ? " warn" : ""); };
async function load() {
  const [s, p, a] = await Promise.all([
    fetch("/api/adm/sites", { headers: H() }).then(r => r.json()).catch(() => null),
    fetch("/api/adm/prices", { headers: H() }).then(r => r.json()).catch(() => null),
    fetch("/api/adm/audit", { headers: H() }).then(r => r.json()).catch(() => null),
  ]);
  if (!s || !s.ok) { M("msg", "ترويسة اللوحة مرفوضة — أعد الدخول من رابط الإعداد", true); return; }
  document.getElementById("tbl").innerHTML = "<table><tr><th>الرمز</th><th>الموقع</th><th>القالب</th><th>المالك</th><th>الباقة</th><th>تنتهي</th><th>تجربة</th><th></th></tr>" +
    (s.sites || []).map(x => "<tr><td dir='ltr'>" + x.code + "</td><td>" + (x.title || "—") + "</td><td>" + x.template + "</td><td>" + (x.owner || "زائر") + "</td><td><span class='badge b-" + (x.plan_id || "x") + "'>" + (x.plan_id || "بلا") + "</span></td><td>" + (x.plan_expires_at ? new Date(x.plan_expires_at).toLocaleDateString("ar-DZ") : "—") + "</td><td>" + (x.trial_started_at ? "استُعملت" : "لم تبدأ") + "</td><td><a target='_blank' href='/s/" + x.code + "'>فتح</a></td></tr>").join("") + "</table>";
  document.getElementById("p-e").value = p?.prices?.essential ?? ""; document.getElementById("p-p").value = p?.prices?.pro ?? ""; document.getElementById("p-s").value = p?.prices?.super ?? "";
  document.getElementById("aud").innerHTML = "<table><tr><th>الحركة</th><th>التفصيل</th><th>التاريخ</th></tr>" + (a?.audit || []).map(x => "<tr><td>" + x.action + "</td><td>" + (x.detail || "") + "</td><td>" + new Date(x.created_at).toLocaleString("ar-DZ") + "</td></tr>").join("") + "</table>";
}
async function grant() {
  const r = await (await fetch("/api/adm/grant", { method: "POST", headers: H(), body: JSON.stringify({ code: document.getElementById("g-code").value.trim(), plan: document.getElementById("g-plan").value, months: +document.getElementById("g-months").value }) })).json();
  M("gmsg", r.ok ? "✓ فُعّلت الباقة" : "✗ " + (r.error || "خطأ"), !r.ok); load();
}
async function revoke() {
  const r = await (await fetch("/api/adm/revoke", { method: "POST", headers: H(), body: JSON.stringify({ code: document.getElementById("g-code").value.trim() }) })).json();
  M("gmsg", r.ok ? "✓ أُوقفت" : "✗ " + (r.error || "خطأ"), !r.ok); load();
}
async function savePrices() {
  const r = await (await fetch("/api/adm/prices", { method: "PUT", headers: H(), body: JSON.stringify({ essential: +document.getElementById("p-e").value || 0, pro: +document.getElementById("p-p").value || 0, super: +document.getElementById("p-s").value || 0 }) })).json();
  M("pmsg", r.ok ? "✓ حُفظت — صفحة الأسعار تعرضها فوراً" : "✗ " + (r.error || "خطأ"), !r.ok);
}
load();
</script></body></html>`;

/* ─── أسئلة الوكيل الستة باللغتين — الإنجليزية افتراضية (قرار المالك) ─── */
const QUESTIONS: Record<"en" | "ar", string[]> = {
  en: [
    "Hey, I'm VITO's agent 👋 What's your business? (photography, design, coding, trade…)",
    "Love it! What name should shine on top of your site?",
    "What services do you offer? Write them comma-separated and I'll arrange them.",
    "Why should clients choose you over anyone else? Two lines are enough.",
    "What's the WhatsApp number your clients reach you on? (international format)",
    "Last one: your Instagram profile link if you have one — or type \"none\".",
  ],
  ar: [
    "أهلاً أنا الوكيل 👋 من فيتو بيت — شو نشاطك؟ (تصوير، تصميم، برمجة، تجارة…)",
    "حلو! شو الاسم اللي تريد يظهر فوق موقعك؟",
    "شو الخدمات اللي تقدمها؟ اكتبها مفصولة بفواصل وأنا أرتبها.",
    "ليش الزبون يختارك أنت بالذات؟ سطرين يكفوني.",
    "شو رقم الواتساب اللي يتواصل معك الزبون؟ (بالصيغة الدولية)",
    "آخر سؤال: رابط حسابك بالإنستغرام إن وجد — أو اكتب «لا».",
  ],
};
const langOf = (l: unknown): "en" | "ar" => (l === "ar" ? "ar" : "en");

/* مركّب المرحلة 1: يبني الموقع من أجوبة الزائر مباشرة (العقل الحقيقي بموجّه AI_KEYS في المرحلة 3) */
function composeSite(a: string[], template: string, lang: "en" | "ar"): { title: string; data: SiteData } {
  const clean = a.map((x) => x.trim()).filter(Boolean);
  const title = clip(clean[1] || (lang === "ar" ? "موقعي" : "My site"), 60);
  const services = (clean[2] || "").split(/[،,\n]/).map((s) => clip(s.trim(), 48)).filter((s) => s.length >= 2).slice(0, 6);
  const ig = clean[5] && /^https:\/\//.test(clean[5].trim()) ? clean[5].trim() : "";
  const data: SiteData = {
    lang,
    tagline: clip((clean[0] || "") + " — " + (clean[2] || "").split(/[،,\n]/)[0], 160),
    about: clip(clean[3] || "", 600),
    services: services.length ? services : lang === "ar" ? ["خدماتنا المميزة"] : ["Our signature services"],
    phone: (clean[4] || "").replace(/[^0-9+]/g, "").slice(0, 15),
    instagram: ig,
    gallery: [],
    reels: [],
  };
  return { title, data };
}

/* ═══ الصحة ═══ */
route("GET", "/api/health", async (_r, e) => json({ ok: true, v: "1.0.0", app: "vitosites", env: e.ENVIRONMENT }));

/* ═══ الأسعار علنية (بيد المالك من اللوحة) ═══ */
route("GET", "/api/prices", async (_r, e) => {
  const [ess, pro, sup] = await Promise.all([getSetting(e, "price_essential_dzd", "4900"), getSetting(e, "price_pro_dzd", "8900"), getSetting(e, "price_super_dzd", "16900")]);
  return json({ ok: true, prices: { essential: +ess, pro: +pro, super: +sup } });
});

/* ═══ المصادقة — حد التسجيل يُحسم بعد صحة الحقول لا قبلها (جرح نكسوس المُصلَّح) ═══ */
route("POST", "/api/auth/register", async (req, e) => {
  const ip = req.headers.get("cf-connecting-ip") ?? "x";
  const b = await body(req);
  const email = clip(str(b, "email").toLowerCase().trim(), 190);
  const k0 = str(b, "k0");
  const name = clip(str(b, "name").trim(), 60);
  if (!isEmail(email)) return bad("invalid_email");
  if (!isK0(k0)) return bad("invalid_k0");
  if (!isStr(name, 2, 60)) return bad("invalid_name");
  if (!(await rl(e, `reg:${ip}`, 10, DAY_S))) return bad("too_many", 429);
  const dupe = await e.DB.prepare("SELECT id FROM users WHERE email = ?1").bind(email).first();
  if (dupe) return bad("exists", 409);
  const uid = "u" + hex(8);
  try {
    await e.DB.prepare("INSERT INTO users (id, email, name, k0, created_at) VALUES (?1,?2,?3,?4,?5)").bind(uid, email, name, k0, now()).run();
  } catch (err: any) {
    if (String(err?.message ?? err).includes("UNIQUE")) return bad("exists", 409);
    throw err;
  }
  const s = await createSession(e, uid);
  return json({ ok: true, user: { id: uid, email, name }, csrf: s.csrf }, 200, { "set-cookie": sessionCookie(s.token, new URL(req.url).protocol === "https:") });
});
route("POST", "/api/auth/login", async (req, e) => {
  const ip = req.headers.get("cf-connecting-ip") ?? "x";
  const b = await body(req);
  const email = clip(str(b, "email").toLowerCase().trim(), 190);
  const k0 = str(b, "k0");
  if (!isEmail(email) || !isK0(k0)) return bad("invalid", 401);
  if (!(await rl(e, `log:${ip}`, 30, 600)) || !(await rl(e, `logE:${email}`, 8, 900))) return bad("too_many", 429);
  const u = await e.DB.prepare("SELECT * FROM users WHERE email = ?1").bind(email).first<{ id: string; email: string; name: string; k0: string }>();
  if (!u || !ctEqual(u.k0, k0)) return bad("invalid", 401);
  const s = await createSession(e, u.id);
  return json({ ok: true, user: { id: u.id, email: u.email, name: u.name }, csrf: s.csrf }, 200, { "set-cookie": sessionCookie(s.token, new URL(req.url).protocol === "https:") });
});
route("POST", "/api/auth/logout", async (req, e) => { await destroySession(e, req); return json({ ok: true }, 200, { "set-cookie": clearCookie }); });
route("GET", "/api/me", async (_r, e, s) => {
  if (!s) return json({ user: null });
  const u = await e.DB.prepare("SELECT id, email, name FROM users WHERE id = ?1").bind(s.userId).first<{ id: string; email: string; name: string }>();
  const sites = await e.DB.prepare("SELECT code, title, template, plan_id, plan_expires_at, trial_started_at, created_at FROM sites WHERE owner_user_id = ?1 ORDER BY created_at DESC").bind(s.userId).all();
  return json({ user: u, csrf: s.csrf, sites: sites.results ?? [] });
}, { auth: true });

/* ═══ الوكيل — محادثة قصيرة ثم بناء (مفتوح للزائر — حد معدل حصين يحفظ المفاتيح) ═══ */
route("POST", "/api/wizard/start", async (req, e) => {
  const ip = req.headers.get("cf-connecting-ip") ?? "x";
  if (!(await rl(e, `wiz:${ip}`, 40, DAY_S))) return bad("too_many", 429);
  const b = await body(req);
  const lang = langOf(b.lang);
  const wid = hex(8);
  await e.CACHE_KV.put("wizard:" + wid, JSON.stringify({ answers: [], lang, ts: now() }), { expirationTtl: 7200 });
  return json({ ok: true, wid, lang, question: QUESTIONS[lang][0], total: QUESTIONS[lang].length });
});
route("POST", "/api/wizard/answer", async (req, e) => {
  const b = await body(req);
  const wid = str(b, "wid");
  const text = clip(str(b, "text").trim(), 600);
  const raw = await e.CACHE_KV.get("wizard:" + wid);
  if (!raw || !isCode(wid) === false) { /* wid شكله hex8 */ }
  if (!raw) return bad("not_found", 404);
  const w = JSON.parse(raw) as { answers: string[]; lang: "en" | "ar" };
  const lang = langOf(w.lang);
  if (!text) return bad("invalid");
  w.answers.push(text);
  await e.CACHE_KV.put("wizard:" + wid, JSON.stringify({ ...w, ts: now() }), { expirationTtl: 7200 });
  const i = w.answers.length;
  return json({ ok: true, done: i >= QUESTIONS[lang].length, question: i < QUESTIONS[lang].length ? QUESTIONS[lang][i] : null, progress: i + "/" + QUESTIONS[lang].length });
});
route("POST", "/api/wizard/build", async (req, e) => {
  const ip = req.headers.get("cf-connecting-ip") ?? "x";
  if (!(await rl(e, `build:${ip}`, 6, DAY_S))) return bad("too_many", 429);
  const b = await body(req);
  const wid = str(b, "wid");
  const template = PLANS.includes(str(b, "template") as any) ? str(b, "template") : "essential";
  const raw = await e.CACHE_KV.get("wizard:" + wid);
  if (!raw) return bad("not_found", 404);
  const w = JSON.parse(raw) as { answers: string[]; lang: "en" | "ar" };
  const lang = langOf(w.lang);
  if (w.answers.length < QUESTIONS[lang].length) return bad("incomplete", 400);
  /* الصور المرفوعة من الهاتف — ضمن جسم البناء (ضغط الجهاز قبلها) */
  const images = Array.isArray(b.images) ? (b.images as unknown[]).slice(0, 6).filter((x) => typeof x === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(x as string)) : [];
  const gallery: string[] = [];
  for (const dataUrl of images) {
    const m = /^data:(image\/(jpeg|png|webp));base64,([\s\S]+)$/.exec(dataUrl as string);
    if (!m || (m[3] as string).length > 900_000) continue;
    const ext = m[2] === "jpeg" ? "jpg" : m[2] === "png" ? "png" : "webp";
    const key = hex(8);
    await e.CACHE_KV.put(`img:${key}.${ext}`, Uint8Array.from(atob(m[3] as string), (c) => c.charCodeAt(0)), { expirationTtl: 86400 * 400 });
    gallery.push(`/m/${key}.${ext}`);
  }
  /* المحادثة الحرة مع الوكيل تلتحم بأجوبة الأسئلة — العقل يكتب من كلام العميل الحقيقي بلغته */
  const chatLines = Array.isArray(b.chat) ? (b.chat as unknown[]).slice(-16).filter((x) => typeof x === "string" && x.trim()).map((x) => String(x).slice(0, 300)) : [];
  const { title, data } = composeSite(w.answers, template, lang);
  /* عقل الوكيل الحقيقي — نصوص الموقع بالأسطول، وأي فشل يركب المبسط فوراً فلا بناء يتعطل */
  const brain = await brainSite(e, [...chatLines, ...w.answers]);
  if (brain.copy) {
    data.tagline = clip(brain.copy.tagline, 160);
    data.about = clip(brain.copy.about, 600);
    data.services = brain.copy.services.map((s) => clip(s, 48));
  }
  data.gallery = gallery;
  if (data.instagram && /^https:\/\/(www\.)?(instagram\.com|instagr\.am)\//.test(data.instagram)) data.reels = [data.instagram];
  const tmin = Math.min(Math.max(Number(e.TRIAL_MINUTES || "10") || 10, 1), 60);
  const baseCode = hex(4);
  let finalCode = "", inserted = false;
  for (let i = 0; i < 3 && !inserted; i++) {
    const c = i === 0 ? baseCode : hex(4);
    try {
      await e.DB.prepare("INSERT INTO sites (id, code, title, template, data, trial_started_at, published, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,1,?7,?7)")
        .bind("s" + hex(8), c, title, template, JSON.stringify(data), now(), now()).run();
      inserted = true; finalCode = c;
    } catch (err: any) {
      if (!String(err?.message ?? err).includes("UNIQUE")) throw err;
    }
  }
  if (!inserted) return bad("server", 500);
  await audit(e, "build", `موقع ${finalCode} بُني بالوكيل (${template}) — العقل: ${brain.brain}`);
  return json({ ok: true, code: finalCode, url: new URL(req.url).origin + "/s/" + finalCode, trial_minutes: tmin, trial_end: now() + tmin * 60_000, brain: brain.brain }, 201);
});

/* ═══ دردشة الوكيل الحرة — الزائر يدردش بذكاء كالمنصات العالمية، وعند «أنشئ لي» يوجَّه للقوالب ═══ */
route("POST", "/api/agent/chat", async (req, e) => {
  const ip = req.headers.get("cf-connecting-ip") ?? "x";
  if (!(await rl(e, `chat:${ip}`, 150, DAY_S)) || !(await rl(e, `chatm:${ip}`, 25, 3600))) return bad("too_many", 429);
  const b = await body(req);
  const text = clip(str(b, "text").trim(), 600);
  if (!text) return bad("invalid");
  const lang = langOf(b.lang);
  let sid = str(b, "sid");
  if (sid && !/^[0-9a-f]{8}$/.test(sid)) sid = "";
  let msgs: { role: "user" | "assistant"; content: string }[] = [];
  if (sid) {
    const raw = await e.CACHE_KV.get("chat:" + sid);
    if (raw) { try { msgs = (JSON.parse(raw) as { msgs: typeof msgs }).msgs || []; } catch {} }
    else sid = "";
  }
  if (!sid) sid = hex(8);
  msgs.push({ role: "user", content: text });
  const replyRaw = await fleetChat(e, AGENT_SYS, msgs.slice(-12));
  const reply = replyRaw ? clip(replyRaw.trim(), 700) : lang === "ar"
    ? "أنا هنا معك! اضغط «أنشئ موقعي» واختر قالبك، وأجهزه لك في دقائق 🚀"
    : "I'm right here with you! Tap \"Create my website\", pick a template, and I'll build it in minutes 🚀";
  msgs.push({ role: "assistant", content: reply });
  await e.CACHE_KV.put("chat:" + sid, JSON.stringify({ msgs: msgs.slice(-30), lang }), { expirationTtl: 7200 });
  return json({ ok: true, sid, reply, brain: replyRaw ? "ai" : "fallback" });
});

/* ═══ المواقع — ادّعاء وحفظ وتحرير ═══ */
route("POST", "/api/site/claim", async (req, e, s) => {
  const b = await body(req);
  const code = str(b, "code").toLowerCase().trim();
  if (!isCode(code)) return bad("invalid_code");
  const site = await e.DB.prepare("SELECT id, owner_user_id FROM sites WHERE code = ?1").bind(code).first<{ id: string; owner_user_id: string | null }>();
  if (!site) return bad("not_found", 404);
  if (site.owner_user_id) return bad("already_owned", 409);
  await e.DB.prepare("UPDATE sites SET owner_user_id = ?1, updated_at = ?2 WHERE id = ?3").bind(s!.userId, now(), site.id).run();
  return json({ ok: true });
}, { auth: true, csrf: true });
route("GET", "/api/site/mine", async (_r, e, s) => {
  const sites = await e.DB.prepare("SELECT code, title, template, plan_id, plan_expires_at, trial_started_at, created_at, updated_at FROM sites WHERE owner_user_id = ?1 ORDER BY created_at DESC").bind(s!.userId).all();
  return json({ ok: true, sites: sites.results ?? [] });
}, { auth: true });
route("GET", "/api/site/:code", async (_r, e, s, p) => {
  const site = await e.DB.prepare("SELECT code, title, template, data, owner_user_id, plan_id, plan_expires_at, trial_started_at FROM sites WHERE code = ?1").bind(p.code).first<any>();
  if (!site || site.owner_user_id !== s!.userId) return bad("not_found", 404);
  return json({ ok: true, site: { code: site.code, title: site.title, template: site.template, data: JSON.parse(site.data || "{}"), plan_id: site.plan_id, plan_expires_at: site.plan_expires_at, trial_started_at: site.trial_started_at } });
}, { auth: true });
route("POST", "/api/site/save", async (req, e, s) => {
  const b = await body(req);
  const code = str(b, "code").toLowerCase();
  if (!isCode(code)) return bad("invalid_code");
  const site = await e.DB.prepare("SELECT id FROM sites WHERE code = ?1 AND owner_user_id = ?2").bind(code, s!.userId).first<{ id: string }>();
  if (!site) return bad("not_found", 404);
  const title = clip(str(b, "title").trim(), 60) || "موقعي";
  const d = (b.data && typeof b.data === "object" ? b.data : {}) as SiteData;
  const clean: SiteData = {
    tagline: clip(String(d.tagline ?? "").trim(), 160),
    about: clip(String(d.about ?? "").trim(), 600),
    services: Array.isArray(d.services) ? (d.services as unknown[]).slice(0, 8).map((x) => clip(String(x).trim(), 48)).filter((x) => x.length >= 2) : [],
    phone: clip(String(d.phone ?? "").replace(/[^0-9+]/g, ""), 15),
    instagram: isHttpsUrl(String(d.instagram ?? "")) ? String(d.instagram) : "",
    gallery: Array.isArray(d.gallery) ? (d.gallery as unknown[]).slice(0, 12).map((x) => String(x)).filter((x) => /^\/m\/[0-9a-f]{16}\.(jpg|png|webp)$/.test(x)) : [],
    reels: Array.isArray(d.reels) ? (d.reels as unknown[]).slice(0, 6).map((x) => String(x).trim()).filter((x) => isHttpsUrl(x) && /instagram\.com|instagr\.am/.test(x)) : [],
  };
  const template = PLANS.includes(str(b, "template") as any) ? str(b, "template") : undefined;
  await e.DB.prepare(`UPDATE sites SET title = ?1, data = ?2${template ? ", template = ?3" : ""}, updated_at = ?4 WHERE id = ?5`)
    .bind(...(template ? [title, JSON.stringify(clean), template, now(), site.id] : [title, JSON.stringify(clean), now(), site.id])).run();
  return json({ ok: true });
}, { auth: true, csrf: true });
route("POST", "/api/media", async (req, e, s) => {
  if (!(await rl(e, `media:${s!.userId}`, 60, DAY_S))) return bad("too_many", 429);
  const b = await body(req);
  const m = /^data:(image\/(jpeg|png|webp));base64,([\s\S]+)$/.exec(str(b, "data"));
  if (!m) return bad("invalid_image");
  if (m[3].length > 900_000) return bad("too_large", 413);
  const ext = m[2] === "jpeg" ? "jpg" : m[2] === "png" ? "png" : "webp";
  const key = hex(8);
  await e.CACHE_KV.put(`img:${key}.${ext}`, Uint8Array.from(atob(m[3]), (c) => c.charCodeAt(0)), { expirationTtl: 86400 * 400 });
  return json({ ok: true, url: `/m/${key}.${ext}` }, 201);
}, { auth: true, csrf: true });

/* ═══ الموقع العلني — القفل خادمياً حصراً ═══ */
route("GET", "/s/:code", async (_r, e, _s, p) => {
  const code = p.code.toLowerCase();
  if (!isCode(code)) return bad("not_found", 404);
  const site = await e.DB.prepare("SELECT code, title, template, data, plan_id, plan_expires_at, trial_started_at, published FROM sites WHERE code = ?1").bind(code).first<any>();
  if (!site || !site.published) return bad("not_found", 404);
  let siteLang: "en" | "ar" = "en";
  try { siteLang = JSON.parse(site.data || "{}")?.lang === "ar" ? "ar" : "en"; } catch {}
  const wa = await getSetting(e, "wa_number", e.VITO_WA || "213777845635");
  const trialActive = isTrialActive(site, (Math.min(Math.max(Number(e.TRIAL_MINUTES || "10") || 10, 1), 60)) * 60_000);
  const planActive = isPlanActive(site);
  if (!planActive && !trialActive) return secure(renderLock(site, wa, siteLang));
  /* شريط العدّاد يظهر للتجربة فقط — بمنحة حية يزول */
  const trialEnd = trialActive && !planActive ? site.trial_started_at + Math.min(Math.max(Number(e.TRIAL_MINUTES || "10") || 10, 1), 60) * 60_000 : null;
  return secure(renderSite(site, wa, trialEnd));
});
route("GET", "/m/:key", async (_r, e, _s, p) => {
  const m = /^([0-9a-f]{16})\.(jpg|png|webp)$/.exec(p.key);
  if (!m) return bad("not_found", 404);
  const obj = await e.CACHE_KV.get(`img:${m[1]}.${m[2]}`, { type: "arrayBuffer" });
  if (!obj) return bad("not_found", 404);
  const ct = m[2] === "jpg" ? "image/jpeg" : m[2] === "png" ? "image/png" : "image/webp";
  return secure(new Response(obj, { headers: { "content-type": ct, "cache-control": "public, max-age=31536000, immutable" } }));
});

/* ═══ الإعداد لمرة واحدة + اللوحة السرية ═══ */
route("GET", "/setup/:token", async (req, e, _s, p) => {
  const wEnd = Number(e.ADMIN_SETUP_WINDOW_END || "0") || 0;
  if (!e.ADMIN_SETUP_TOKEN || !wEnd || now() > wEnd || p.token !== e.ADMIN_SETUP_TOKEN) return bad("not_found", 404);
  const hash = await sha256hex(e.ADMIN_SETUP_TOKEN);
  await e.DB.prepare("INSERT INTO admin_meta (k, v) VALUES ('panel_hash', ?1) ON CONFLICT(k) DO UPDATE SET v = ?1").bind(hash).run();
  await audit(e, "setup", "فُتحت اللوحة السرية من نافذة الإعداد");
  return json({ ok: true, panel_path: "/panel/" + hash.slice(0, 12) });
});
route("GET", "/panel/:seg", async (_r, e, _s, p) => {
  const ph = await panelHash(e);
  if (!ph || p.seg !== ph.slice(0, 12)) return bad("not_found", 404);
  return new Response(PANEL_HTML, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
});
route("GET", "/api/adm/sites", async (_r, e, _s, _p, ) => {
  if (!(await requirePanel(e, _r))) return bad("not_found", 404);
  const rows = await e.DB.prepare(`SELECT s.code, s.title, s.template, s.plan_id, s.plan_expires_at, s.trial_started_at, s.created_at, u.email AS owner
    FROM sites s LEFT JOIN users u ON u.id = s.owner_user_id ORDER BY s.created_at DESC LIMIT 200`).all();
  return json({ ok: true, sites: rows.results ?? [] });
}, { panel: true });
route("GET", "/api/adm/prices", async (req, e) => {
  if (!(await requirePanel(e, req))) return bad("not_found", 404);
  const [ess, pro, sup] = await Promise.all([getSetting(e, "price_essential_dzd", "0"), getSetting(e, "price_pro_dzd", "0"), getSetting(e, "price_super_dzd", "0")]);
  return json({ ok: true, prices: { essential: +ess, pro: +pro, super: +sup } });
}, { panel: true });
route("PUT", "/api/adm/prices", async (req, e) => {
  if (!(await requirePanel(e, req))) return bad("not_found", 404);
  const b = await body(req);
  const vals = { essential: Math.max(0, Math.min(10_000_000, Number(b.essential) || 0)), pro: Math.max(0, Math.min(10_000_000, Number(b.pro) || 0)), super: Math.max(0, Math.min(10_000_000, Number(b.super) || 0)) };
  for (const [k, v] of Object.entries({ price_essential_dzd: vals.essential, price_pro_dzd: vals.pro, price_super_dzd: vals.super }))
    await e.DB.prepare("INSERT INTO settings (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = ?2").bind(k, String(v)).run();
  await audit(e, "prices", `essential=${vals.essential} pro=${vals.pro} super=${vals.super}`);
  return json({ ok: true, prices: vals });
}, { panel: true });
route("POST", "/api/adm/grant", async (req, e) => {
  if (!(await requirePanel(e, req))) return bad("not_found", 404);
  const b = await body(req);
  const code = str(b, "code").toLowerCase();
  const plan = str(b, "plan");
  const months = Number(b.months) || 0;
  if (!isCode(code)) return bad("invalid_code");
  if (!PLANS.includes(plan as any)) return bad("invalid_plan");
  if (!MONTHS.includes(months as any)) return bad("invalid_months");
  const site = await e.DB.prepare("SELECT id, plan_expires_at, title FROM sites WHERE code = ?1").bind(code).first<{ id: string; plan_expires_at: number | null; title: string }>();
  if (!site) return bad("not_found", 404);
  const base = site.plan_expires_at && site.plan_expires_at > now() ? site.plan_expires_at : now();
  const exp = base + months * 30 * DAY_S * 1000;
  await e.DB.prepare("UPDATE sites SET plan_id = ?1, plan_expires_at = ?2, updated_at = ?3 WHERE id = ?4").bind(plan, exp, now(), site.id).run();
  await audit(e, "grant", `${code} ${plan} ×${months}ش حتى ${new Date(exp).toISOString().slice(0, 10)}`);
  return json({ ok: true, plan, expires_at: exp });
}, { panel: true });
route("POST", "/api/adm/revoke", async (req, e) => {
  if (!(await requirePanel(e, req))) return bad("not_found", 404);
  const b = await body(req);
  const code = str(b, "code").toLowerCase();
  if (!isCode(code)) return bad("invalid_code");
  const r = await e.DB.prepare("UPDATE sites SET plan_id = NULL, plan_expires_at = NULL, updated_at = ?1 WHERE code = ?2").bind(now(), code).run();
  if ((r.meta.changes ?? 0) === 0) return bad("not_found", 404);
  await audit(e, "revoke", code);
  return json({ ok: true });
}, { panel: true });
route("GET", "/api/adm/audit", async (req, e) => {
  if (!(await requirePanel(e, req))) return bad("not_found", 404);
  const rows = await e.DB.prepare("SELECT action, detail, created_at FROM audit ORDER BY created_at DESC LIMIT 30").all();
  return json({ ok: true, audit: rows.results ?? [] });
}, { panel: true });

/* ═══ الموزّع ═══ */
export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    /* مساراتنا الخاصة فقط تمر بالموزّع — بقيّة الشجرة أصول تُخدم كما هي (بلا إعادة كتابة تكسر النوع) */
    const ours = path === "/" || path.startsWith("/api/") || path.startsWith("/s/") || path.startsWith("/m/") || path.startsWith("/setup/") || path.startsWith("/panel/");
    if (!ours) {
      const a = await env.ASSETS.fetch(new Request(url.toString()));
      if (a.status === 404 && !/\.[a-z0-9]+$/i.test(path)) return secure(await env.ASSETS.fetch(new Request(new URL("/", req.url).toString())));
      return secure(a);
    }
    if (path === "/") return secure(await env.ASSETS.fetch(new Request(new URL("/", req.url).toString())));
    for (const r of R) {
      const params = matchPath(r.pat, path);
      if (!params || r.m !== req.method) continue;
      let s: Session | null = null;
      if (r.auth) {
        s = await getSession(env, req);
        if (!s) return bad("auth_required", 401);
        if (r.csrf && (req.headers.get("x-csrf") ?? "") !== s.csrf) return bad("csrf", 403);
      }
      try {
        return secure(await r.h(req, env, s, params));
      } catch (err) {
        return secure(json({ error: "server", detail: String(err).slice(0, 200) }, 500));
      }
    }
    return secure(bad("not_found", 404));
  },
};
