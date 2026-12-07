/* بوابة الخزينة — دورة حياة كاملة بالتشفير الفعلي (WebCrypto حقيقي) ضد الخادم المحلي */
const B = "http://127.0.0.1:8799";
const TOKEN = process.env.KZ_TOKEN;
if (!TOKEN || !/^[0-9a-f]{48}$/.test(TOKEN)) { console.log("✗ KZ_TOKEN مفقود أو شكله خطأ"); process.exit(1); }
let pass = 0, fail = 0;
const OK = (name, cond, extra = "") => { if (cond) { pass++; console.log("✓ " + name); } else { fail++; console.log("✗ " + name + " — " + extra); } };
const te = new TextEncoder();
const b64 = (buf) => Buffer.from(buf).toString("base64");
const unb64 = (s) => new Uint8Array(Buffer.from(s, "base64"));

async function pbk(pw, salt) {
  const k = await crypto.subtle.importKey("raw", te.encode(pw), "PBKDF2", false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: te.encode(salt), iterations: 200000 }, k, 256);
}

const api = async (path, opts = {}) => {
  const h = { "content-type": "application/json", ...(opts.headers || {}) };
  const r = await fetch(B + "/v/" + TOKEN + "/api" + path, { method: opts.method || "GET", headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined, redirect: "manual" });
  let j = {};
  try { j = await r.json(); } catch {}
  return { status: r.status, headers: r.headers, data: j };
};

/* 0) الحماية: الرابط الخطأ 404 والجذر 404 */
const wrong = await fetch(B + "/v/" + "f".repeat(48) + "/", { redirect: "manual" });
OK("الرابط الخطأ → 404 صامت", wrong.status === 404, String(wrong.status));
const root = await fetch(B + "/", { redirect: "manual" });
OK("الجذر للعابرين → 404", root.status === 404, String(root.status));

/* 1) الصدفة تُخدم والصحة ترد */
const shell = await fetch(B + "/v/" + TOKEN + "/");
OK("الصدفة تُخدم عبر الرابط السري", shell.status === 200 && (await shell.text()).includes("الخزينة"), String(shell.status));
const health = await (await fetch(B + "/health")).json();
OK("الصحة ترد", health.ok === true && health.app === "vito-khazina");

/* 2) الحالة → تهيئة */
const st0 = await api("/state");
OK("الحالة: الرابط مفعّل وبلا مُتحقق", st0.status === 200 && st0.data.link === true && st0.data.has_verifier === false);

const PW = "test-passphrase-9x";
const salt = "khazina:v1:" + TOKEN;
const authBits = await pbk(PW, salt + ":auth");
const k0auth = Buffer.from(authBits).toString("hex");
const s1 = await api("/setup", { method: "POST", body: { k0auth } });
OK("التهيئة الأولى تقبل", s1.status === 200 && s1.data.ok === true, JSON.stringify(s1.data));
const s2 = await api("/setup", { method: "POST", body: { k0auth } });
OK("التهيئة الثانية مرفوضة 409", s2.status === 409, String(s2.status));

/* 3) دخول بجلسة + CSRF */
const l1 = await api("/login", { method: "POST", body: { k0auth: "a".repeat(64) } });
OK("كلمة سر خاطئة → 401", l1.status === 401, String(l1.status));
const l2 = await api("/login", { method: "POST", body: { k0auth } });
const cookie = (l2.headers.get("set-cookie") || "").split(";")[0];
OK("الدخول يعطي جلسة", l2.status === 200 && !!cookie && !!l2.data.csrf);
const CSRF = l2.data.csrf;
const AH = { cookie };

/* 4) سجل مشفر فعلياً — AES-GCM من المختبر نفسه */
const KEY = await crypto.subtle.importKey("raw", await pbk(PW, salt + ":data"), "AES-GCM", false, ["encrypt", "decrypt"]);
const rec = { t: "inc", cur: "USD", amt: 1000, bucket: "split", note: "دخل مشروع" };
const iv = crypto.getRandomValues(new Uint8Array(12));
const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, KEY, te.encode(JSON.stringify(rec)));
const w1 = await api("/rec", { method: "POST", headers: { ...AH, "x-csrf": CSRF }, body: { iv: b64(iv), ct: b64(ct) } });
OK("سجل مشفر قُبل", w1.status === 201 && !!w1.data.id, JSON.stringify(w1.data));
const w2 = await api("/rec", { method: "POST", headers: { ...AH } });
OK("بلا CSRF → 403", w2.status === 403, String(w2.status));

/* 5) قراءة وفك حقيقي — الخادم أعمى والعميل يفهم */
const rl1 = await api("/recs", { headers: { cookie } });
const row = (rl1.data.recs || [])[0] || {};
OK("الخادم يخزن iv+ct فقط (أعمى)", rl1.status === 200 && !!row.ct && !JSON.stringify(rl1.data).includes("دخل مشروع"));
const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(row.iv) }, KEY, unb64(row.ct));
const opened = JSON.parse(new TextDecoder().decode(pt));
OK("فك التشفير يعيد السجل كاملاً", opened.amt === 1000 && opened.note === "دخل مشروع" && opened.cur === "USD");

/* 6) الأسعار — إما حية أو كاش أو رسالة صادقة (بلا أرقام مكتوعة) */
const fx = await api("/rates", { headers: { cookie } });
OK("الأسعار: حية أو كاش أو 503 بصدق", fx.status === 200 ? (typeof fx.data.rates?.DZD === "number") : fx.status === 503, JSON.stringify(fx.data).slice(0, 120));

/* 7) حذف وخروج وقفل */
const d1 = await api("/del", { method: "POST", headers: { ...AH, "x-csrf": CSRF }, body: { id: w1.data.id } });
OK("الحذف يعمل", d1.status === 200 && d1.data.ok === true);
const lo = await api("/logout", { method: "POST", headers: { ...AH, "x-csrf": CSRF } });
OK("الخروج يعمل", lo.status === 200 && !!lo.headers.get("set-cookie"));
const me2 = await api("/me", { headers: { cookie } });
OK("بعد الخروج → 401 فوري (D1 حذف حقيقي)", me2.status === 401, String(me2.status));

console.log(fail ? `✗ بوابة الخزينة: ${pass}/${pass + fail}` : `═══ بوابة الخزينة: ${pass}/${pass + fail} ═══`);
process.exit(fail ? 1 : 0);
