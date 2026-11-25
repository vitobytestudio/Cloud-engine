/* ═══ VITOSITES UI — الوكيل في الواجهة ينتظر الزائر (قرار المالك) ═══ */
"use strict";
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const S = { user: JSON.parse(sessionStorage.getItem("vs_user") || "null"), csrf: sessionStorage.getItem("vs_csrf") || "" };
let PRICES = { essential: 0, pro: 0, super: 0 };
const PL = { essential: "Essential", pro: "PRO", super: "THE SUPER" };
const WA = "213777845635";

async function api(path, opts = {}) {
  const headers = { "content-type": "application/json", ...(opts.headers || {}) };
  if (S.csrf && (opts.method || "GET") !== "GET") headers["x-csrf"] = S.csrf;
  const to = opts.timeout ?? (opts.body ? 60000 : 20000);
  const sig = typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(to) : undefined;
  const res = await fetch(path, { method: opts.method || "GET", headers, body: opts.body ? JSON.stringify(opts.body) : undefined, signal: sig });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw { status: res.status, ...data };
  return data;
}
const toast = (m) => { const t = $("#toast"); t.textContent = m; t.classList.add("on"); setTimeout(() => t.classList.remove("on"), 2600); };
const vibrate = (p = 8) => { try { navigator.vibrate && navigator.vibrate(p); } catch {} };
const money = (n) => new Intl.NumberFormat("fr-DZ").format(n) + " دج";

/* ─── ضغط الصور على الجهاز قبل الرفع (بلا تخزين عندنا إلا النهائي) ─── */
async function compressImage(file, maxSide = 1280, quality = 0.82) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(img.src);
  return c.toDataURL("image/jpeg", quality);
}

/* ─── التوجيه ─── */
const view = $("#view");
const routes = [];
const rr = (pat, fn) => routes.push({ pat: pat.split("/").filter(Boolean), fn });
function go(h) { location.hash === h ? render() : (location.hash = h); }

async function me() {
  try {
    const r = await api("/api/me");
    S.user = r.user; S.csrf = r.csrf || S.csrf;
    sessionStorage.setItem("vs_user", JSON.stringify(r.user || "null") && JSON.stringify(r.user));
    if (r.csrf) sessionStorage.setItem("vs_csrf", r.csrf);
    return r;
  } catch { S.user = null; sessionStorage.removeItem("vs_user"); return null; }
}

