/* ═══ الخزينة — العقل المشفر (صفر-معرفة): كلمة السر لا تترك المتصفح أبداً ═══
   PBKDF2×200000 → مفتاح AES-GCM للبيانات + مُتحقق مصادقة للخادم. كل سجل يُشفَّر محلياً — الخادم يرى رموزاً عمياء. */
"use strict";
(() => {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const TOKEN = document.body.dataset.token || "";
  const API = "/v/" + TOKEN + "/api";
  const te = new TextEncoder(), tdec = new TextDecoder();

  /* ─── أدوات ─── */
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const hex2 = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const num = (n) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(Math.round(n * 100) / 100);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  async function pbkdf2Bits(pw, salt) {
    const k = await crypto.subtle.importKey("raw", te.encode(pw), "PBKDF2", false, ["deriveBits"]);
    return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: te.encode(salt), iterations: 200000 }, k, 256);
  }
  async function aesKey(bits) {
    return crypto.subtle.importKey("raw", bits, "AES-GCM", false, ["encrypt", "decrypt"]);
  }
  async function encRec(obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, KEY, te.encode(JSON.stringify(obj)));
    return { iv: b64(iv), ct: b64(ct) };
  }
  async function decRec(iv, ct) {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, KEY, unb64(ct));
    return JSON.parse(tdec.decode(pt));
  }

  /* ─── الخزنة المحلية المشفرة: كل البيانات تُخزَّن هنا بنفس تشفير السحابة — فوراً ودائماً وأوفلاين ─── */
  const LKEY = "kz_cache_v1";
  let LOCAL = { recs: [], ts: 0 }; /* سجلات مفكوكة بأوقاتها — تُشغل التطبيق قبل أن تنكلم الشبكة */
  const idb = {
    db: null,
    async open() {
      return new Promise((res) => {
        try {
          const rq = indexedDB.open("khazina", 1);
          rq.onupgradeneeded = () => rq.result.createObjectStore("kv");
          rq.onsuccess = () => { this.db = rq.result; res(true); };
          rq.onerror = () => res(false);
        } catch { res(false); }
      });
    },
    async put(v) {
      try { localStorage.setItem(LKEY, JSON.stringify({ k: b64(v), ts: Date.now() })); } catch {}
      if (!this.db) return;
      try {
        const tx = this.db.transaction("kv", "readwrite");
        tx.objectStore("kv").put(v, LKEY);
      } catch {}
    },
    async get() {
      if (this.db) {
        try {
          const v = await new Promise((res) => {
            const rq = this.db.transaction("kv", "readonly").objectStore("kv").get(LKEY);
            rq.onsuccess = () => res(rq.result || null);
            rq.onerror = () => res(null);
          });
          if (v) return v;
        } catch {}
      }
      try {
        const raw = JSON.parse(localStorage.getItem(LKEY) || "null");
        if (raw && raw.k) return unb64(raw.k);
      } catch {}
      return null;
    },
    async clear() {
      try { localStorage.removeItem(LKEY); } catch {}
      if (this.db) try { this.db.transaction("kv", "readwrite").objectStore("kv").delete(LKEY); } catch {}
    },
  };
  /* مفتاح محلي مستقل من كلمة السر نفسها — يبقى صفر-معرفة: الخزنة المحلية مشفرة كالسحابة تماماً */
  let LKEY_ = null;
  async function openLocalVault(pw, salt) {
    LKEY_ = await aesKey(await pbkdf2Bits(pw, salt + ":local"));
  }
  async function encLocal(obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, LKEY_, te.encode(JSON.stringify(obj)));
    return b64(iv) + "." + b64(ct);
  }
  async function decLocal(payload) {
    const [iv, ct] = payload.split(".");
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, LKEY_, unb64(ct));
    return JSON.parse(tdec.decode(pt));
  }
  async function saveLocal() {
    if (!LKEY_) return;
    await idb.put(await encLocal({ recs: RECS, queue: QUEUE, ts: Date.now() }));
  }
  async function loadLocal() {
    const raw = await idb.get();
    if (!raw) return false;
    try {
      const d = await decLocal(raw);
      RECS = d.recs || [];
      QUEUE = d.queue || [];
      return RECS.length > 0 || d.ts > 0 || QUEUE.length > 0;
    }
    catch { return false; }
  }

  /* ─── المزامنة: طابور عمليات معلقة يصعد للسحابة لحظة العودة — والشبكة تعلن عن نفسها بأمانة ─── */
  let QUEUE = [], ONLINE = navigator.onLine !== false, SYNCING = false;
  function netBanner() {
    let b = $("#net-banner");
    if (!b) {
      b = document.createElement("div"); b.id = "net-banner";
      b.style.cssText = "position:fixed;top:0;inset-inline:0;z-index:80;padding:9px 16px;text-align:center;font-size:12.5px;font-weight:600;";
      document.body.appendChild(b);
    }
    if (!ONLINE) {
      b.style.display = "block";
      b.style.background = "#1a140c"; b.style.color = "#ffb454"; b.style.borderBottom = "1px solid rgba(255,180,84,.25)";
      b.textContent = "أنت أوفلاين — كل شيء يعمل ويُحفظ محلياً ✓ وسيُرفع للسحابة تلقائياً عند العودة";
    } else if (QUEUE.length) {
      b.style.display = "block";
      b.style.background = "#0c1a12"; b.style.color = "#3ddc97"; b.style.borderBottom = "1px solid rgba(61,220,151,.25)";
      b.textContent = "يعود الاتصال — تُرفع " + QUEUE.length + " عملية معلقة إلى السحابة…";
    } else b.style.display = "none";
  }
    async function reconnect() {
    ONLINE = true; netBanner();
    /* الجلسة حية بالكوكي لكن الشهادة ماتت مع الصفحة — استعادتها أولاً ثم كل شيء يتزامن */
    if (!CSRF && KEY) {
      try { CSRF = (await api("/me")).csrf; await enterApp(); return; }
      catch { /* لا جلسة أصلاً — يبقى على القفل */ }
    }
    sync();
  }
  window.addEventListener("online", reconnect);
  window.addEventListener("offline", () => { ONLINE = false; netBanner(); });

  async function sync() {
    if (!ONLINE || SYNCING || !QUEUE.length || !KEY) return;
    SYNCING = true;
    const q = QUEUE.slice(); QUEUE = [];
    let allOk = true;
    for (const op of q) {
      try {
        if (op.t === "add") {
          const { iv, ct } = await encRec(op.rec);
          const r = await api("/rec", { method: "POST", body: { iv, ct, cid: op.cid } });
          const rec = RECS.find((x) => x.cid === op.cid);
          if (rec) { rec.id = r.id; rec.ts = r.ts; rec.cid = undefined; }
        } else if (op.t === "del") {
          const rec = RECS.find((x) => x.id === op.id);
          if (rec && rec.cid) continue; /* لم تصعد بعد — إزالتها محلية تكفي */
          await api("/del", { method: "POST", body: { id: op.id } });
        }
      } catch (e) {
        if (e.status === 409 || e.status === 404) continue; /* مكرر (منفذ سابقاً) أو مفقود — تجاهل آمن */
        allOk = false; QUEUE.push(op);
      }
    }
    await saveLocal();
    SYNCING = false;
    if (allOk && !QUEUE.length) { toast("مُزامن مع السحابة ✓"); await loadRates(); renderApp(); }
    else netBanner();
    if (QUEUE.length) setTimeout(sync, 8000);
  }

  /* ─── الحالة ─── */
  let KEY = null, CSRF = "", RECS = [], RATE = null;
  const BUCKETS = [
    { id: "marketing", ar: "التسويق والمشاريع", en: "MARKETING · PROJECTS", pct: 50 },
    { id: "invest", ar: "الادخار والاستثمار", en: "SAVINGS · INVEST", pct: 30 },
    { id: "personal", ar: "المصروف الشخصي", en: "PERSONAL", pct: 20 },
  ];
  const CURS = { DZD: "دج", USD: "$", EUR: "€" };
  const fmtAmt = (amt, cur) => `${num(amt)} ${CURS[cur] || cur}`;

  async function api(path, opts = {}) {
    const h = { "content-type": "application/json", ...(opts.headers || {}) };
    if (CSRF && (opts.method || "GET") !== "GET") h["x-csrf"] = CSRF;
    const r = await fetch(API + path, { method: opts.method || "GET", headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined });
    let j = {};
    try { j = await r.json(); } catch {}
    if (!r.ok) throw { status: r.status, ...j };
    return j;
  }
  function toast(msg) {
    const t = document.createElement("div");
    t.className = "toast"; t.textContent = msg;
    $("#toast-root").appendChild(t);
    setTimeout(() => t.remove(), 2600);
  }

  /* ─── أسعار الصرف — قيمة حقيقية لا تقريبية، ولو تأخرت نقولها بصدق ─── */
  async function loadRates() {
    try { RATE = await api("/rates"); }
    catch { RATE = null; }
  }
  function toDZD(amt, cur) {
    if (cur === "DZD" || !RATE) return amt;
    const r = RATE.rates;
    if (cur === "USD") return amt * (r.DZD / r.USD);
    if (cur === "EUR") return amt * r.DZD;
    return amt;
  }
  const rateNote = () => {
    if (!RATE) return `<div class="fx-note warn">أسعار الصرف غير متاحة الآن — تُعرض المجاميع بالعملات الأصلية فقط.</div>`;
    if (RATE.stale) return `<div class="fx-note warn">تُعرض بآخر سعر رسمي معروف (قديم قليلاً) — عُد لاحقاً للسعر الحي.</div>`;
    const d = new Date(RATE.fetched_at);
    return `<div class="fx-note">أسعار الصرف الرسمية الحية — آخر تحديث ${d.toLocaleDateString("ar-DZ")} ${d.toLocaleTimeString("ar-DZ", { hour: "2-digit", minute: "2-digit" })} · EUR=${num(RATE.rates.DZD)} دج · USD=${num(RATE.rates.DZD / RATE.rates.USD)} دج</div>`;
  };

  /* ─── الحسابات ─── */
  function compute() {
    const envs = Object.fromEntries(BUCKETS.map((b) => [b.id, { income: 0, spend: 0 }]));
    let totalIn = 0, totalOut = 0, todayOut = 0;
    const t0 = new Date(); t0.setHours(0, 0, 0, 0);
    const days = {};
    for (const r of RECS) {
      const c = toDZD(r.amt, r.cur);
      if (r.t === "inc") {
        totalIn += c;
        if (r.bucket === "split") { for (const b of BUCKETS) envs[b.id].income += c * b.pct / 100; }
        else if (envs[r.bucket]) envs[r.bucket].income += c;
      } else {
        totalOut += c;
        if (new Date(r.ts) >= t0) todayOut += c;
        if (envs[r.bucket]) envs[r.bucket].spend += c;
      }
      const dk = new Date(r.ts).toISOString().slice(0, 10);
      (days[dk] ??= { inc: 0, exp: 0 })[r.t === "inc" ? "inc" : "exp"] += c;
    }
    return { envs, totalIn, totalOut, todayOut, days, balance: totalIn - totalOut };
  }

  /* ─── الشاشات ─── */
  const app = $("#app");

  function lockShell(title, inner) {
    app.innerHTML = `<div class="lock"><div class="card">
      <div class="shield"></div>
      <div class="kick">VITO KHAZINA · PRIVATE</div>
      <h1>${title}</h1>${inner}</div></div>`;
  }

  function viewSetup() {
    lockShell("الخزينـة <b>الخاصة</b>", `
      <p class="sub">أول مرة هنا — أنشئ كلمة سرك السرية.<br>مفتاح تشفير أموالك يُولَّد منها في متصفحك ولا يغادره أبداً — لا يمكن استعادتها إن نسيتها.</p>
      <input id="pw" class="fld" type="password" placeholder="كلمة السر (8 أحرف على الأقل)" autocomplete="new-password">
      <input id="pw2" class="fld" type="password" placeholder="أعدها للتأكيد" autocomplete="new-password">
      <div class="err" id="err"></div>
      <button class="btn" id="go">أنشئ الخزينة</button>`);
    $("#go").onclick = async () => {
      const pw = $("#pw").value;
      if (pw.length < 8) { $("#err").textContent = "كلمة السر قصيرة — 8 أحرف على الأقل."; return; }
      if (pw !== $("#pw2").value) { $("#err").textContent = "التأكيد غير مطابق."; return; }
      $("#go").disabled = true; $("#err").textContent = "أولّد مفاتيح التشفير…";
      const salt = "khazina:v1:" + TOKEN;
      const bits = await pbkdf2Bits(pw, salt + ":data");
      KEY = await aesKey(bits);
      const authBits = await pbkdf2Bits(pw, salt + ":auth");
      const k0auth = [...new Uint8Array(authBits)].map((b) => b.toString(16).padStart(2, "0")).join("");
      try { await api("/setup", { method: "POST", body: { k0auth } }); }
      catch (e) { $("#err").textContent = "التهيئة مرفوضة — " + (e.error || e.status); $("#go").disabled = false; return; }
      await login(pw, salt, true);
    };
  }

  function viewLogin(msg = "") {
    lockShell("الخزينة <b>مقفلة</b>", `
      <p class="sub">أموالك مشفرة بمفتاح يُشتق من كلمة سرك في هذا المتصفح.<br>الخادم لا يرى مبلغاً ولا ملاحظة — فقط رموزاً عمياء.</p>
      <input id="pw" class="fld" type="password" placeholder="كلمة السر" autocomplete="current-password">
      <div class="err" id="err">${esc(msg)}</div>
      <button class="btn" id="go">افتح الخزينة</button>`);
    $("#pw").focus();
    const act = async () => {
      const pw = $("#pw").value;
      $("#go").disabled = true; $("#err").textContent = "أشتق المفاتيح…";
      const salt = "khazina:v1:" + TOKEN;
      await login(pw, salt, false).catch((e) => {
        $("#go").disabled = false;
        $("#err").textContent = e.error === "wrong_password" ? "كلمة السر غير صحيحة." : "تعذر الدخول — حاول لاحقاً.";
        if (e.error === "wrong_password") $("#pw").value = "";
      });
    };
    $("#go").onclick = act;
    $("#pw").onkeydown = (e) => { if (e.key === "Enter") act(); };
  }

  async function login(pw, salt, alreadyKeyed) {
    const authBits = await pbkdf2Bits(pw, salt + ":auth");
    const k0auth = [...new Uint8Array(authBits)].map((b) => b.toString(16).padStart(2, "0")).join("");
    const r = await api("/login", { method: "POST", body: { k0auth } }).catch(() => null);
    if (r) CSRF = r.csrf;
    if (!alreadyKeyed) KEY = await aesKey(await pbkdf2Bits(pw, salt + ":data"));
    await openLocalVault(pw, salt);
    pw = "";
    /* الفوري: المحلية أولاً — حتى دون شبكة يدخل التطبيق بكل بياناته */
    const cached = await loadLocal();
    if (cached) { renderApp(); netBanner(); }
    if (r) await enterApp(); else { ONLINE = navigator.onLine !== false; netBanner(); if (!cached) { toast("لا اتصال ولا نسخة محلية — أعد المحاولة عند العودة"); } }
    if (cached && r) sync();
  }

  /* ═══ التطبيق — السحابة مصدر الحقيقة وتُدمج فوق المحلية (بإسناد cid للمعلق المرفوع) ═══ */
  async function enterApp() {
    const me = await api("/me");
    CSRF = me.csrf;
    let server = [];
    try {
      const recs = await api("/recs");
      for (const row of recs.recs) {
        try { server.push({ id: row.id, ts: row.ts, ...(await decRec(row.iv, row.ct)) }); }
        catch { /* سجل بمفتاح قديم — يُتخطى بأمان */ }
      }
    } catch {}
    /* الدمج الذكي: السحابة أساس — والمعلق المحلي يُصالح بالـcid فيُبنى موقعه أو يُرفع إن لم يصل */
    const serverCids = new Set(server.map((x) => x.cid).filter(Boolean));
    const have = new Set(server.map((x) => x.id));
    const merged = [];
    for (const x of RECS) {
      if (x.cid && serverCids.has(x.cid)) {
        const s2 = server.find((y) => y.cid === x.cid);
        merged.push({ ...s2, cid: undefined }); /* وصل للسحابة — تبنَّ نسخة الخادم */
      } else if (!x.cid && have.has(x.id)) {
        merged.push(x);
      } else {
        merged.push(x); /* معلق لم يصل أو محلي جديد — يبقى ويُرفع */
      }
    }
    RECS = merged.concat(server.filter((y) => !y.cid && !have.has(y.id) && !merged.some((x) => x.id === y.id))).sort((a, b) => b.ts - a.ts);
    for (const x of RECS) {
      if (x.id && String(x.id).startsWith("local:") && x.cid && !QUEUE.some((q) => q.cid === x.cid) && !serverCids.has(x.cid))
        QUEUE.push({ t: "add", rec: { t: x.t, cur: x.cur, amt: x.amt, bucket: x.bucket, note: x.note, cid: x.cid }, cid: x.cid });
    }
    await saveLocal();
    await loadRates();
    renderApp();
    netBanner();
    if (QUEUE.length) sync();
  }

  function renderApp() {
    app.innerHTML = `
      <nav class="nav"><span class="brand">الخزينـة <b>الخاصة</b></span><span class="sp"></span>
        <button class="icon-btn" id="out">قفل</button></nav>
      <div class="wrap">
        <section class="sec"><div class="kick-row"><span>النظرة العامة · OVERVIEW</span><i></i></div>
          <div class="hero"><div class="lbl">الرصيد الكلي · TOTAL BALANCE</div>
            <div class="total num"><span class="cur">${CURS.DZD}</span> ${num(compute().balance)}</div>
            <div class="foot">دخل كلي <b class="num">${num(compute().totalIn)}</b> دج · مصروف كلي <b class="num">${num(compute().totalOut)}</b> دج · اليوم <b class="num">${num(compute().todayOut)}</b> دج</div>
            ${rateNote()}
          </div>
        </section>
        <section class="sec"><div class="kick-row"><span>قسمة كل دخل · THE SPLIT</span><i></i><b class="en">50 / 30 / 20</b></div>
          <div class="env-grid" id="envs"></div>
        </section>
        <section class="sec"><div class="kick-row"><span>حركة 30 يوماً · MONTH FLOW</span><i></i></div>
          <div class="chart-card"><div class="head"><b>الدخل مقابل المصروف</b>
            <span class="legend"><span><i style="background:var(--a)"></i>دخل</span><span><i style="background:#3a3a3f"></i>مصروف</span></span></div>
            <svg class="chart" id="chart" viewBox="0 0 1120 150" preserveAspectRatio="none"></svg>
          </div>
        </section>
        <section class="sec"><div class="kick-row"><span>آخر العمليات · RECENT</span><i></i></div>
          <div class="rows" id="ops"></div>
        </section>
        <div style="height:90px"></div>
      </div>
      <button class="fab" id="fab" title="إضافة عملية">+</button>`;
    $("#out").onclick = async () => { await api("/logout", { method: "POST" }); location.reload(); };
    $("#fab").onclick = openAdd;
    renderEnvs(); renderChart(); renderOps();
  }

  function renderEnvs() {
    const c = compute();
    $("#envs").innerHTML = BUCKETS.map((b) => {
      const e = c.envs[b.id], bal = e.income - e.spend;
      const pctLeft = e.income > 0 ? Math.max(0, Math.min(100, (bal / e.income) * 100)) : 100;
      return `<div class="env">
        <span class="pct num en">${b.pct}%</span>
        <div class="name">${b.ar}</div><div class="latin en">${b.en}</div>
        <div class="amt num">${num(bal)} <span style="font-size:14px;color:var(--dim)">${CURS.DZD}</span></div>
        <div class="eq">من دخل ${num(e.income)} دج</div>
        <div class="bar"><i style="width:${pctLeft}%"></i></div>
        <div class="spend">صُرف منها ${num(e.spend)} دج</div>
      </div>`;
    }).join("");
  }

  function renderChart() {
    const c = compute();
    const svg = $("#chart");
    const out = [];
    const now_ = new Date();
    let max = 1;
    const bars = [];
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now_); d.setDate(d.getDate() - i);
      const k = d.toISOString().slice(0, 10);
      const day = c.days[k] || { inc: 0, exp: 0 };
      bars.push(day); max = Math.max(max, day.inc, day.exp);
    }
    const W = 1120, BW = 14, GAP = (W - 30 * BW) / 31;
    bars.forEach((d, i) => {
      const x = 8 + i * (BW + GAP);
      const hi = Math.max(2, (d.inc / max) * 128), he = Math.max(2, (d.exp / max) * 128);
      out.push(`<rect x="${x}" y="${142 - hi}" width="${BW}" height="${hi}" rx="3" fill="var(--a)" opacity="${d.inc ? 0.95 : 0.15}"/>`);
      out.push(`<rect x="${x}" y="${142 - he}" width="${BW / 2}" height="${he}" rx="2" fill="#3a3a3f"/>`);
    });
    out.push(`<line x1="0" y1="142.5" x2="${W}" y2="142.5" stroke="var(--hair)" stroke-width="1"/>`);
    svg.innerHTML = out.join("");
  }

  function renderOps() {
    const box = $("#ops");
    if (!RECS.length) { box.innerHTML = `<div class="empty">لا عمليات بعد —<br>اضغط زر + وسجّل أول دخل، والخزينة تقسمه لك فوراً.</div>`; return; }
    box.innerHTML = RECS.slice(0, 10).map((r) => {
      const d = new Date(r.ts);
      const inc = r.t === "inc";
      return `<div class="row-op">
        <span class="ic ${inc ? "inc" : "exp"}">${inc ? "↓" : "↑"}</span>
        <span class="mid"><b>${inc ? "دخل مقسّم ‏50/30/20" : (BUCKETS.find((x) => x.id === r.bucket)?.ar || "مصروف")}</b>
          <span>${esc(r.note || "بدون ملاحظة")} · ${d.toLocaleDateString("ar-DZ")} ${d.toLocaleTimeString("ar-DZ", { hour: "2-digit", minute: "2-digit" })}</span></span>
        <span class="amt num ${inc ? "inc" : "exp"}">${inc ? "+" : "−"}${fmtAmt(r.amt, r.cur)}</span>
        <button class="del" data-del="${r.id}" title="حذف">✕</button>
      </div>`;
    }).join("");
    $$("[data-del]").forEach((btn) => {
      btn.onclick = async () => {
        if (!confirm("حذف هذه العملية نهائياً؟")) return;
        const delId = btn.dataset.del;
        const rec = RECS.find((x) => x.id === delId);
        RECS = RECS.filter((r) => r.id !== delId);
        await saveLocal();
        renderApp();
        toast("حُذفت ✓");
        if (ONLINE && KEY && rec && !rec.cid) {
          try { await api("/del", { method: "POST", body: { id: delId } }); }
          catch (e) { if (e.status !== 409 && e.status !== 404) QUEUE.push({ t: "del", id: delId }); }
        } else if (rec && !rec.cid) QUEUE.push({ t: "del", id: delId });
        netBanner();
      };
    });
  }

  /* ─── الإضافة — قسمة الدخل معاينة حية ─── */
  function openAdd() {
    const root = $("#modal-root");
    root.innerHTML = `<div class="sheet-wrap on"><div class="sheet-bd" id="bd"></div>
      <div class="sheet"><div class="grabber"></div>
      <h3 id="ttl">عملية جديدة</h3>
      <div class="tabs"><button id="t-inc" class="on">دخل ↓</button><button id="t-exp">مصروف ↑</button></div>
      <input id="amt" class="fld num" type="number" inputmode="decimal" step="0.01" min="0" placeholder="المبلغ">
      <select id="cur" class="fld">
        <option value="DZD">دينار جزائري · دج</option>
        <option value="USD">دولار · $</option>
        <option value="EUR">يورو · €</option>
      </select>
      <select id="bucket" class="fld" style="display:none">
        ${BUCKETS.map((b) => `<option value="${b.id}">${b.ar} (${b.pct}%)</option>`).join("")}
      </select>
      <input id="note" class="fld" placeholder="ملاحظة (اختياري)">
      <div class="split-preview" id="pv" style="display:none"></div>
      <div class="err" id="err"></div>
      <button class="btn" id="save">حفظ مشفراً ✓</button></div></div>`;
    let mode = "inc";
    const close = () => { root.innerHTML = ""; };
    $("#bd").onclick = close;
    const setMode = (m) => {
      mode = m;
      $("#t-inc").classList.toggle("on", m === "inc");
      $("#t-exp").classList.toggle("on", m === "exp");
      $("#bucket").style.display = m === "exp" ? "block" : "none";
      $("#ttl").textContent = m === "inc" ? "دخل جديد — يُقسم فوراً" : "مصروف — من أي ظرف؟";
      pv();
    };
    $("#t-inc").onclick = () => setMode("inc");
    $("#t-exp").onclick = () => setMode("exp");
    const pv = () => {
      const a = parseFloat($("#amt").value);
      const pvBox = $("#pv");
      if (!(a > 0) || mode !== "inc") { pvBox.style.display = "none"; return; }
      const dzd = toDZD(a, $("#cur").value);
      pvBox.style.display = "block";
      pvBox.innerHTML = `<div style="font-size:11px;color:var(--dim);margin-bottom:6px">قسمة فورية عند الحفظ:</div>` +
        BUCKETS.map((b) => `<div class="li"><span>${b.ar} <span class="pc num en">${b.pct}%</span></span><b class="num">${num(dzd * b.pct / 100)} دج</b></div>`).join("");
    };
    ["#amt", "#cur"].forEach((s) => { $(s).oninput = pv; $(s).onchange = pv; });
    $("#save").onclick = async () => {
      const a = parseFloat($("#amt").value);
      if (!(a > 0)) { $("#err").textContent = "المبلغ غير صحيح."; return; }
      const rec = {
        t: mode, cur: $("#cur").value, amt: a,
        bucket: mode === "inc" ? "split" : $("#bucket").value,
        note: $("#note").value.trim().slice(0, 120),
      };
      const cid = hex2(12);
      rec.cid = cid;
      RECS = [{ id: "local:" + cid, ts: Date.now(), ...rec }, ...RECS];
      await saveLocal();
      close();
      toast(mode === "inc" ? "دخل سُجّل وقُسم ✓" : "مصروف سُجّل ✓");
      renderApp();
      if (ONLINE && KEY) {
        try {
          const { iv, ct } = await encRec(rec);
          const r = await api("/rec", { method: "POST", body: { iv, ct, cid } });
          const rec2 = RECS.find((x) => x.cid === cid);
          if (rec2) { rec2.id = r.id; rec2.ts = r.ts; delete rec2.cid; }
          await saveLocal();
          await loadRates();
          renderApp();
        } catch (e) {
          if (e.status === 409 || e.status === 404) { /* مكرر/مفقود — المحلي يكفي */ }
          else QUEUE.push({ t: "add", rec, cid });
        }
      } else QUEUE.push({ t: "add", rec, cid });
      netBanner();
    };
    setMode("inc");
    $("#amt").focus();
  }

  /* ─── البداية ─── */
  (async () => {
    await idb.open();
    try {
      const st = await api("/state");
      if (st.authed) { try { const me = await api("/me"); CSRF = me.csrf; await enterApp(); return; } catch {} }
      if (!st.has_verifier) viewSetup(); else viewLogin();
    } catch { viewLogin("الرابط أو الاتصال غير متاح."); }
  })();
})();
