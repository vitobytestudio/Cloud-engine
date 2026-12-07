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

  /* ─── اللغة: زر واحد يبدّل الواجهة كلها بين العربية والإنجليزية — بلا أي خليط ─── */
  let LANG = "ar";
  try { LANG = localStorage.getItem("kz_lang") === "en" ? "en" : "ar"; } catch {}
  const STR = {
    ar: {
      brand: "الخزينـة <b>الخاصة</b>", locked: "الخزينة <b>مقفلة</b>",
      setup_sub: "أول مرة هنا — أنشئ كلمة سرك السرية.<br>مفتاح تشفير أموالك يُولَّد منها في متصفحك ولا يغادره أبداً — لا يمكن استعادتها إن نسيتها.",
      pw_ph: "كلمة السر (8 أحرف على الأقل)", pw2_ph: "أعدها للتأكيد", create_btn: "أنشئ الخزينة",
      err_short: "كلمة السر قصيرة — 8 أحرف على الأقل.", err_mismatch: "التأكيد غير مطابق.",
      gen_keys: "أولّد مفاتيح التشفير…", setup_rejected: "التهيئة مرفوضة — ",
      login_sub: "أموالك مشفرة بمفتاح يُشتق من كلمة سرك في هذا المتصفح.<br>الخادم لا يرى مبلغاً ولا ملاحظة — فقط رموزاً عمياء.",
      login_pw_ph: "كلمة السر", open_btn: "افتح الخزينة", derive_keys: "أشتق المفاتيح…",
      wrong_pw: "كلمة السر غير صحيحة.", login_fail: "تعذر الدخول — حاول لاحقاً.", err_link: "الرابط أو الاتصال غير متاح.",
      nav_lock: "قفل", tab_home: "نظرة عامة", tab_reports: "التقارير", tab_ops: "السجل", fab_title: "إضافة عملية",
      k_overview: "النظرة العامة", k_split: "قسمة كل دخل", k_emergency: "الاحتياطي", badge3: "3 أشهر",
      lbl_balance: "الرصيد الكلي", f_totalin: "دخل كلي", f_totalout: "مصروف كلي", f_today: "اليوم",
      em_ok: "احتياطيك يغطي هدف الأشهر الثلاثة ✓", em_build: "ما زال الاحتياطي يُبنى — هرّ به كل شهر",
      legend_done: "مُحقق", em_current: "الاحتياطي الحالي (رصيد الادخار)", em_target: "الهدف",
      em_surplus: "فائض مريح", em_short: "ينقصك",
      em_note3: "متوسط مصروف آخر 3 أشهر", em_note_n: "متوسط مصروف {n} أشهر مكتملة",
      em_note_one: "شهر واحد فقط بعد — التقدير مؤقت ويتحسن كل شهر", em_formula: "الهدف = المتوسط × 3",
      k_flow: "حركة 30 يوماً", chart_head: "الدخل مقابل المصروف", lg_in: "دخل", lg_out: "مصروف",
      k_recent: "آخر العمليات", btn_all: "كل العمليات والسجل الكامل ←",
      empty_ops: "لا عمليات بعد —<br>اضغط زر + وسجّل أول دخل، والخزينة تقسمه لك فوراً.",
      inc_split: "دخل مقسّم ‏50/30/20", bk_generic: "مصروف", no_note: "بدون ملاحظة", del_title: "حذف",
      env_from: "من دخل", env_spend: "صُرف منها",
      k_reports: "التقارير الشهرية", m_prev_t: "الشهر السابق", m_next_t: "الشهر التالي",
      sum_in: "دخل الشهر", sum_out: "مصروف الشهر", sum_net: "صافي الشهر",
      k_vs: "مقارنة بالشهر السابق", dl_in: "الدخل", dl_out: "المصروف", dl_net: "الصافي",
      k_envdist: "توزيع الشهر على الأظرف", th_env: "الظرف", th_min: "دخل الشهر", th_mout: "صرف الشهر", th_left: "المتبقي",
      k_top: "أكبر مصاريف الشهر", empty_exp: "لا مصاريف في هذا الشهر", k_daily: "حركة الشهر يوماً بيوم",
      empty_month: "لا بيانات في {m} بعد",
      k_all: "السجل الكامل", q_ph: "ابحث في الملاحظات والمبالغ…", f_all: "الكل", f_inc: "الدخل فقط", f_exp: "المصاريف فقط",
      empty_results: "لا نتائج مطابقة",
      add_ttl: "عملية جديدة", t_inc: "دخل ↓", t_exp: "مصروف ↑", amt_ph: "المبلغ",
      cur_dzd: "دينار جزائري · دج", cur_usd: "دولار · $", cur_eur: "يورو · €",
      note_ph: "ملاحظة (اختياري)", save_btn: "حفظ مشفراً ✓",
      ttl_inc: "دخل جديد — يُقسم فوراً", ttl_exp: "مصروف — من أي ظرف؟",
      pv_head: "قسمة فورية عند الحفظ:", err_amt: "المبلغ غير صحيح.",
      toast_inc: "دخل سُجّل وقُسم ✓", toast_exp: "مصروف سُجّل ✓",
      toast_del: "حُذفت ✓", toast_sync: "مُزامن مع السحابة ✓",
      toast_netfail: "تعذر الوصول للسحابة — أعد المحاولة", toast_offline: "لا اتصال ولا نسخة محلية — أعد المحاولة عند العودة",
      banner_off: "أنت أوفلاين — كل شيء يعمل ويُحفظ محلياً ✓ وسيُرفع للسحابة تلقائياً عند العودة",
      banner_q: "يعود الاتصال — تُرفع {n} عملية معلقة إلى السحابة…",
      confirm_del: "حذف هذه العملية نهائياً؟",
      fx_none: "أسعار الصرف غير متاحة الآن — تُعرض المجاميع بالعملات الأصلية فقط.",
      fx_stale: "تُعرض بآخر سعر رسمي معروف (قديم قليلاً) — عُد لاحقاً للسعر الحي.",
      fx_live: "أسعار الصرف الرسمية الحية — آخر تحديث", fx_at: "· EUR={e} دج · USD={u} دج",
    },
    en: {
      brand: "KHAZINA <b>Private</b>", locked: "Vault <b>Locked</b>",
      setup_sub: "First time here — create your secret password.<br>The encryption key for your money is derived from it in your browser and never leaves — it cannot be recovered if lost.",
      pw_ph: "Password (at least 8 characters)", pw2_ph: "Repeat to confirm", create_btn: "Create Vault",
      err_short: "Password too short — at least 8 characters.", err_mismatch: "Confirmation doesn't match.",
      gen_keys: "Generating encryption keys…", setup_rejected: "Setup rejected — ",
      login_sub: "Your money is encrypted with a key derived from your password in this browser.<br>The server sees no amounts, no notes — only blind tokens.",
      login_pw_ph: "Password", open_btn: "Open Vault", derive_keys: "Deriving keys…",
      wrong_pw: "Incorrect password.", login_fail: "Couldn't sign in — try again later.", err_link: "Link or connection unavailable.",
      nav_lock: "Lock", tab_home: "Overview", tab_reports: "Reports", tab_ops: "History", fab_title: "Add entry",
      k_overview: "Overview", k_split: "The Split", k_emergency: "Emergency Fund", badge3: "3 MONTHS",
      lbl_balance: "Total Balance", f_totalin: "Total income", f_totalout: "Total spent", f_today: "Today",
      em_ok: "Your fund covers the 3-month goal ✓", em_build: "Your fund is still building — feed it monthly",
      legend_done: "achieved", em_current: "Current fund (savings balance)", em_target: "Target",
      em_surplus: "comfortable surplus", em_short: "you need",
      em_note3: "avg spending of last 3 months", em_note_n: "avg spending of {n} completed months",
      em_note_one: "Only one month so far — the estimate improves every month", em_formula: "Target = average × 3",
      k_flow: "30-day flow", chart_head: "Income vs Spending", lg_in: "Income", lg_out: "Spent",
      k_recent: "Recent", btn_all: "All entries & full history →",
      empty_ops: "No entries yet —<br>tap + to record your first income and the vault splits it instantly.",
      inc_split: "Split income 50/30/20", bk_generic: "Spending", no_note: "No note", del_title: "Delete",
      env_from: "from income", env_spend: "spent",
      k_reports: "Monthly Reports", m_prev_t: "Previous month", m_next_t: "Next month",
      sum_in: "Month income", sum_out: "Month spending", sum_net: "Month net",
      k_vs: "vs previous month", dl_in: "Income", dl_out: "Spending", dl_net: "Net",
      k_envdist: "Month across envelopes", th_env: "Envelope", th_min: "Income", th_mout: "Spent", th_left: "Left",
      k_top: "Biggest expenses", empty_exp: "No spending this month", k_daily: "Daily flow of the month",
      empty_month: "No data in {m} yet",
      k_all: "All operations", q_ph: "Search notes & amounts…", f_all: "All", f_inc: "Income only", f_exp: "Expenses only",
      empty_results: "No matching results",
      add_ttl: "New entry", t_inc: "Income ↓", t_exp: "Expense ↑", amt_ph: "Amount",
      cur_dzd: "Algerian Dinar · DA", cur_usd: "US Dollar · $", cur_eur: "Euro · €",
      note_ph: "Note (optional)", save_btn: "Save encrypted ✓",
      ttl_inc: "New income — split instantly", ttl_exp: "Expense — from which envelope?",
      pv_head: "Instant split on save:", err_amt: "Invalid amount.",
      toast_inc: "Income recorded & split ✓", toast_exp: "Expense recorded ✓",
      toast_del: "Deleted ✓", toast_sync: "Synced with cloud ✓",
      toast_netfail: "Couldn't reach the cloud — try again", toast_offline: "No connection and no local copy — retry when back",
      banner_off: "You're offline — everything works and saves locally ✓, uploads automatically when you're back",
      banner_q: "Connection back — uploading {n} pending entries to the cloud…",
      confirm_del: "Delete this entry permanently?",
      fx_none: "Exchange rates unavailable — totals shown in original currencies.",
      fx_stale: "Shown at the last known official rate (slightly stale) — come back later for live rates.",
      fx_live: "Live official rates — updated", fx_at: " · EUR={e} DA · USD={u} DA",
    },
  };
  const tr = (k) => (STR[LANG] && STR[LANG][k]) || STR.ar[k] || k;
  const LO = () => (LANG === "ar" ? "ar-DZ" : "en-GB");
  const curSym = (c) => (LANG === "ar" ? { DZD: "دج", USD: "$", EUR: "€" } : { DZD: "DA", USD: "$", EUR: "€" })[c] || c;
  const bn = (b) => (LANG === "ar" ? b.ar : b.en);
  const bkName = (id) => { const b = BUCKETS.find((x) => x.id === id); return b ? bn(b) : tr("bk_generic"); };
  const MN = () => (LANG === "ar"
    ? ["يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"]
    : ["January","February","March","April","May","June","July","August","September","October","November","December"]);
  function setDir() {
    document.documentElement.dir = LANG === "ar" ? "rtl" : "ltr";
    document.documentElement.lang = LANG;
    document.title = LANG === "ar" ? "الخزينة الخاصة" : "KHAZINA — Private Vault";
  }
  setDir();
  let GATE = "setup";
  const langBtn = (id) => `<button class="icon-btn lang-btn" id="${id}" title="العربية / English">${LANG === "ar" ? "EN" : "ع"}</button>`;
  function switchLang() {
    LANG = LANG === "ar" ? "en" : "ar";
    try { localStorage.setItem("kz_lang", LANG); } catch {}
    setDir();
  }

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
      b.textContent = tr("banner_off");
    } else if (QUEUE.length) {
      b.style.display = "block";
      b.style.background = "#0c1a12"; b.style.color = "#3ddc97"; b.style.borderBottom = "1px solid rgba(61,220,151,.25)";
      b.textContent = tr("banner_q").replace("{n}", QUEUE.length);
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
    if (allOk && !QUEUE.length) { toast(tr("toast_sync")); await loadRates(); renderApp(); }
    else netBanner();
    if (QUEUE.length) setTimeout(sync, 8000);
  }

  /* ─── الحالة ─── */
  let KEY = null, CSRF = "", RECS = [], RATE = null;
  const BUCKETS = [
    { id: "marketing", ar: "التسويق والمشاريع", en: "Marketing & Projects", pct: 50 },
    { id: "invest", ar: "الادخار والاستثمار", en: "Savings & Invest", pct: 30 },
    { id: "personal", ar: "المصروف الشخصي", en: "Personal", pct: 20 },
  ];
  const fmtAmt = (amt, cur) => `${num(amt)} ${curSym(cur)}`;

  /* ─── الصفحات والشهور ─── */
  let PAGE = "home";
  let RPT = new Date().toISOString().slice(0, 7);
  let OPS_Q = "", OPS_F = "all";
  const curMonth = () => new Date().toISOString().slice(0, 7);
  const monthName = (m) => { const [y, mm] = m.split("-").map(Number); return MN()[mm - 1] + " " + y; };
  const shiftMonth = (m, d) => { const [y, mm] = m.split("-").map(Number); const dt = new Date(y, mm - 1 + d, 1); return dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0"); };

  function monthStats(m) {
    const st = { in: 0, out: 0, envs: Object.fromEntries(BUCKETS.map((b) => [b.id, { income: 0, spend: 0 }])), days: {}, tops: [] };
    for (const r of RECS) {
      const dk = new Date(r.ts).toISOString().slice(0, 7);
      if (dk !== m) continue;
      const c = toDZD(r.amt, r.cur);
      const dayK = new Date(r.ts).toISOString().slice(0, 10);
      (st.days[dayK] ??= { inc: 0, exp: 0 });
      if (r.t === "inc") {
        st.in += c; st.days[dayK].inc += c;
        if (r.bucket === "split") { for (const b of BUCKETS) st.envs[b.id].income += c * b.pct / 100; }
        else if (st.envs[r.bucket]) st.envs[r.bucket].income += c;
      } else {
        st.out += c; st.days[dayK].exp += c;
        if (st.envs[r.bucket]) st.envs[r.bucket].spend += c;
        st.tops.push({ amt: c, note: r.note, ts: r.ts, bucket: r.bucket });
      }
    }
    st.tops.sort((a, b) => b.amt - a.amt);
    return st;
  }

  /* ─── الاحتياطي: يجب أن يغطي 3 أشهر من متوسط المصروف ─── */
  function emergencyStats() {
    const nowM = curMonth();
    let sum = 0, cnt = 0;
    for (let i = 1; i <= 3; i++) {
      const s = monthStats(shiftMonth(nowM, -i));
      if (s.out > 0) { sum += s.out; cnt++; }
    }
    let avg, note;
    if (cnt > 0) { avg = sum / cnt; note = cnt === 3 ? tr("em_note3") : tr("em_note_n").replace("{n}", cnt); }
    else { avg = monthStats(nowM).out; note = tr("em_note_one"); }
    const target = avg * 3;
    const c = compute();
    const saved = c.envs.invest.income - c.envs.invest.spend; /* رصيد ظرف الادخار هو الاحتياطي */
    const pct = target > 0 ? Math.max(0, Math.min(100, (saved / target) * 100)) : (saved > 0 ? 100 : 0);
    const diff = saved - target;
    return { target, saved, pct, diff, note };
  }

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
    if (!RATE) return `<div class="fx-note warn">${tr("fx_none")}</div>`;
    if (RATE.stale) return `<div class="fx-note warn">${tr("fx_stale")}</div>`;
    const d = new Date(RATE.fetched_at);
    const when = `${d.toLocaleDateString(LO())} ${d.toLocaleTimeString(LO(), { hour: "2-digit", minute: "2-digit" })}`;
    return `<div class="fx-note">${tr("fx_live")} ${when} ${tr("fx_at").replace("{e}", num(RATE.rates.DZD)).replace("{u}", num(RATE.rates.DZD / RATE.rates.USD))}</div>`;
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
      ${langBtn("glang")}
      <h1>${title}</h1>${inner}</div></div>`;
    $("#glang").onclick = () => { switchLang(); if (GATE === "setup") viewSetup(); else viewLogin(); };
  }

  function viewSetup() {
    GATE = "setup";
    lockShell(tr("brand"), `
      <p class="sub">${tr("setup_sub")}</p>
      <input id="pw" class="fld" type="password" placeholder="${tr("pw_ph")}" autocomplete="new-password">
      <input id="pw2" class="fld" type="password" placeholder="${tr("pw2_ph")}" autocomplete="new-password">
      <div class="err" id="err"></div>
      <button class="btn" id="go">${tr("create_btn")}</button>`);
    $("#go").onclick = async () => {
      const pw = $("#pw").value;
      if (pw.length < 8) { $("#err").textContent = tr("err_short"); return; }
      if (pw !== $("#pw2").value) { $("#err").textContent = tr("err_mismatch"); return; }
      $("#go").disabled = true; $("#err").textContent = tr("gen_keys");
      const salt = "khazina:v1:" + TOKEN;
      const bits = await pbkdf2Bits(pw, salt + ":data");
      KEY = await aesKey(bits);
      const authBits = await pbkdf2Bits(pw, salt + ":auth");
      const k0auth = [...new Uint8Array(authBits)].map((b) => b.toString(16).padStart(2, "0")).join("");
      try { await api("/setup", { method: "POST", body: { k0auth } }); }
      catch (e) { $("#err").textContent = tr("setup_rejected") + (e.error || e.status); $("#go").disabled = false; return; }
      await login(pw, salt, true);
    };
  }

  function viewLogin(msg = "") {
    GATE = "login";
    lockShell(tr("locked"), `
      <p class="sub">${tr("login_sub")}</p>
      <input id="pw" class="fld" type="password" placeholder="${tr("login_pw_ph")}" autocomplete="current-password">
      <div class="err" id="err">${esc(msg)}</div>
      <button class="btn" id="go">${tr("open_btn")}</button>`);
    $("#pw").focus();
    const act = async () => {
      const pw = $("#pw").value;
      $("#go").disabled = true; $("#err").textContent = tr("derive_keys");
      const salt = "khazina:v1:" + TOKEN;
      await login(pw, salt, false).catch((e) => {
        $("#go").disabled = false;
        $("#err").textContent = e.error === "wrong_password" ? tr("wrong_pw") : tr("login_fail");
        if (e.error === "wrong_password") $("#pw").value = "";
      });
    };
    $("#go").onclick = act;
    $("#pw").onkeydown = (e) => { if (e.key === "Enter") act(); };
  }

  async function login(pw, salt, alreadyKeyed) {
    const authBits = await pbkdf2Bits(pw, salt + ":auth");
    const k0auth = [...new Uint8Array(authBits)].map((b) => b.toString(16).padStart(2, "0")).join("");
    let r = null, netFail = false;
    try { r = await api("/login", { method: "POST", body: { k0auth } }); }
    catch (e) { if (e && e.status === 401) throw e; netFail = true; } /* كلمة السر الخاطئة تعرض رسالتها الأصلية */
    if (r && r.csrf) CSRF = r.csrf;
    if (!alreadyKeyed) KEY = await aesKey(await pbkdf2Bits(pw, salt + ":data"));
    await openLocalVault(pw, salt);
    pw = "";
    /* الفوري: المحلية أولاً — حتى دون شبكة يدخل التطبيق بكل بياناته */
    const cached = await loadLocal();
    if (cached) { renderApp(); netBanner(); }
    if (r) await enterApp();
    else {
      ONLINE = navigator.onLine !== false; netBanner();
      if (!cached) toast(netFail ? tr("toast_netfail") : tr("toast_offline"));
    }
    if (cached && r) sync();
  }

  /* ═══ التطبيق — السحابة مصدر الحقيقة وتُدمج فوق المحلية (بإسناد cid للمعلق المرفوع) ═══ */
  async function enterApp() {
    const me = await api("/me");
    CSRF = me.csrf;
    let server = [];
    window.__kz.recErr = ""; window.__kz.decFail = 0; window.__kz.rows = 0;
    try {
      const recs = await api("/recs");
      window.__kz.rows = recs.recs ? recs.recs.length : -1;
      for (const row of recs.recs) {
        try { server.push({ id: row.id, ts: row.ts, ...(await decRec(row.iv, row.ct)) }); }
        catch { window.__kz.decFail++; /* سجل بمفتاح قديم — يُتخطى بأمان */ }
      }
    } catch (e) { window.__kz.recErr = String((e && e.status) || e).slice(0, 60); }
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
    /* صفوف الخادم كلها تدخل الخزنة — تُستبعد فقط المكررة بالمُدمج المحلي */
    RECS = merged.concat(server.filter((y) => !merged.some((x) => x.id === y.id))).sort((a, b) => b.ts - a.ts);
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

  const ICONS = {
    home: '<svg viewBox="0 0 24 24"><path d="M3 10.5 12 3l9 7.5V21h-6v-6h-6v6H3z"/></svg>',
    reports: '<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
    ops: '<svg viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></svg>',
  };
  function renderApp() {
    GATE = "app";
    app.innerHTML = `
      <nav class="nav"><span class="brand">${tr("brand")}</span><span class="sp"></span>
        ${langBtn("lang")}
        <button class="icon-btn" id="out">${tr("nav_lock")}</button></nav>
      <div class="wrap" id="pagebox"></div>
      <div style="height:110px"></div>
      <button class="fab" id="fab" title="${tr("fab_title")}">+</button>
      <nav class="tabbar">
        <button data-page="home" class="on">${ICONS.home}<span>${tr("tab_home")}</span></button>
        <button data-page="reports">${ICONS.reports}<span>${tr("tab_reports")}</span></button>
        <button data-page="ops">${ICONS.ops}<span>${tr("tab_ops")}</span></button>
      </nav>`;
    $("#out").onclick = async () => { await api("/logout", { method: "POST" }); location.reload(); };
    $("#lang").onclick = () => { switchLang(); renderApp(); };
    $("#fab").onclick = openAdd;
    $$(".tabbar button").forEach((b) => { b.onclick = () => go(b.dataset.page); });
    go(PAGE || "home"); /* أقم على الصفحة الحالية — الإضافة لا تطردك للرئيسية */
  }
  function go(p) {
    PAGE = p;
    renderPage();
    window.scrollTo({ top: 0 });
  }
  function renderPage() {
    const box = $("#pagebox");
    $$(".tabbar button").forEach((b) => b.classList.toggle("on", b.dataset.page === PAGE));
    if (PAGE === "home") renderHome(box);
    else if (PAGE === "reports") renderReports(box);
    else renderOpsPage(box);
  }

  /* ═══ صفحة النظرة العامة ═══ */
  function renderHome(box) {
    const c = compute();
    const em = emergencyStats();
    const DA = curSym("DZD");
    box.innerHTML = `
      <section class="sec"><div class="kick-row"><span>${tr("k_overview")}</span><i></i></div>
        <div class="hero"><div class="lbl">${tr("lbl_balance")}</div>
          <div class="total num"><span class="cur">${DA}</span> ${num(c.balance)}</div>
          <div class="foot">${tr("f_totalin")} <b class="num">${num(c.totalIn)}</b> ${DA} · ${tr("f_totalout")} <b class="num">${num(c.totalOut)}</b> ${DA} · ${tr("f_today")} <b class="num">${num(c.todayOut)}</b> ${DA}</div>
          ${rateNote()}
        </div>
      </section>
      <section class="sec"><div class="kick-row"><span>${tr("k_split")}</span><i></i><b class="en">50 / 30 / 20</b></div>
        <div class="env-grid" id="envs"></div>
      </section>
      <section class="sec"><div class="kick-row"><span>${tr("k_emergency")}</span><i></i><b class="en">${tr("badge3")}</b></div>
        <div class="chart-card"><div class="head"><b>${em.diff >= 0 ? tr("em_ok") : tr("em_build")}</b>
          <span class="legend"><span><i style="background:var(--a)"></i>${tr("legend_done")} ${Math.round(em.pct)}%</span></span></div>
          <div class="bar" style="height:9px;margin:4px 0 14px"><i style="width:${em.pct}%"></i></div>
          <div class="foot" style="color:var(--mut);font-size:12.5px">
            ${tr("em_current")} <b class="num">${num(em.saved)}</b> ${DA} · ${tr("em_target")} <b class="num">${num(em.target)}</b> ${DA}
            ${em.diff >= 0 ? `· ${tr("em_surplus")} <b class="num" style="color:#3ddc97">+${num(em.diff)}</b> ${DA}` : `· ${tr("em_short")} <b class="num" style="color:#ff6b6b">${num(-em.diff)}</b> ${DA}`}
            <br><span style="color:var(--dim)">${em.note} — ${tr("em_formula")}</span>
          </div>
        </div>
      </section>
      <section class="sec"><div class="kick-row"><span>${tr("k_flow")}</span><i></i></div>
        <div class="chart-card"><div class="head"><b>${tr("chart_head")}</b>
          <span class="legend"><span><i style="background:var(--a)"></i>${tr("lg_in")}</span><span><i style="background:#3a3a3f"></i>${tr("lg_out")}</span></span></div>
          <svg class="chart" id="chart" viewBox="0 0 1120 150" preserveAspectRatio="none"></svg>
        </div>
      </section>
      <section class="sec"><div class="kick-row"><span>${tr("k_recent")}</span><i></i></div>
        <div class="rows" id="ops"></div>
        <button class="more-btn" id="more">${tr("btn_all")}</button>
      </section>`;
    $("#more").onclick = () => go("ops");
    renderEnvs(); renderChart(); renderOps();
  }

  function renderEnvs() {
    const c = compute();
    $("#envs").innerHTML = BUCKETS.map((b) => {
      const e = c.envs[b.id], bal = e.income - e.spend;
      const pctLeft = e.income > 0 ? Math.max(0, Math.min(100, (bal / e.income) * 100)) : 100;
      return `<div class="env">
        <span class="pct num en">${b.pct}%</span>
        <div class="name">${bn(b)}</div>
        <div class="amt num">${num(bal)} <span style="font-size:14px;color:var(--dim)">${curSym("DZD")}</span></div>
        <div class="eq">${tr("env_from")} ${num(e.income)} ${curSym("DZD")}</div>
        <div class="bar"><i style="width:${pctLeft}%"></i></div>
        <div class="spend">${tr("env_spend")} ${num(e.spend)} ${curSym("DZD")}</div>
      </div>`;
    }).join("");
  }

  function drawBars(svg, bars, labels) {
    const out = [];
    let max = 1;
    for (const d of bars) max = Math.max(max, d.inc, d.exp);
    const W = 1120, BW = Math.max(6, Math.min(14, (W - 40) / bars.length - 6));
    const GAP = (W - 16 - bars.length * BW) / (bars.length + 1);
    bars.forEach((d, i) => {
      const x = 8 + i * (BW + GAP);
      const hi = Math.max(2, (d.inc / max) * 128), he = Math.max(2, (d.exp / max) * 128);
      out.push(`<rect x="${x}" y="${142 - hi}" width="${BW}" height="${hi}" rx="3" fill="var(--a)" opacity="${d.inc ? 0.95 : 0.15}"><title>${tr("lg_in")} ${num(d.inc)} ${curSym("DZD")}</title></rect>`);
      out.push(`<rect x="${x}" y="${142 - he}" width="${BW / 2}" height="${he}" rx="2" fill="#3a3a3f"><title>${tr("lg_out")} ${num(d.exp)} ${curSym("DZD")}</title></rect>`);
      if (labels && labels[i]) out.push(`<text x="${x + BW / 2}" y="149" font-size="8" fill="#6e6e74" text-anchor="middle">${labels[i]}</text>`);
    });
    out.push(`<line x1="0" y1="142.5" x2="${W}" y2="142.5" stroke="var(--hair)" stroke-width="1"/>`);
    svg.innerHTML = out.join("");
  }
  function renderChart() {
    const c = compute();
    const svg = $("#chart");
    if (!svg) return;
    const bars = [];
    const now_ = new Date();
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now_); d.setDate(d.getDate() - i);
      const k = d.toISOString().slice(0, 10);
      bars.push(c.days[k] || { inc: 0, exp: 0 });
    }
    drawBars(svg, bars);
  }

  function renderOps() {
    const box = $("#ops");
    if (!RECS.length) { box.innerHTML = `<div class="empty">${tr("empty_ops")}</div>`; return; }
    box.innerHTML = RECS.slice(0, 5).map((r) => {
      const d = new Date(r.ts);
      const inc = r.t === "inc";
      return `<div class="row-op">
        <span class="ic ${inc ? "inc" : "exp"}">${inc ? "↓" : "↑"}</span>
        <span class="mid"><b>${inc ? tr("inc_split") : bkName(r.bucket)}</b>
          <span>${esc(r.note || tr("no_note"))} · ${d.toLocaleDateString(LO())} ${d.toLocaleTimeString(LO(), { hour: "2-digit", minute: "2-digit" })}</span></span>
        <span class="amt num ${inc ? "inc" : "exp"}">${inc ? "+" : "−"}${fmtAmt(r.amt, r.cur)}</span>
        <button class="del" data-del="${r.id}" title="${tr("del_title")}">✕</button>
      </div>`;
    }).join("");
    wireDel();
  }

  function wireDel() {
    $$("[data-del]").forEach((btn) => {
      btn.onclick = async () => {
        if (!confirm(tr("confirm_del"))) return;
        const delId = btn.dataset.del;
        const rec = RECS.find((x) => x.id === delId);
        RECS = RECS.filter((r) => r.id !== delId);
        await saveLocal();
        renderPage();
        toast(tr("toast_del"));
        if (ONLINE && KEY && rec && !rec.cid) {
          try { await api("/del", { method: "POST", body: { id: delId } }); }
          catch (e) { if (e.status !== 409 && e.status !== 404) QUEUE.push({ t: "del", id: delId }); }
        } else if (rec && !rec.cid) QUEUE.push({ t: "del", id: delId });
        netBanner();
      };
    });
  }

  /* ═══ صفحة التقارير الشهرية ═══ */
  function renderReports(box) {
    const m = RPT, prev = shiftMonth(m, -1);
    const st = monthStats(m), pv = monthStats(prev);
    const net = st.in - st.out, pnet = pv.in - pv.out;
    const dl = (cur, old_) => old_ > 0 ? ((cur - old_) / old_ * 100) : null;
    const di = dl(st.in, pv.in), dOut = dl(st.out, pv.out), dNet = dl(net, pnet);
    const arrow = (x) => x === null ? "—" : (x >= 0 ? `▲ +${Math.round(x)}%` : `▼ ${Math.round(x)}%`);
    const isFuture = m > curMonth();
    const [yy_, mm_] = m.split("-").map(Number);
    const daysN = new Date(yy_, mm_, 0).getDate();
    const DA = curSym("DZD");
    box.innerHTML = `
      <section class="sec"><div class="kick-row"><span>${tr("k_reports")}</span><i></i></div>
        <div class="mnav">
          <button id="m-prev" title="${tr("m_prev_t")}">‹</button>
          <b>${monthName(m)}</b>
          <button id="m-next" title="${tr("m_next_t")}" ${m >= curMonth() ? "disabled" : ""}>›</button>
        </div>
        <div class="sum3">
          <div class="sc a"><div class="l">${tr("sum_in")}</div><div class="v num">${num(st.in)} ${DA}</div></div>
          <div class="sc n"><div class="l">${tr("sum_out")}</div><div class="v num">${num(st.out)} ${DA}</div></div>
          <div class="sc"><div class="l">${tr("sum_net")}</div><div class="v num" style="color:${net >= 0 ? "var(--a)" : "#ff6b6b"}">${num(net)} ${DA}</div></div>
        </div>
        <div class="kick-row"><span>${tr("k_vs")} · ${monthName(prev)}</span><i></i></div>
        <div class="chart-card" style="margin-bottom:26px">
          <div class="dl"><span class="k">${tr("dl_in")}</span><span class="${di === null ? "" : di >= 0 ? "up" : "dn"}">${arrow(di)}</span></div>
          <div class="dl"><span class="k">${tr("dl_out")}</span><span class="${dOut === null ? "" : dOut >= 0 ? "dn" : "up"}">${arrow(dOut)}</span></div>
          <div class="dl"><span class="k">${tr("dl_net")}</span><span class="${dNet === null ? "" : dNet >= 0 ? "up" : "dn"}">${arrow(dNet)}</span></div>
        </div>
        <div class="kick-row"><span>${tr("k_envdist")} · ${monthName(m)}</span><i></i></div>
        <div class="env-tbl chart-card" style="padding:6px 16px 2px">
          <div class="et head"><span>${tr("th_env")}</span><span>${tr("th_min")}</span><span>${tr("th_mout")}</span><span class="hide-m">${tr("th_left")}</span></div>
          ${BUCKETS.map((b) => {
            const e = st.envs[b.id], bal = e.income - e.spend;
            return `<div class="et"><b>${bn(b)} <span class="num" style="color:var(--dim);font-size:11px">${b.pct}%</span></b>
              <span class="c num">${num(e.income)}</span><span class="c num">${num(e.spend)}</span>
              <span class="hide-m num" style="color:${bal >= 0 ? "var(--a)" : "#ff6b6b"}">${num(bal)}</span></div>`;
          }).join("")}
        </div>
        <div class="kick-row" style="margin-top:26px"><span>${tr("k_top")}</span><i></i></div>
        <div class="rows">${st.tops.length ? st.tops.slice(0, 5).map((t, i) => `
          <div class="row-op"><span class="ic exp">${i + 1}</span>
            <span class="mid"><b>${bkName(t.bucket)}</b>
            <span>${esc(t.note || tr("no_note"))} · ${new Date(t.ts).toLocaleDateString(LO())}</span></span>
            <span class="amt num exp">−${num(t.amt)} ${DA}</span></div>`).join("") : `<div class="empty">${tr("empty_exp")}</div>`}
        </div>
        <div class="kick-row" style="margin-top:26px"><span>${tr("k_daily")}</span><i></i></div>
        <div class="chart-card"><div class="head"><b>${tr("chart_head")}</b>
          <span class="legend"><span><i style="background:var(--a)"></i>${tr("lg_in")}</span><span><i style="background:#3a3a3f"></i>${tr("lg_out")}</span></span></div>
          <svg class="chart" id="rchart" viewBox="0 0 1120 150" preserveAspectRatio="none"></svg>
        </div>
        ${isFuture || (st.in === 0 && st.out === 0) ? `<div class="empty">${tr("empty_month").replace("{m}", monthName(m))}</div>` : ""}
      </section>`;
    $("#m-prev").onclick = () => { RPT = shiftMonth(RPT, -1); renderPage(); };
    const nx = $("#m-next");
    if (nx && !nx.disabled) nx.onclick = () => { RPT = shiftMonth(RPT, 1); renderPage(); };
    const bars = [];
    for (let d = 1; d <= daysN; d++) {
      const k = m + "-" + String(d).padStart(2, "0");
      bars.push(st.days[k] || { inc: 0, exp: 0 });
    }
    drawBars($("#rchart"), bars);
  }

  /* ═══ صفحة السجل الكامل — بحث وفلترة وتجميع بالأيام ═══ */
  function renderOpsPage(box) {
    box.innerHTML = `
      <section class="sec"><div class="kick-row"><span>${tr("k_all")}</span><i></i><b class="num">${RECS.length}</b></div>
        <div class="ops-tools">
          <input id="ops-q" class="fld" placeholder="${tr("q_ph")}" value="${esc(OPS_Q)}">
          <select id="ops-f" class="fld">
            <option value="all">${tr("f_all")}</option>
            <option value="inc">${tr("f_inc")}</option>
            <option value="exp">${tr("f_exp")}</option>
            ${BUCKETS.map((b) => `<option value="b:${b.id}">${bn(b)}</option>`).join("")}
          </select>
        </div>
        <div class="rows" id="ops-all"></div>
      </section>`;
    $("#ops-q").oninput = (e) => { OPS_Q = e.target.value; fillOps(); };
    $("#ops-f").onchange = (e) => { OPS_F = e.target.value; fillOps(); };
    $("#ops-f").value = OPS_F;
    fillOps();
    function fillOps() {
      const q = OPS_Q.trim().toLowerCase();
      let list = RECS.filter((r) => {
        if (OPS_F === "inc" && r.t !== "inc") return false;
        if (OPS_F === "exp" && r.t !== "exp") return false;
        if (OPS_F.startsWith("b:") && r.bucket !== OPS_F.slice(2)) return false;
        if (q && !(r.note || "").toLowerCase().includes(q) && !String(r.amt).includes(q)) return false;
        return true;
      });
      const boxOps = $("#ops-all");
      if (!list.length) { boxOps.innerHTML = `<div class="empty">${tr("empty_results")}</div>`; return; }
      let html = "", lastDay = "";
      for (const r of list) {
        const d = new Date(r.ts);
        const dayK = d.toLocaleDateString(LO(), { weekday: "long", day: "numeric", month: "long" });
        if (dayK !== lastDay) { html += `<div class="day-h">${dayK}</div>`; lastDay = dayK; }
        const inc = r.t === "inc";
        html += `<div class="row-op">
          <span class="ic ${inc ? "inc" : "exp"}">${inc ? "↓" : "↑"}</span>
          <span class="mid"><b>${inc ? tr("inc_split") : bkName(r.bucket)}</b>
            <span>${esc(r.note || tr("no_note"))} · ${d.toLocaleTimeString(LO(), { hour: "2-digit", minute: "2-digit" })}</span></span>
          <span class="amt num ${inc ? "inc" : "exp"}">${inc ? "+" : "−"}${fmtAmt(r.amt, r.cur)}</span>
          <button class="del" data-del="${r.id}" title="${tr("del_title")}">✕</button>
        </div>`;
      }
      boxOps.innerHTML = html;
      wireDel();
    }
  }

  /* ─── الإضافة — قسمة الدخل معاينة حية ─── */
  function openAdd() {
    const root = $("#modal-root");
    root.innerHTML = `<div class="sheet-wrap on"><div class="sheet-bd" id="bd"></div>
      <div class="sheet"><div class="grabber"></div>
      <h3 id="ttl">${tr("add_ttl")}</h3>
      <div class="tabs"><button id="t-inc" class="on">${tr("t_inc")}</button><button id="t-exp">${tr("t_exp")}</button></div>
      <input id="amt" class="fld num" type="number" inputmode="decimal" step="0.01" min="0" placeholder="${tr("amt_ph")}">
      <select id="cur" class="fld">
        <option value="DZD">${tr("cur_dzd")}</option>
        <option value="USD">${tr("cur_usd")}</option>
        <option value="EUR">${tr("cur_eur")}</option>
      </select>
      <select id="bucket" class="fld" style="display:none">
        ${BUCKETS.map((b) => `<option value="${b.id}">${bn(b)} (${b.pct}%)</option>`).join("")}
      </select>
      <input id="note" class="fld" placeholder="${tr("note_ph")}">
      <div class="split-preview" id="pv" style="display:none"></div>
      <div class="err" id="err"></div>
      <button class="btn" id="save">${tr("save_btn")}</button></div></div>`;
    let mode = "inc";
    const close = () => { root.innerHTML = ""; };
    $("#bd").onclick = close;
    const setMode = (m) => {
      mode = m;
      $("#t-inc").classList.toggle("on", m === "inc");
      $("#t-exp").classList.toggle("on", m === "exp");
      $("#bucket").style.display = m === "exp" ? "block" : "none";
      $("#ttl").textContent = m === "inc" ? tr("ttl_inc") : tr("ttl_exp");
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
      pvBox.innerHTML = `<div style="font-size:11px;color:var(--dim);margin-bottom:6px">${tr("pv_head")}</div>` +
        BUCKETS.map((b) => `<div class="li"><span>${bn(b)} <span class="pc num en">${b.pct}%</span></span><b class="num">${num(dzd * b.pct / 100)} ${curSym("DZD")}</b></div>`).join("");
    };
    ["#amt", "#cur"].forEach((s) => { $(s).oninput = pv; $(s).onchange = pv; });
    $("#save").onclick = async () => {
      const a = parseFloat($("#amt").value);
      if (!(a > 0)) { $("#err").textContent = tr("err_amt"); return; }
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
      toast(mode === "inc" ? tr("toast_inc") : tr("toast_exp"));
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
    } catch { viewLogin(tr("err_link")); }
  })();
  window.__kz = { get recs() { return RECS.length; }, get page() { return PAGE; }, get view() { return PAGE; }, get lang() { return LANG; } };
})();