async function render() {
  const parts = location.hash.replace(/^#/, "").split("/").filter(Boolean);
  for (const r of routes) {
    if (r.pat.length !== parts.length) continue;
    let ok = true; const p = {};
    for (let i = 0; i < r.pat.length; i++) {
      if (r.pat[i].startsWith(":")) p[r.pat[i].slice(1)] = decodeURIComponent(parts[i]);
      else if (r.pat[i] !== parts[i]) { ok = false; break; }
    }
    if (ok) return r.fn(p);
  }
  go("#/");
}

/* ─── الرئيسية: هيرو + الوكيل ينتظر + الأسعار ─── */
rr("", async () => {
  try { const r = await api("/api/prices"); PRICES = r.prices; } catch {}
  view.innerHTML = `
  <header class="hero">
    <div class="orbs"><i></i><i></i><i></i></div>
    <span class="mark">VITO BYTE STUDIO</span>
    <h1>موقعك بمستوى <b>الشركات العالمية</b></h1>
    <p>الوكيل الذكي يسألك بضعة أسئلة، يبني موقعك كاملاً، وتجرّبه حياً 10 دقائق — بلا تسجيل ولا بطاقة.</p>
    <button class="btn primary big" id="w-go">ابدأ مع الوكيل ←</button>
  </header>
  <section class="sec"><h2>الباقات — دفع شهري أو عدة أشهر دفعة واحدة</h2>
    <div class="plans">
      ${["essential", "pro", "super"].map((k) => `
      <div class="plan ${k === "super" ? "super" : ""}">
        <b class="pn">${PL[k]}</b>
        <span class="pp">${money(PRICES[k] || 0)}<i>/شهر</i></span>
        <ul>
          ${k === "essential" ? "<li>قالب Essential الفخم</li><li>6 صور معرض</li><li>ريل إنستغرام</li><li>رفع مباشر من الهاتف</li>" : ""}
          ${k === "pro" ? "<li>القوالب الثلاثة كاملة</li><li>12 صورة + ريلز متعددة</li><li>أولوية في البناء</li><li>شعارك وألوانك</li>" : ""}
          ${k === "super" ? "<li>كل شيء في PRO</li><li>توهج THE SUPER الذهبي</li><li>تعديلات غير محدودة</li><li>دعم مباشر مع الاستوديو</li>" : ""}
        </ul>
        <button class="btn ${k === "super" ? "gold" : "ghost"}" data-plan="${k}">جرّب ثم فعّل ${PL[k]}</button>
      </div>`).join("")}
    </div>
    <p class="hint">التجربة 10 دقائق مرة واحدة لكل موقع — بعدها شاشة تفعيل عبر واتساب الاستوديو مباشرة.</p>
  </section>`;
  $("#w-go").onclick = () => go("#/wizard");
  $$("[data-plan]").forEach((b) => (b.onclick = () => go("#/wizard")));
});

/* ─── الوكيل: محادثة + رفع من الهاتف + قالب + بناء ─── */
rr("wizard", async () => {
  view.innerHTML = `
  <header class="top"><span class="brand" data-home>VITOSITES</span><span class="sp"></span><span class="title">الوكيل يبني موقعك</span></header>
  <div class="page wiz">
    <div id="chat" class="chat"><div class="bub bot">أهلاً! أنا الوكيل 👋 بضعة أسئلة وبنيلك موقعاً بمستوى الشركات العالمية. جاهز؟</div></div>
    <div id="wz-step"></div>
    <div class="inputrow" id="wz-row"><input id="wz-in" class="input" placeholder="اكتب جوابك هنا…" autocomplete="off"/><button class="btn primary" id="wz-send">إرسال</button></div>
      <div id="wz-panel" hidden>
      <h3>اختر قالبك</h3>
      <div class="row chips">
        <button class="chip on" data-t="essential">Essential</button>
        <button class="chip" data-t="pro">PRO</button>
        <button class="chip" data-t="super">THE SUPER</button>
      </div>
      <h3>صور أعمالك — مباشرة من هاتفك</h3>
      <input type="file" id="wz-up" accept="image/*" multiple capture="environment" hidden/>
      <button class="btn ghost" id="wz-up-btn">📷 اختر صورك (حتى 6)</button>
      <div id="wz-prev" class="prevrow"></div>
      <button class="btn primary big" id="wz-do">🚀 ابنِ موقعي الآن</button>
      <p class="hint" id="wz-note">عند البناء يبدأ عدّاد التجربة 10 دقائق — هيّا!</p>
    </div>
  </div>`;
  let wid = "", answers = 0, images = [];
  const chat = $("#chat");
  const bub = (t, me) => { const d = document.createElement("div"); d.className = "bub " + (me ? "me" : "bot"); d.textContent = t; chat.appendChild(d); chat.scrollTop = 1e6; };
  view.addEventListener("click", (e) => { if (e.target.closest("[data-home]")) go("#/"); });
  try {
    const r = await api("/api/wizard/start", { method: "POST", body: {} });
    wid = r.wid; bub(r.question);
  } catch (e) { bub("محاولات كثيرة اليوم — عد غداً أو راسل واتساب الاستوديو."); $("#wz-row").hidden = true; }
  const send = async () => {
    const inp = $("#wz-in");
    const t = inp.value.trim();
    if (!t) return;
    inp.value = ""; bub(t, true);
    try {
      const r = await api("/api/wizard/answer", { method: "POST", body: { wid, text: t } });
      answers++;
      if (r.done) { bub("ممتاز! عندي كل ما أحتاج 🎯 جهّز صورتك واختر قالبك وبنيلك فوراً."); $("#wz-row").hidden = true; $("#wz-panel").hidden = false; }
      else bub(r.question);
    } catch (e) { bub("خطأ في الاتصال — أعد الإرسال."); }
  };
  $("#wz-send").onclick = send;
  $("#wz-in").onkeydown = (e) => { if (e.key === "Enter") send(); };
  $$(".chip[data-t]").forEach((c) => (c.onclick = () => { $$(".chip[data-t]").forEach((x) => x.classList.remove("on")); c.classList.add("on"); }));
  let template = () => ($$(".chip[data-t]").find((x) => x.classList.contains("on")) || {}).dataset?.t || "essential";
  $("#wz-up-btn").onclick = () => $("#wz-up").click();
  $("#wz-up").onchange = async (e) => {
    const files = [...e.target.files].slice(0, 6 - images.length);
    for (const f of files) {
      if (!/^image\//.test(f.type)) continue;
      const data = await compressImage(f);
      images.push(data);
      const im = document.createElement("img");
      im.src = data; im.className = "prev";
      $("#wz-prev").appendChild(im);
    }
  };
  $("#wz-do").onclick = async () => {
    const btn = $("#wz-do");
    btn.disabled = true; btn.textContent = "⏳ الوكيل يبني موقعك…";
    try {
      const r = await api("/api/wizard/build", { method: "POST", body: { wid, template: template(), images }, timeout: 90000 });
      vibrate([10, 40, 10]);
      view.innerHTML = `
      <div class="page done">
        <div class="ok">🎉</div>
        <h2>موقعك جاهز بمستوى الشركات العالمية!</h2>
        ${r.brain === "ai" ? '<p class="hint">✍️ نصوص موقعك كتبها الوكيل بعقله الذكي — لا قوالب جاهزة.</p>' : ""}
        <p class="hint">رابطك الحي — شاركه ويتتباهى أثناء التجربة:</p>
        <div class="linkbox"><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.url)}</a>
        <button class="btn ghost" id="cp">نسخ</button></div>
        <div class="count"><b id="cd">10:00</b><span>متبقي على القفل — أقفل خادمياً لا شاشة فقط</span></div>
        <a class="btn primary big" href="https://wa.me/${WA}?text=${encodeURIComponent("السلام عليكم استوديو VITO، جربت موقعي بالرمز " + r.code + " وأريد تفعيله")}" target="_blank" rel="noopener">فعّل موقعي عبر واتساب ←</a>
        <p class="hint">بعد التفعيل من لوحة الاستوديو يُفتح موقعك طوال مدة باقتك. رمز موقعك للادّعاء بعد التسجيل: <b dir="ltr">${esc(r.code)}</b></p>
        <button class="btn ghost" id="toauth">لدي حساب — ادّعِ موقعي</button>
      </div>`;
      $("#cp").onclick = () => { navigator.clipboard?.writeText(r.url).then(() => toast("نُسخ الرابط")); };
      $("#toauth").onclick = () => go("#/auth");
      const end = r.trial_end;
      const t = setInterval(() => {
        const ms = end - Date.now();
        if (ms <= 0) { clearInterval(t); $("#cd").textContent = "انتهت"; location.hash = "#/s/" + r.code; return; }
        const m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000);
        $("#cd").textContent = String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
      }, 500);
    } catch (e) {
      btn.disabled = false; btn.textContent = "🚀 ابنِ موقعي الآن";
      toast(e.error === "too_many" ? "محاولات البناء انتهت اليوم — عد غداً" : "البناء تعثر — أعد المحاولة");
    }
  };
});

/* ─── المصادقة ─── */
rr("auth", async () => {
  let mode = "login";
  view.innerHTML = `<header class="top"><span class="brand" data-home>VITOSITES</span></header><div class="page" id="ab" style="padding-top:30px"></div>`;
  const box = $("#ab");
  view.addEventListener("click", (e) => { if (e.target.closest("[data-home]")) go("#/"); });
  const k0of = async (email, pass) => {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode("vitosites:v1:" + email.toLowerCase()), iterations: 200000 }, key, 256);
    return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
  };
  const draw = () => {
    box.innerHTML = `
    <h2 style="text-align:center">${mode === "login" ? "أهلاً بعودتك" : "حساب جديد"}</h2>
    ${mode === "reg" ? `<div class="field"><label>اسمك</label><input class="input" id="r-name"/></div>` : ""}
    <div class="field"><label>البريد</label><input class="input" id="a-email" type="email" dir="ltr"/></div>
    <div class="field"><label>كلمة السر</label><input class="input" id="a-pass" type="password"/></div>
    <div id="a-err" style="min-height:20px"></div>
    <button class="btn primary wide" id="a-go">${mode === "login" ? "دخول" : "إنشاء الحساب"}</button>
    <p class="hint" style="text-align:center"><a href="#/auth" id="sw">${mode === "login" ? "ليس لدي حساب — إنشاء واحد" : "لدي حساب — دخول"}</a></p>`;
    $("#a-go", box).onclick = async () => {
      const email = $("#a-email", box).value.trim(), pass = $("#a-pass", box).value;
      const err = (m) => { $("#a-err", box).innerHTML = `<span class="err-text">${esc(m)}</span>`; vibrate([8, 30, 8]); };
      $("#a-err", box).innerHTML = "";
      if (!email || pass.length < 6) return err("أكمل الحقول — كلمة السر 6 أحرف فأكثر");
      const btn = $("#a-go", box);
      btn.disabled = true; btn.style.opacity = ".6";
      clearTimeout(btn._bt);
      btn._bt = setTimeout(() => { btn.disabled = false; btn.style.opacity = ""; }, 22000);
      try {
        const k0 = await k0of(email, pass);
        const r = await api("/api/auth/" + (mode === "login" ? "login" : "register"), { method: "POST", body: mode === "login" ? { email, k0 } : { email, k0, name: $("#r-name", box)?.value.trim() || email.split("@")[0] } });
        S.csrf = r.csrf; S.user = r.user;
        sessionStorage.setItem("vs_csrf", r.csrf); sessionStorage.setItem("vs_user", JSON.stringify(r.user));
        toast("أهلاً بك " + (r.user?.name || "")); go("#/dash");
      } catch (ex) {
        err(ex.error === "exists" ? "البريد مستعمل مسبقاً" : ex.error === "invalid" ? "بيانات غير صحيحة" : ex.error === "too_many" ? "محاولات كثيرة — انتظر قليلاً" : "خطأ — حاول مجدداً");
      } finally { btn.disabled = false; btn.style.opacity = ""; clearTimeout(btn._bt); }
    };
  };
  box.addEventListener("input", () => { const el = $("#a-err", box); if (el && el.innerHTML) el.innerHTML = ""; });
  box.addEventListener("click", (e) => { if (e.target.closest("#sw")) { e.preventDefault(); mode = mode === "login" ? "reg" : "login"; draw(); } });
  draw();
});

/* ─── لوحة العميل: مواقعي + ادّعاء برمز ─── */
rr("dash", async () => {
  if (!S.user) { const r = await me(); if (!r?.user) { go("#/auth"); return; } }
  const r = await api("/api/me");
  const sites = r.sites || [];
  view.innerHTML = `
  <header class="top"><span class="brand" data-home>VITOSITES</span><span class="sp"></span><span class="title">مواقعي</span><button class="btn ghost sm" id="lo">خروج</button></header>
  <div class="page">
    ${sites.length ? sites.map((x) => {
      const active = x.plan_expires_at && Date.now() < x.plan_expires_at;
      const trial = x.trial_started_at && Date.now() <= x.trial_started_at + 10 * 60000;
      return `<div class="sitecard">
        <div class="sc-h"><b>${esc(x.title || x.code)}</b><span class="badge ${active ? "on" : "off"}">${active ? PL[x.plan_id] + " — حي" : trial ? "تجربة حية" : "مقفل 🔒"}</span></div>
        <p class="hint">${active ? "ينتهي: " + new Date(x.plan_expires_at).toLocaleDateString("ar-DZ") : trial ? "القفل بعد انتهاء العدّاد — فعّل عبر واتساب" : "بانتظار التفعيل من الاستوديو"}</p>
        <div class="row"><a class="btn ghost" href="/s/${x.code}" target="_blank">فتح الموقع</a><a class="btn ghost" href="#/edit/${x.code}">تحرير</a></div>
      </div>`;
    }).join("") : `<p class="hint">لا مواقع بعد — ابنِ أول موقعك مع الوكيل أو ادّعِ موقعك برمزه.</p>`}
    <h2 style="margin-top:26px">ادّعاء موقع جُهّز لك</h2>
    <div class="row"><input class="input" id="cl-code" placeholder="رمز الموقع (8 أحرف)" dir="ltr" size="12"/><button class="btn primary" id="cl-go">ادّعِ</button></div>
    <div id="cl-msg" class="msg"></div>
    <button class="btn primary big" style="margin-top:22px" onclick="location.hash='#/wizard'">🚀 موقع جديد مع الوكيل</button>
  </div>`;
  view.addEventListener("click", (e) => {
    if (e.target.closest("[data-home]")) go("#/");
    if (e.target.closest("#lo")) api("/api/auth/logout", { method: "POST" }).finally(() => { S.user = null; S.csrf = ""; sessionStorage.clear(); go("#/"); });
  });
  $("#cl-go").onclick = async () => {
    const code = $("#cl-code").value.trim().toLowerCase();
    try { await api("/api/site/claim", { method: "POST", body: { code } }); toast("أُلحق الموقع بحسابك ✓"); render(); }
    catch (e) { $("#cl-msg").textContent = e.error === "already_owned" ? "الموقع مملوك لحساب آخر" : e.error === "not_found" ? "رمز غير موجود" : "خطأ — تحقق من الرمز"; }
  };
});

/* ─── محرر الموقع ─── */
rr("edit/:code", async (p) => {
  if (!S.user) { const r = await me(); if (!r?.user) { go("#/auth"); return; } }
  let site;
  try { site = (await api("/api/site/" + p.code)).site; } catch { toast("الموقع غير موجود أو ليس لك"); go("#/dash"); return; }
  const d = site.data || {};
  view.innerHTML = `
  <header class="top"><span class="brand" data-home>VITOSITES</span><span class="sp"></span><span class="title">تحرير: ${esc(site.title)}</span></header>
  <div class="page">
    <div class="field"><label>اسم الموقع</label><input class="input" id="e-title" value="${esc(site.title)}"/></div>
    <div class="field"><label>السطر التعريفي</label><input class="input" id="e-tag" value="${esc(d.tagline || "")}"/></div>
    <div class="field"><label>من نحن</label><textarea class="input" id="e-about" rows="3">${esc(d.about || "")}</textarea></div>
    <div class="field"><label>الخدمات (سطر لكل خدمة)</label><textarea class="input" id="e-svc" rows="4">${esc((d.services || []).join("\n"))}</textarea></div>
    <div class="field"><label>واتساب الزبائن (دولي)</label><input class="input" id="e-phone" dir="ltr" value="${esc(d.phone || "")}"/></div>
    <div class="field"><label>رابط إنستغرام</label><input class="input" id="e-ig" dir="ltr" value="${esc(d.instagram || "")}"/></div>
    <div class="field"><label>روابط الريلز (رابط بسطر)</label><textarea class="input" id="e-reels" rows="2" dir="ltr">${esc((d.reels || []).join("\n"))}</textarea></div>
    <div class="field"><label>القالب</label><select class="input" id="e-tpl">
      ${["essential", "pro", "super"].map((t) => `<option value="${t}" ${site.template === t ? "selected" : ""}>${PL[t]}</option>`).join("")}</select></div>
    <div class="field"><label>الصور (رفع مباشر من الهاتف)</label>
      <input type="file" id="e-up" accept="image/*" multiple capture="environment" hidden/>
      <button class="btn ghost" id="e-upbtn">📷 أضف صوراً</button>
      <div class="prevrow" id="e-gal">${(d.gallery || []).map((g) => `<span class="gwrap"><img src="${esc(g)}" class="prev" data-url="${esc(g)}"/><button class="gx" data-url="${esc(g)}">×</button></span>`).join("")}</div>
    </div>
    <button class="btn primary big" id="e-save">حفظ ونشر</button>
    <div id="e-msg" class="msg"></div>
  </div>`;
  const gallery = [...(d.gallery || [])];
  view.addEventListener("click", async (e) => {
    if (e.target.closest("[data-home]")) go("#/");
    if (e.target.closest("#e-upbtn")) $("#e-up").click();
    const gx = e.target.closest(".gx");
    if (gx) { const i = gallery.indexOf(gx.dataset.url); if (i > -1) gallery.splice(i, 1); gx.parentElement.remove(); }
  });
  $("#e-up").onchange = async (e) => {
    for (const f of [...e.target.files].slice(0, 12 - gallery.length)) {
      if (!/^image\//.test(f.type)) continue;
      try {
        const data = await compressImage(f);
        const r = await api("/api/media", { method: "POST", body: { data } });
        gallery.push(r.url);
        const w = document.createElement("span"); w.className = "gwrap";
        w.innerHTML = `<img src="${esc(r.url)}" class="prev"/><button class="gx" data-url="${esc(r.url)}">×</button>`;
        $("#e-gal").appendChild(w);
      } catch { toast("رفع صورة فشل — حاول أصغر حجماً"); }
    }
  };
  $("#e-save").onclick = async () => {
    try {
      await api("/api/site/save", {
        method: "POST", timeout: 90000,
        body: { code: p.code, title: $("#e-title").value.trim(), template: $("#e-tpl").value,
          data: { tagline: $("#e-tag").value.trim(), about: $("#e-about").value.trim(),
            services: $("#e-svc").value.split("\n").map((x) => x.trim()).filter(Boolean),
            phone: $("#e-phone").value.trim(), instagram: $("#e-ig").value.trim(),
            reels: $("#e-reels").value.split("\n").map((x) => x.trim()).filter(Boolean), gallery } },
      });
      toast("حُفظ ونُشر ✓"); vibrate([10, 30, 10]);
      window.open("/s/" + p.code, "_blank");
    } catch (e) { $("#e-msg").textContent = "الحفظ فشل — " + (e.error === "too_large" ? "صورة أكبر من الحد" : "حاول مجدداً"); }
  };
});

/* ─── معاينة موقع علني من داخل المنصة ─── */
rr("s/:code", async (p) => { location.replace("/s/" + p.code); });

window.addEventListener("hashchange", render);
render();
