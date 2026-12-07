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
      tab_wallets: "المحافظ", theme_title: "نهار / ليل",
      row_inc: "دخل مشروع", row_cost: "تكلفة تشغيلية", row_dist: "توزيع ربح صافي",
      row_gold_buy: "شراء ذهب", row_gold_sell: "بيع ذهب", row_stock_buy: "شراء أسهم", row_stock_sell: "بيع أسهم",
      row_div: "توزيعات نقدية", row_purify: "تطهير ربع سنوي", row_zakat: "زكاة", gold_g: "غ", karat_w: "عيار",
      w_projects: "محفظة المشاريع", w_em: "صندوق الاحتياطي النقدي", w_pot: "وعاء الاستثمار الحلال",
      cat_ads: "إعلانات", cat_tools: "أدوات", cat_hosting: "استضافة", cat_fees: "رسوم تحويل",
      k_projects: "المشاريع وصافي الربح", pr_income: "مداخيل المشاريع", pr_costs: "التكاليف التشغيلية",
      pr_net: "صافي الربح الحقيقي", pr_distributed: "موزّع سابقاً", pr_available: "المتاح للتوزيع",
      btn_dist: "وزّع صافي الربح", toast_dist: "قُسم الربح على المحافظ الأربع ✓",
      dist_none: "لا ربح متاح للتوزيع الآن", auto_note: "قُسّم تلقائياً على المحافظ",
      k_wallets4: "المحافظ الأربع", btn_spend: "صرف",
      em_months2: "سقف شهرين", em_months3: "سقف 3 أشهر",
      em_full: "اكتمل الصندوق — توقف الضخ والباقي يُستثمر", em_filling: "يستقبل كل دفعات الادخار حتى السقف",
      k_pot: "وعاء الاستثمار الحلال · الذهب والأسهم", pot_cash: "سيولة الوعاء",
      gold_reg: "سجل الذهب الفعلي (كاسي)", stock_reg: "سجل الأسهم والصناديق الحلال",
      th_grams: "الغرام", th_karat: "العيار", th_cost: "الكلفة", th_value: "القيمة الحالية",
      th_sym: "الرمز", th_qty: "الكمية", th_avg: "متوسط الشراء", th_div: "التوزيعات", th_last: "آخر سعر",
      gold_price_lbl: "سعر غرام الذهب 24 (دج)", stocks_profit: "ربح الأسهم غير المحقق",
      k_purify: "التطهير الربع سنوي", purify_pct_lbl: "نسبة التطهير الربع سنوية %", purify_due: "المستحق للتطهير",
      btn_purify: "طبّق التطهير", toast_purify: "طُهّر الربح وأُخرج من الوعاء ✓",
      k_zakat: "عداد الزكاة الشرعية", zakatable: "المال الزكوي (كاش + ذهب + أسهم)",
      nisab: "النصاب (85 غ عيار 24)", hawl_set: "علّم بداية الحول", hawl_days_left: "يوماً حتى اكتمال الحول",
      hawl_done: "الحول اكتمل — الزكاة واجبة", below_nisab: "دون النصاب",
      zakat_due: "الزكاة الواجبة (2.5%)", btn_zakat: "دفع الزكاة", toast_zakat: "زُكّي المال — نُقّى ✓",
      need_gold_price: "حدّد سعر غرام الذهب لحساب النصاب", hawl_note: "الحول ≈ 354 يوماً",
      confirm_zakat: "تدفع الزكاة ({n} دج) الآن؟",
      k_settings: "إعدادات المحافظ", pcts_lbl: "نسب التوزيع — المجموع يجب أن يبقى 100%",
      pcts_sum_bad: "المجموع {n}% — يجب أن يساوي 100%", btn_save_pcts: "احفظ النسب",
      toast_pcts: "حُفظت النسب — تنطبق على التوزيع القادم ✓",
      add_inc_ttl: "دخل مشروع", add_exp_ttl: "مصروف", add_gold_ttl: "ذهب", add_stock_ttl: "أسهم",
      exp_dest: "من أين يُصرف؟", dest_cost: "تكلفة تشغيلية للمشاريع", dest_wallet: "من محفظة",
      op_lbl: "العملية", gop_buy: "شراء", gop_sell: "بيع", gop_price: "تحديث سعر الغرام",
      sop_buy: "شراء", sop_sell: "بيع", sop_div: "توزيعات", sop_price: "تحديث السعر",
      grams_lbl: "الوزن بالغرام", cost_lbl: "الكلفة الكلية (دج)", proceeds_lbl: "العائد (دج)",
      sym_lbl: "الرمز (مثل SPUS)", qty_lbl: "الكمية", price_lbl: "السعر",
      warn_over: "⚠ يتجاوز رصيد المحفظة — سيصبح سالباً", warn_pot: "⚠ سيولة الوعاء لا تكفي — ستصل للسالب",
      wallet_bal: "الرصيد", toast_rec: "سُجّل مشفراً ✓", toast_inc2: "دخل سُجّل والربح توزع ✓",
      no_gold: "لا ذهب بعد", no_stocks: "لا أسهم بعد", dist_of: "التوزيع", spend_of: "المصروف",
      cur_lbl: "العملة", bal_cur: "الرصيد الحالي", available_bal: "المتاح",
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
      tab_wallets: "Wallets", theme_title: "Day / Night",
      row_inc: "Project income", row_cost: "Operating cost", row_dist: "Net profit distribution",
      row_gold_buy: "Gold purchase", row_gold_sell: "Gold sale", row_stock_buy: "Stock purchase", row_stock_sell: "Stock sale",
      row_div: "Cash dividends", row_purify: "Quarterly purification", row_zakat: "Zakat", gold_g: "g", karat_w: "karat",
      w_projects: "Projects wallet", w_em: "Emergency Cash Fund", w_pot: "Halal Investment Pot",
      cat_ads: "Ads", cat_tools: "Tools", cat_hosting: "Hosting", cat_fees: "Transfer fees",
      k_projects: "Projects & net profit", pr_income: "Project income", pr_costs: "Operating costs",
      pr_net: "True net profit", pr_distributed: "Distributed", pr_available: "Available to distribute",
      btn_dist: "Distribute net profit", toast_dist: "Profit split across the four wallets ✓",
      dist_none: "No profit available to distribute", auto_note: "auto-split across wallets",
      k_wallets4: "The four wallets", btn_spend: "Spend",
      em_months2: "2-month cap", em_months3: "3-month cap",
      em_full: "Fund complete — pumping stopped, the rest invests", em_filling: "Receives all savings payments until the cap",
      k_pot: "Halal investment pot · gold & stocks", pot_cash: "Pot liquidity",
      gold_reg: "Physical gold register", stock_reg: "Halal stocks & funds register",
      th_grams: "Grams", th_karat: "Karat", th_cost: "Cost", th_value: "Current value",
      th_sym: "Ticker", th_qty: "Qty", th_avg: "Avg buy", th_div: "Dividends", th_last: "Last price",
      gold_price_lbl: "24k gold price per gram (DA)", stocks_profit: "Unrealized stocks profit",
      k_purify: "Quarterly purification", purify_pct_lbl: "Quarterly purification rate %", purify_due: "Purification due",
      btn_purify: "Apply purification", toast_purify: "Profit purified & taken out ✓",
      k_zakat: "Zakat counter", zakatable: "Zakatable (cash + gold + stocks)",
      nisab: "Nisab (85g of 24k)", hawl_set: "Mark hawl start", hawl_days_left: "days until hawl completes",
      hawl_done: "Hawl complete — zakat is due", below_nisab: "Below nisab",
      zakat_due: "Zakat due (2.5%)", btn_zakat: "Pay zakat", toast_zakat: "Zakat paid — purified ✓",
      need_gold_price: "Set the gold gram price to compute nisab", hawl_note: "Hawl ≈ 354 days",
      confirm_zakat: "Pay zakat ({n} DA) now?",
      k_settings: "Wallet settings", pcts_lbl: "Distribution rates — sum must stay 100%",
      pcts_sum_bad: "Sum is {n}% — must equal 100%", btn_save_pcts: "Save rates",
      toast_pcts: "Rates saved — applied to the next distribution ✓",
      add_inc_ttl: "Project income", add_exp_ttl: "Expense", add_gold_ttl: "Gold", add_stock_ttl: "Stocks",
      exp_dest: "Draw from where?", dest_cost: "Projects operating cost", dest_wallet: "From a wallet",
      op_lbl: "Operation", gop_buy: "Buy", gop_sell: "Sell", gop_price: "Update gram price",
      sop_buy: "Buy", sop_sell: "Sell", sop_div: "Dividends", sop_price: "Update price",
      grams_lbl: "Weight in grams", cost_lbl: "Total cost (DA)", proceeds_lbl: "Proceeds (DA)",
      sym_lbl: "Ticker (e.g. SPUS)", qty_lbl: "Quantity", price_lbl: "Price",
      warn_over: "⚠ Exceeds wallet balance — it goes negative", warn_pot: "⚠ Pot liquidity insufficient — goes negative",
      wallet_bal: "Balance", toast_rec: "Recorded encrypted ✓", toast_inc2: "Income recorded & profit distributed ✓",
      no_gold: "No gold yet", no_stocks: "No stocks yet", dist_of: "Distribution", spend_of: "Spending",
      cur_lbl: "Currency", bal_cur: "Current balance", available_bal: "Available",
    },
  };
  const tr = (k) => (STR[LANG] && STR[LANG][k]) || STR.ar[k] || k;
  const LO = () => (LANG === "ar" ? "ar-DZ" : "en-GB");
  const curSym = (c) => (LANG === "ar" ? { DZD: "دج", USD: "$", EUR: "€" } : { DZD: "DA", USD: "$", EUR: "€" })[c] || c;
  const bn = (b) => (LANG === "ar" ? b.ar : b.en);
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
  async function openLocalVault(pw, salt, bits) {
    LKEY_ = await aesKey(bits || await pbkdf2Bits(pw, salt + ":local"));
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
      b.style.background = "var(--warn-bg)"; b.style.color = "var(--warn)"; b.style.borderBottom = "1px solid var(--hair)";
      b.textContent = tr("banner_off");
    } else if (QUEUE.length) {
      b.style.display = "block";
      b.style.background = "var(--ok-bg)"; b.style.color = "var(--up)"; b.style.borderBottom = "1px solid var(--hair)";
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
    if (allOk && !QUEUE.length) { toast(tr("toast_sync")); renderApp(); loadRates().then(() => { if (PAGE) renderPage(); }).catch(() => {}); }
    else netBanner();
    if (QUEUE.length) setTimeout(sync, 8000);
  }

  /* ─── الحالة ─── */
  let KEY = null, CSRF = "", RECS = [], RATE = null;
  const WALLETS = [
    { id: "dev", ar: "تطوير المشاريع والإعلانات", en: "Projects & Ads Growth", pct: 40 },
    { id: "invest", ar: "الادخار والاستثمار الحلال", en: "Halal Savings & Invest", pct: 25 },
    { id: "home", ar: "مصاريف المنزل والالتزامات", en: "Home & Family", pct: 20 },
    { id: "personal", ar: "المصروف الشخصي", en: "Personal", pct: 15 },
  ];
  const CATS = ["ads", "tools", "hosting", "fees"];
  const SYS_KINDS = ["pcts", "gprice", "emonths", "purity", "hawl"];
  const catName = (c) => tr("cat_" + c);
  const walletById = (id) => WALLETS.find((w) => w.id === id);
  const walletName = (id) => { if (id === "projects") return tr("w_projects"); if (id === "pot") return tr("w_pot"); const w = walletById(id); return w ? bn(w) : tr("bk_generic"); };
  /* حالة الدفتر المحاسبي — تُشتق من السجلات كل مرة (متسقة عبر الأجهزة) */
  const LS = () => (window.KZLedger ? KZLedger.reduce(RECS, { fx: RATE ? { usdDzd: RATE.rates.DZD / RATE.rates.USD, eurDzd: RATE.rates.DZD } : null }) : null);
  const fmtAmt = (amt, cur) => `${num(amt)} ${curSym(cur)}`;

  /* ─── الصفحات والشهور ─── */
  let PAGE = "home";
  let RPT = new Date().toISOString().slice(0, 7);
  let OPS_Q = "", OPS_F = "all";
  const curMonth = () => new Date().toISOString().slice(0, 7);
  const monthName = (m) => { const [y, mm] = m.split("-").map(Number); return MN()[mm - 1] + " " + y; };
  const shiftMonth = (m, d) => { const [y, mm] = m.split("-").map(Number); const dt = new Date(y, mm - 1 + d, 1); return dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0"); };

  function monthStats(m) {
    const st = { income: 0, costs: 0, dist: { dev: 0, invest: 0, home: 0, personal: 0 }, spend: { projects: 0, dev: 0, home: 0, personal: 0, pot: 0 }, days: {}, tops: [], dists: 0 };
    for (const r of RECS) {
      const dk = new Date(r.ts).toISOString().slice(0, 7);
      if (dk !== m) continue;
      const c = toDZD(r.amt, r.cur);
      const dayK = new Date(r.ts).toISOString().slice(0, 10);
      (st.days[dayK] ??= { inc: 0, exp: 0 });
      if (r.t === "inc") { st.income += c; st.days[dayK].inc += c; }
      else if (r.t === "dist") {
        st.dists++;
        for (const k of ["dev", "invest", "home", "personal"]) st.dist[k] += r.w?.[k] || 0;
      }
      else if (r.t === "exp") {
        const w = window.KZLedger ? KZLedger.expWallet(r) : (r.bucket === "marketing" ? "dev" : r.bucket === "invest" ? "pot" : r.bucket);
        if (w === "projects") st.costs += c;
        else { if (st.spend[w] === undefined) st.spend[w] = 0; st.spend[w] += c; }
        st.days[dayK].exp += c;
        st.tops.push({ amt: c, note: r.note, ts: r.ts, wallet: w, cat: r.cat });
      }
    }
    st.net = st.income - st.costs;
    st.spendTotal = Object.values(st.spend).reduce((a, b) => a + b, 0);
    st.tops.sort((a, b) => b.amt - a.amt);
    return st;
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
    const st = LS() || { projIncome: 0, projCosts: 0, wallets: { dev: 0, home: 0, personal: 0 }, days: {}, netWorth: 0, available: 0, distributed: 0, emNet: 0, emTarget: 0, emMonths: 3, pot: 0, avgOb: 0 };
    const t0 = new Date(); t0.setHours(0, 0, 0, 0);
    const todayK = t0.toISOString().slice(0, 10);
    const todayOut = (st.days && st.days[todayK] ? st.days[todayK].exp : 0);
    return { st, balance: st.netWorth, totalIn: st.projIncome, totalOut: st.projCosts, todayOut, days: st.days || {}, wallets: st.wallets };
  }

  /* ─── الشاشات ─── */
  const app = $("#app");

  function lockShell(title, inner) {
    app.innerHTML = `<div class="lock"><div class="card">
      <div class="shield"></div>
      <div class="kick">VITO KHAZINA · PRIVATE</div>
      <div class="gate-tools">${langBtn("glang")}${themeBtn("gtheme")}</div>
      <h1>${title}</h1>${inner}</div></div>`;
    $("#glang").onclick = () => { switchLang(); if (GATE === "setup") viewSetup(); else viewLogin(); };
    $("#gtheme").onclick = () => { toggleTheme(); if (GATE === "setup") viewSetup(); else viewLogin(); };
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
      const [dataBits, authBits, localBits] = await Promise.all([
        pbkdf2Bits(pw, salt + ":data"), pbkdf2Bits(pw, salt + ":auth"), pbkdf2Bits(pw, salt + ":local"),
      ]);
      KEY = await aesKey(dataBits);
      const k0auth = [...new Uint8Array(authBits)].map((b) => b.toString(16).padStart(2, "0")).join("");
      try { await api("/setup", { method: "POST", body: { k0auth } }); }
      catch (e) { $("#err").textContent = tr("setup_rejected") + (e.error || e.status); $("#go").disabled = false; return; }
      await login(pw, salt, true, { authBits, localBits });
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
      const [dataBits, authBits, localBits] = await Promise.all([
        pbkdf2Bits(pw, salt + ":data"), pbkdf2Bits(pw, salt + ":auth"), pbkdf2Bits(pw, salt + ":local"),
      ]);
      await login(pw, salt, false, { dataBits, authBits, localBits }).catch((e) => {
        $("#go").disabled = false;
        $("#err").textContent = e.error === "wrong_password" ? tr("wrong_pw") : tr("login_fail");
        if (e.error === "wrong_password") $("#pw").value = "";
      });
    };
    $("#go").onclick = act;
    $("#pw").onkeydown = (e) => { if (e.key === "Enter") act(); };
  }

  async function login(pw, salt, alreadyKeyed, pre) {
    /* التشفير الثلاثي متوازٍ إن لم يُحسب مسبقاً — ثلث الزمن */
    const authBits = pre?.authBits || await pbkdf2Bits(pw, salt + ":auth");
    const k0auth = [...new Uint8Array(authBits)].map((b) => b.toString(16).padStart(2, "0")).join("");
    let r = null, netFail = false;
    try { r = await api("/login", { method: "POST", body: { k0auth } }); }
    catch (e) { if (e && e.status === 401) throw e; netFail = true; } /* كلمة السر الخاطئة تعرض رسالتها الأصلية */
    if (r && r.csrf) CSRF = r.csrf;
    if (!alreadyKeyed) KEY = await aesKey(pre?.dataBits || await pbkdf2Bits(pw, salt + ":data"));
    await openLocalVault(pw, salt, pre?.localBits);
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
      /* فك التشفير كله متوازٍ — أسرع بعدة مرات مع سجلات كثيرة */
      server = (await Promise.all(recs.recs.map(async (row) => {
        try { return { id: row.id, ts: row.ts, ...(await decRec(row.iv, row.ct)) }; }
        catch { window.__kz.decFail++; return null; /* سجل بمفتاح قديم — يُتخطى بأمان */ }
      }))).filter(Boolean);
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
    renderApp(); /* الفوري: التطبيق يظهر قبل أي انتظار للأسعار */
    netBanner();
    if (QUEUE.length) sync();
    loadRates().then(() => { if (PAGE) renderPage(); }).catch(() => {}); /* الأسعار تصل لاحقاً وتُحدّث بهدوء */
  }

  const ICONS = {
    home: '<svg viewBox="0 0 24 24"><path d="M3 10.5 12 3l9 7.5V21h-6v-6h-6v6H3z"/></svg>',
    wallets: '<svg viewBox="0 0 24 24"><path d="M3 6a2 2 0 0 1 2-2h12a1 1 0 0 1 1 1v2h1a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zm2 0v2h12V6zm12 6.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z" fill-rule="evenodd"/></svg>',
    reports: '<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
    ops: '<svg viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></svg>',
  };
  const SUN = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5 5l1.9 1.9M17.1 17.1 19 19M19 5l-1.9 1.9M6.9 17.1 5 19" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>';
  const MOON = '<svg viewBox="0 0 24 24"><path d="M20.2 14.2A8.6 8.6 0 0 1 9.8 3.8a8.6 8.6 0 1 0 10.4 10.4z"/></svg>';
  let THEME = "dark";
  try { THEME = localStorage.getItem("kz_theme") === "light" ? "light" : "dark"; } catch {}
  function setTheme(t) {
    THEME = t;
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem("kz_theme", t); } catch {}
  }
  setTheme(THEME);
  const themeBtn = (id) => `<button class="icon-btn tbtn" id="${id}" title="${tr("theme_title")}">${THEME === "dark" ? SUN : MOON}</button>`;
  function toggleTheme() { setTheme(THEME === "dark" ? "light" : "dark"); if (GATE === "app") renderApp(); else if (GATE === "setup") viewSetup(); else viewLogin(); }
  function renderApp() {
    GATE = "app";
    app.innerHTML = `
      <nav class="nav"><span class="brand">${tr("brand")}</span><span class="sp"></span>
        ${themeBtn("theme")}
        ${langBtn("lang")}
        <button class="icon-btn" id="out">${tr("nav_lock")}</button></nav>
      <div class="wrap" id="pagebox"></div>
      <div style="height:110px"></div>
      <button class="fab" id="fab" title="${tr("fab_title")}">+</button>
      <nav class="tabbar">
        <button data-page="home" class="on">${ICONS.home}<span>${tr("tab_home")}</span></button>
        <button data-page="wallets">${ICONS.wallets}<span>${tr("tab_wallets")}</span></button>
        <button data-page="reports">${ICONS.reports}<span>${tr("tab_reports")}</span></button>
        <button data-page="ops">${ICONS.ops}<span>${tr("tab_ops")}</span></button>
      </nav>`;
    $("#out").onclick = async () => { await api("/logout", { method: "POST" }); location.reload(); };
    $("#lang").onclick = () => { switchLang(); renderApp(); };
    $("#theme").onclick = () => { toggleTheme(); };
    $("#fab").onclick = () => openAdd();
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
    else if (PAGE === "wallets") renderWallets(box);
    else if (PAGE === "reports") renderReports(box);
    else renderOpsPage(box);
  }

  /* ═══ صفحة النظرة العامة ═══ */
  function renderHome(box) {
    const c = compute(), st = c.st;
    const DA = curSym("DZD");
    const emPct = st.emTarget > 0 ? Math.max(0, Math.min(100, (Math.max(0, st.emNet) / st.emTarget) * 100)) : (st.emNet > 0 ? 100 : 0);
    box.innerHTML = `
      <section class="sec"><div class="kick-row"><span>${tr("k_overview")}</span><i></i></div>
        <div class="hero"><div class="lbl">${tr("lbl_balance")}</div>
          <div class="total num"><span class="cur">${DA}</span> ${num(c.balance)}</div>
          <div class="foot">${tr("f_totalin")} <b class="num">${num(c.totalIn)}</b> ${DA} · ${tr("f_totalout")} <b class="num">${num(c.totalOut)}</b> ${DA} · ${tr("f_today")} <b class="num">${num(c.todayOut)}</b> ${DA}</div>
          ${rateNote()}
        </div>
      </section>
      <section class="sec"><div class="kick-row"><span>${tr("k_wallets4")}</span><i></i><b class="en">${num(st.pcts.dev)}/${num(st.pcts.invest)}/${num(st.pcts.home)}/${num(st.pcts.personal)}</b></div>
        <div class="env-grid" id="envs"></div>
        <button class="more-btn" id="go-wallets">${tr("tab_wallets")} ←</button>
      </section>
      <section class="sec"><div class="kick-row"><span>${tr("k_projects")}</span><i></i></div>
        <div class="sum3">
          <div class="sc a"><div class="l">${tr("pr_net")}</div><div class="v num">${num(st.projIncome - st.projCosts)} ${DA}</div></div>
          <div class="sc n"><div class="l">${tr("pr_costs")}</div><div class="v num">${num(st.projCosts)} ${DA}</div></div>
          <div class="sc"><div class="l">${tr("pr_available")}</div><div class="v num" style="color:${st.available >= 0 ? "var(--a)" : "#ff6b6b"}">${num(st.available)} ${DA}</div></div>
        </div>
      </section>
      <section class="sec"><div class="kick-row"><span>${tr("k_emergency")}</span><i></i><b class="en">${tr("badge3")}</b></div>
        <div class="chart-card"><div class="head"><b>${st.emTarget > 0 && Math.max(0, st.emNet) >= st.emTarget ? tr("em_full") : tr("em_filling")}</b>
          <span class="legend"><span><i style="background:var(--a)"></i>${tr("legend_done")} ${Math.round(emPct)}%</span></span></div>
          <div class="bar" style="height:9px;margin:4px 0 14px"><i style="width:${emPct}%"></i></div>
          <div class="foot" style="color:var(--mut);font-size:12.5px">
            ${tr("em_current")} <b class="num">${num(Math.max(0, st.emNet))}</b> ${DA} · ${tr("em_target")} <b class="num">${num(st.emTarget)}</b> ${DA} (${st.emMonths} ${tr("em_months" + st.emMonths)})
            <br><span style="color:var(--dim)">${tr("em_formula")}</span>
          </div>
        </div>
      </section>
      <section class="sec"><div class="kick-row"><span>${tr("k_flow")}</span><i></i></div>
        <div class="chart-card"><div class="head"><b>${tr("chart_head")}</b>
          <span class="legend"><span><i style="background:var(--a)"></i>${tr("lg_in")}</span><span><i style="background:var(--bar2)"></i>${tr("lg_out")}</span></span></div>
          <svg class="chart" id="chart" viewBox="0 0 1120 150" preserveAspectRatio="none"></svg>
        </div>
      </section>
      <section class="sec"><div class="kick-row"><span>${tr("k_recent")}</span><i></i></div>
        <div class="rows" id="ops"></div>
        <button class="more-btn" id="more">${tr("btn_all")}</button>
      </section>`;
    $("#more").onclick = () => go("ops");
    $("#go-wallets").onclick = () => go("wallets");
    renderWalletStrip(); renderChart(); renderOps();
  }

  function renderWalletStrip() {
    const st = LS();
    const DA = curSym("DZD");
    $("#envs").innerHTML = WALLETS.map((w) => {
      const bal = w.id === "invest" ? Math.max(0, st.emNet) + Math.max(0, st.pot) : st.wallets[w.id];
      const pct = st.pcts[w.id];
      return `<div class="env">
        <span class="pct num en">${pct}%</span>
        <div class="name">${bn(w)}</div>
        <div class="amt num">${num(bal)} <span style="font-size:14px;color:var(--dim)">${DA}</span></div>
        <div class="eq">${w.id === "invest" ? `${tr("w_em")} ${num(Math.max(0, st.emNet))} + ${tr("w_pot")} ${num(Math.max(0, st.pot))}` : tr("wallet_bal")}</div>
        <div class="bar"><i style="width:${bal > 0 ? 100 : 8}%"></i></div>
        <div class="spend">${w.id === "invest" ? tr("k_pot").split("·")[0] : tr("btn_spend")}</div>
      </div>`;
    }).join("");
  }

  /* ═══ صفحة المحافظ — قلب النظام المحاسبي ═══ */
  function renderWallets(box) {
    const st = LS();
    if (!st) { box.innerHTML = ""; return; }
    const DA = curSym("DZD");
    const net = st.projIncome - st.projCosts;
    const emPct = st.emTarget > 0 ? Math.max(0, Math.min(100, (Math.max(0, st.emNet) / st.emTarget) * 100)) : (st.emNet > 0 ? 100 : 0);
    const pctsSum = Math.round((st.pcts.dev + st.pcts.invest + st.pcts.home + st.pcts.personal) * 100) / 100;
    box.innerHTML = `
      <section class="sec"><div class="kick-row"><span>${tr("k_projects")}</span><i></i></div>
        <div class="sum3">
          <div class="sc a"><div class="l">${tr("pr_income")}</div><div class="v num">${num(st.projIncome)} ${DA}</div></div>
          <div class="sc n"><div class="l">${tr("pr_costs")}</div><div class="v num">${num(st.projCosts)} ${DA}</div></div>
          <div class="sc"><div class="l">${tr("pr_net")}</div><div class="v num" style="color:${net >= 0 ? "var(--a)" : "var(--dn)"}">${num(net)} ${DA}</div></div>
        </div>
        <div class="sum3" style="margin-top:12px">
          <div class="sc"><div class="l">${tr("pr_distributed")}</div><div class="v num">${num(st.distributed)} ${DA}</div></div>
          <div class="sc ${st.available > 0 ? "a" : ""}"><div class="l">${tr("pr_available")}</div><div class="v num">${num(st.available)} ${DA}</div></div>
          <div class="sc" style="display:flex;align-items:center;justify-content:center;gap:8px">
            <button class="btn" id="b-dist" style="margin:0" ${st.available > 0.005 ? "" : "disabled"}>${tr("btn_dist")}</button>
          </div>
        </div>
        <div class="ops-tools" style="margin-top:12px">
          <button class="btn" id="b-inc" style="margin:0">${tr("add_inc_ttl")} ↓</button>
          <button class="btn" id="b-cost" style="margin:0">${tr("row_cost")} ↑</button>
        </div>
      </section>
      <section class="sec"><div class="kick-row"><span>${tr("k_wallets4")}</span><i></i><b class="en">${num(st.pcts.dev)}/${num(st.pcts.invest)}/${num(st.pcts.home)}/${num(st.pcts.personal)}</b></div>
        <div class="env-grid">
          ${WALLETS.map((w) => {
            const bal = w.id === "invest" ? Math.max(0, st.emNet) + Math.max(0, st.pot) : st.wallets[w.id];
            return `<div class="env">
              <span class="pct num en">${st.pcts[w.id]}%</span>
              <div class="name">${bn(w)}</div>
              <div class="amt num" style="color:${bal < 0 ? "var(--dn)" : "inherit"}">${num(bal)} <span style="font-size:14px;color:var(--dim)">${DA}</span></div>
              ${w.id !== "invest" ? `<button class="btn spend-btn" data-w="${w.id}" style="margin-top:12px;width:100%">${tr("btn_spend")} ↑</button>` : `<div class="eq" style="margin-top:10px">${tr("w_em")}: <b class="num">${num(Math.max(0, st.emNet))}</b> ${DA}</div><div class="eq">${tr("w_pot")}: <b class="num">${num(Math.max(0, st.pot))}</b> ${DA}</div>`}
            </div>`;
          }).join("")}
        </div>
      </section>
      <section class="sec"><div class="kick-row"><span>${tr("w_em")}</span><i></i><b class="en">${tr("em_months" + st.emMonths)}</b></div>
        <div class="chart-card"><div class="head"><b>${st.emTarget > 0 && Math.max(0, st.emNet) >= st.emTarget ? tr("em_full") : tr("em_filling")}</b>
          <span class="legend"><span><i style="background:var(--a)"></i>${tr("legend_done")} ${Math.round(emPct)}%</span></span></div>
          <div class="bar" style="height:9px;margin:4px 0 14px"><i style="width:${emPct}%"></i></div>
          <div class="foot" style="color:var(--mut);font-size:12.5px">
            <b class="num">${num(Math.max(0, st.emNet))}</b> ${DA} · ${tr("em_target")} <b class="num">${num(st.emTarget)}</b> ${DA}
            <br><span style="color:var(--dim)">${tr("em_formula")}${st.avgOb > 0 ? " — " + num(st.avgOb) + " " + DA + "/" + tr("sum_out").toLowerCase() : ""}</span>
          </div>
          <div class="ops-tools"><button class="btn ${st.emMonths === 3 ? "" : "sec-b"}" id="m3" style="margin:0">${tr("em_months3")}</button>
          <button class="btn ${st.emMonths === 2 ? "" : "sec-b"}" id="m2" style="margin:0">${tr("em_months2")}</button></div>
        </div>
      </section>
      <section class="sec"><div class="kick-row"><span>${tr("k_pot")}</span><i></i></div>
        <div class="chart-card"><div class="head"><b>${tr("pot_cash")}</b>
          <span class="legend"><span><b class="num" style="font-size:20px;color:${st.pot < 0 ? "var(--dn)" : "var(--a)"}">${num(st.pot)} ${DA}</b></span></span></div>
        </div>
        <div class="chart-card" style="margin-top:14px"><div class="head"><b>${tr("gold_reg")}</b>
          <span class="legend"><span>${tr("th_value")}: <b class="num">${num(st.goldValue)} ${DA}</b></span></span></div>
          ${st.goldList.length ? `<div class="env-tbl"><div class="et head"><span>${tr("th_grams")}</span><span>${tr("th_karat")}</span><span>${tr("th_cost")}</span><span>${tr("th_value")}</span></div>
          ${st.goldList.map((h) => `<div class="et"><b class="num">${num(h.grams)} ${tr("gold_g")}</b><span class="c num">${h.karat}</span><span class="c num">${num(h.cost)}</span><span class="c num">${num(h.value)}</span></div>`).join("")}</div>`
          : `<div class="empty">${tr("no_gold")}</div>`}
          <div class="ops-tools">
            <button class="btn" id="b-gold" style="margin:0">${tr("add_gold_ttl")} +</button>
            <div class="fld-inline"><input id="gprice" class="fld num" type="number" min="0" step="0.01" placeholder="${tr("gold_price_lbl")}" value="${st.goldPrice24 || ""}"><button class="btn" id="b-gprice" style="margin:0">${tr("btn_save_pcts")}</button></div>
          </div>
        </div>
        <div class="chart-card" style="margin-top:14px"><div class="head"><b>${tr("stock_reg")}</b>
          <span class="legend"><span>${tr("th_value")}: <b class="num">${num(st.stocksValue)} ${DA} (${num(st.stocksUsd)} $)</b></span></span></div>
          ${st.stockList.length ? `<div class="env-tbl"><div class="et head"><span>${tr("th_sym")}</span><span>${tr("th_qty")}</span><span>${tr("th_avg")}</span><span>${tr("th_last")}</span><span class="hide-m">${tr("th_div")}</span><span>${tr("th_value")}</span></div>
          ${st.stockList.map((x) => `<div class="et"><b>${esc(x.sym)}</b><span class="c num">${num(x.qty)}</span><span class="c num">${num(x.avg)} ${x.cur === "USD" ? "$" : curSym("DZD")}</span><span class="c num">${num(x.price || 0)} ${x.priceCur === "USD" ? "$" : curSym("DZD")}</span><span class="hide-m c num">${num(x.divDzd)}</span><span class="c num" style="color:${x.profit >= 0 ? "var(--up)" : "var(--dn)"}">${num(x.valueDzd)} ${DA}</span></div>`).join("")}</div>`
          : `<div class="empty">${tr("no_stocks")}</div>`}
          <div class="ops-tools"><button class="btn" id="b-stock" style="margin:0">${tr("add_stock_ttl")} +</button></div>
        </div>
        <div class="chart-card" style="margin-top:14px"><div class="head"><b>${tr("k_purify")}</b>
          <span class="legend"><span>${tr("stocks_profit")}: <b class="num" style="color:${st.stocksProfit >= 0 ? "var(--up)" : "var(--dn)"}">${num(st.stocksProfit)} ${DA}</b></span></span></div>
          <div class="ops-tools">
            <div class="fld-inline"><input id="purity" class="fld num" type="number" min="0" max="100" step="0.5" placeholder="${tr("purify_pct_lbl")}" value="${st.purityPct || ""}"><button class="btn" id="b-purity" style="margin:0">${tr("btn_save_pcts")}</button></div>
            <button class="btn" id="b-purify" style="margin:0" ${st.purifyDue > 0 ? "" : "disabled"}>${tr("btn_purify")} (${num(st.purifyDue)} ${DA})</button>
          </div>
          <div class="foot" style="color:var(--dim);font-size:12px">${tr("purify_due")}: <b class="num">${num(st.purifyDue)}</b> ${DA} · ${tr("pr_distributed")}: <b class="num">${num(st.purifyTotal)}</b> ${DA}</div>
        </div>
      </section>
      <section class="sec"><div class="kick-row"><span>${tr("k_zakat")}</span><i></i><b class="en">2.5%</b></div>
        <div class="chart-card"><div class="head"><b>${tr("zakatable")}</b>
          <span class="legend"><span><b class="num" style="font-size:20px;color:var(--a)">${num(st.zakatable)} ${DA}</b></span></span></div>
          ${st.goldPrice24 > 0 ? `
          <div class="foot" style="color:var(--mut);font-size:12.5px;margin:6px 0 10px">${tr("nisab")}: <b class="num">${num(st.nisab)}</b> ${DA} — ${st.zakatable >= st.nisab ? (st.hawlDone ? tr("hawl_done") : (st.hawlStart ? (354 - st.hawlDays) + " " + tr("hawl_days_left") : tr("hawl_set"))) : tr("below_nisab")}</div>
          <div class="bar" style="height:9px;margin:4px 0 14px"><i style="width:${st.nisab > 0 ? Math.min(100, (st.zakatable / st.nisab) * 100) : 0}%"></i></div>
          <div class="foot" style="color:var(--mut);font-size:12.5px">${tr("zakat_due")}: <b class="num" style="color:var(--a);font-size:16px">${num(st.zakatDue)} ${DA}</b> ${st.hawlStart ? `<span style="color:var(--dim)">· ${tr("hawl_note")}</span>` : ""}</div>
          <div class="ops-tools">
            <button class="btn" id="b-zakat" style="margin:0" ${st.zakatDue > 0 ? "" : "disabled"}>${tr("btn_zakat")}</button>
            ${st.hawlStart ? "" : `<button class="btn sec-b" id="b-hawl" style="margin:0">${tr("hawl_set")}</button>`}
          </div>` : `<div class="empty">${tr("need_gold_price")}</div>`}
        </div>
      </section>
      <section class="sec"><div class="kick-row"><span>${tr("k_settings")}</span><i></i></div>
        <div class="chart-card"><div class="head"><b>${tr("pcts_lbl")}</b>
          <span class="legend"><span id="pcts-sum" class="num">${pctsSum}%</span></span></div>
          <div class="ops-tools pcts-row">
            ${WALLETS.map((w) => `<div class="fld-inline pcts-fld"><label class="mini-lbl">${bn(w)}</label><input class="fld num pcts-in" data-p="${w.id}" type="number" min="0" max="100" step="1" value="${st.pcts[w.id]}"></div>`).join("")}
          </div>
          <button class="btn" id="b-pcts">${tr("btn_save_pcts")}</button>
        </div>
      </section>`;
    $("#b-dist").onclick = async () => {
      const s2 = LS();
      if (!(s2.available > 0.005)) { toast(tr("dist_none")); return; }
      await pushRec({ t: "dist", total: Math.round(s2.available * 100) / 100, w: KZLedger.distribute(s2.available, s2.pcts), pcts: { ...s2.pcts } });
      toast(tr("toast_dist"));
      renderApp();
    };
    $("#b-inc").onclick = () => openAdd("inc");
    $("#b-cost").onclick = () => openAdd("exp", { wallet: "projects" });
    $$(".spend-btn").forEach((b) => { b.onclick = () => openAdd("exp", { wallet: b.dataset.w }); });
    $("#b-gold").onclick = () => openAdd("gold");
    $("#b-stock").onclick = () => openAdd("stock");
    $("#b-gprice").onclick = async () => {
      const v = parseFloat($("#gprice").value);
      if (!(v > 0)) return;
      await pushRec({ t: "gprice", price: v });
      toast(tr("toast_rec"));
      renderPage();
    };
    $("#b-purity").onclick = async () => {
      const v = parseFloat($("#purity").value);
      if (!(v >= 0 && v <= 100)) return;
      await pushRec({ t: "purity", pct: v });
      toast(tr("toast_rec"));
      renderPage();
    };
    $("#b-purify").onclick = async () => {
      const s2 = LS();
      if (!(s2.purifyDue > 0)) return;
      await pushRec({ t: "purify", amt: s2.purifyDue, pct: s2.purityPct });
      toast(tr("toast_purify"));
      renderApp();
    };
    $("#b-zakat").onclick = async () => {
      const s2 = LS();
      if (!(s2.zakatDue > 0)) return;
      if (!confirm(tr("confirm_zakat").replace("{n}", num(s2.zakatDue)))) return;
      await pushRec({ t: "zakat", amt: s2.zakatDue });
      toast(tr("toast_zakat"));
      renderApp();
    };
    const bh = $("#b-hawl");
    if (bh) bh.onclick = async () => { await pushRec({ t: "hawl" }); toast(tr("toast_rec")); renderPage(); };
    const m2 = $("#m2"), m3 = $("#m3");
    if (m2) m2.onclick = async () => { if (st.emMonths !== 2) { await pushRec({ t: "emonths", n: 2 }); toast(tr("toast_rec")); renderPage(); } };
    if (m3) m3.onclick = async () => { if (st.emMonths !== 3) { await pushRec({ t: "emonths", n: 3 }); toast(tr("toast_rec")); renderPage(); } };
    $$(".pcts-in").forEach((inp) => { inp.oninput = () => {
      const sum = $$(".pcts-in").reduce((a, i) => a + (parseFloat(i.value) || 0), 0);
      $("#pcts-sum").textContent = Math.round(sum * 100) / 100 + "%";
      $("#pcts-sum").style.color = Math.abs(sum - 100) < 0.01 ? "var(--up)" : "var(--dn)";
    }; });
    $("#b-pcts").onclick = async () => {
      const p = {};
      $$(".pcts-in").forEach((i) => { p[i.dataset.p] = parseFloat(i.value) || 0; });
      if (!KZLedger.validPcts(p)) { toast(tr("pcts_sum_bad").replace("{n}", num(p.dev + p.invest + p.home + p.personal))); return; }
      await pushRec({ t: "pcts", ...p });
      toast(tr("toast_pcts"));
      renderApp();
    };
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
      out.push(`<rect x="${x}" y="${142 - he}" width="${BW / 2}" height="${he}" rx="2" fill="var(--bar2)"><title>${tr("lg_out")} ${num(d.exp)} ${curSym("DZD")}</title></rect>`);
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

  const visibleRecs = () => RECS.filter((r) => !SYS_KINDS.includes(r.t));
  function rowMeta(r) {
    if (r.t === "inc") return { t: tr("row_inc"), ic: "↓", cls: "inc", amt: "+" + fmtAmt(r.amt, r.cur) };
    if (r.t === "exp") {
      const w = window.KZLedger ? KZLedger.expWallet(r) : r.bucket;
      const title = w === "projects" ? `${tr("row_cost")} · ${catName(r.cat)}` : walletName(w);
      return { t: title, ic: "↑", cls: "exp", amt: "−" + fmtAmt(r.amt, r.cur) };
    }
    if (r.t === "dist") {
      const p = r.pcts ? `${num(r.pcts.dev)}/${num(r.pcts.invest)}/${num(r.pcts.home)}/${num(r.pcts.personal)}` : "";
      return { t: tr("row_dist"), ic: "◆", cls: "dist", amt: num(r.total) + " " + curSym("DZD"), sub: p };
    }
    if (r.t === "gold") {
      if (r.op === "buy") return { t: `${tr("row_gold_buy")} — ${num(r.grams)} ${tr("gold_g")} ${tr("karat_w")} ${r.karat}`, ic: "◆", cls: "dist", amt: "−" + num(r.cost) + " " + curSym("DZD") };
      if (r.op === "sell") return { t: `${tr("row_gold_sell")} — ${num(r.grams)} ${tr("gold_g")}`, ic: "◆", cls: "inc", amt: "+" + num(r.proceeds) + " " + curSym("DZD") };
    }
    if (r.t === "stock") {
      if (r.op === "buy") return { t: `${tr("row_stock_buy")} — ${esc(r.sym)} ×${num(r.qty)}`, ic: "◆", cls: "dist", amt: "−" + fmtAmt(r.qty * r.price, r.cur) };
      if (r.op === "sell") return { t: `${tr("row_stock_sell")} — ${esc(r.sym)} ×${num(r.qty)}`, ic: "◆", cls: "inc", amt: "+" + fmtAmt(r.qty * r.price, r.cur) };
      if (r.op === "div") return { t: `${tr("row_div")} — ${esc(r.sym)}`, ic: "◆", cls: "inc", amt: "+" + fmtAmt(r.amt, r.cur) };
      if (r.op === "price") return { t: `${tr("sop_price")} — ${esc(r.sym)}`, ic: "◆", cls: "dist", amt: fmtAmt(r.price, r.cur) };
    }
    if (r.t === "purify") return { t: tr("row_purify"), ic: "◆", cls: "exp", amt: "−" + num(r.amt) + " " + curSym("DZD") };
    if (r.t === "zakat") return { t: tr("row_zakat"), ic: "◆", cls: "exp", amt: "−" + num(r.amt) + " " + curSym("DZD") };
    return { t: r.t, ic: "◆", cls: "dist", amt: "" };
  }
  function opRow(r) {
    const d = new Date(r.ts);
    const m = rowMeta(r);
    return `<div class="row-op">
      <span class="ic ${m.cls}">${m.ic}</span>
      <span class="mid"><b>${m.t}${m.sub ? ` <span class="num" style="color:var(--dim);font-size:11px">${m.sub}</span>` : ""}</b>
        <span>${esc(r.note || tr("no_note"))} · ${d.toLocaleDateString(LO())} ${d.toLocaleTimeString(LO(), { hour: "2-digit", minute: "2-digit" })}</span></span>
      <span class="amt num ${m.cls}">${m.amt}</span>
      <button class="del" data-del="${r.id}" title="${tr("del_title")}">✕</button>
    </div>`;
  }
  function renderOps() {
    const box = $("#ops");
    const vis = visibleRecs();
    if (!vis.length) { box.innerHTML = `<div class="empty">${tr("empty_ops")}</div>`; return; }
    box.innerHTML = vis.slice(0, 5).map(opRow).join("");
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
    const net = st.income - st.costs, pnet = pv.income - pv.costs;
    const dl = (cur, old_) => old_ > 0 ? ((cur - old_) / old_ * 100) : null;
    const di = dl(st.income, pv.income), dOut = dl(st.costs + st.spendTotal, pv.costs + pv.spendTotal), dNet = dl(net, pnet);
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
          <div class="sc a"><div class="l">${tr("pr_income")}</div><div class="v num">${num(st.income)} ${DA}</div></div>
          <div class="sc n"><div class="l">${tr("pr_costs")}</div><div class="v num">${num(st.costs)} ${DA}</div></div>
          <div class="sc"><div class="l">${tr("pr_net")}</div><div class="v num" style="color:${net >= 0 ? "var(--a)" : "var(--dn)"}">${num(net)} ${DA}</div></div>
        </div>
        <div class="kick-row"><span>${tr("k_vs")} · ${monthName(prev)}</span><i></i></div>
        <div class="chart-card" style="margin-bottom:26px">
          <div class="dl"><span class="k">${tr("dl_in")}</span><span class="${di === null ? "" : di >= 0 ? "up" : "dn"}">${arrow(di)}</span></div>
          <div class="dl"><span class="k">${tr("dl_out")}</span><span class="${dOut === null ? "" : dOut >= 0 ? "dn" : "up"}">${arrow(dOut)}</span></div>
          <div class="dl"><span class="k">${tr("dl_net")}</span><span class="${dNet === null ? "" : dNet >= 0 ? "up" : "dn"}">${arrow(dNet)}</span></div>
        </div>
        <div class="kick-row"><span>${tr("k_wallets4")} · ${tr("dist_of")}/${tr("spend_of")} · ${monthName(m)}</span><i></i></div>
        <div class="env-tbl chart-card" style="padding:6px 16px 2px">
          <div class="et head"><span></span><span>${tr("dist_of")}</span><span>${tr("spend_of")}</span></div>
          ${WALLETS.map((b) => {
            const isInv = b.id === "invest";
            const dist = st.dist[b.id] || 0;
            const spend = isInv ? st.spend.pot : st.spend[b.id] || 0;
            return `<div class="et"><b>${bn(b)} <span class="num" style="color:var(--dim);font-size:11px">${b.pct}%</span></b>
              <span class="c num">${num(dist)}</span><span class="c num" style="color:${spend > 0 ? "var(--dn)" : "inherit"}">${num(spend)}</span></div>`;
          }).join("")}
        </div>
        <div class="kick-row" style="margin-top:26px"><span>${tr("k_top")}</span><i></i></div>
        <div class="rows">${st.tops.length ? st.tops.slice(0, 5).map((t, i) => `
          <div class="row-op"><span class="ic exp">${i + 1}</span>
            <span class="mid"><b>${t.cat ? `${tr("row_cost")} · ${catName(t.cat)}` : walletName(t.wallet)}</b>
            <span>${esc(t.note || tr("no_note"))} · ${new Date(t.ts).toLocaleDateString(LO())}</span></span>
            <span class="amt num exp">−${num(t.amt)} ${DA}</span></div>`).join("") : `<div class="empty">${tr("empty_exp")}</div>`}
        </div>
        <div class="kick-row" style="margin-top:26px"><span>${tr("k_daily")}</span><i></i></div>
        <div class="chart-card"><div class="head"><b>${tr("chart_head")}</b>
          <span class="legend"><span><i style="background:var(--a)"></i>${tr("lg_in")}</span><span><i style="background:var(--bar2)"></i>${tr("lg_out")}</span></span></div>
          <svg class="chart" id="rchart" viewBox="0 0 1120 150" preserveAspectRatio="none"></svg>
        </div>
        ${isFuture || (st.income === 0 && st.spendTotal === 0 && st.dists === 0) ? `<div class="empty">${tr("empty_month").replace("{m}", monthName(m))}</div>` : ""}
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
      <section class="sec"><div class="kick-row"><span>${tr("k_all")}</span><i></i><b class="num">${visibleRecs().length}</b></div>
        <div class="ops-tools">
          <input id="ops-q" class="fld" placeholder="${tr("q_ph")}" value="${esc(OPS_Q)}">
          <select id="ops-f" class="fld">
            <option value="all">${tr("f_all")}</option>
            <option value="inc">${tr("f_inc")}</option>
            <option value="exp">${tr("f_exp")}</option>
            <option value="dist">${tr("row_dist")}</option>
            <option value="asset">${tr("add_gold_ttl")} + ${tr("add_stock_ttl")}</option>
            ${WALLETS.map((b) => `<option value="w:${b.id}">${bn(b)}</option>`).join("")}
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
      let list = visibleRecs().filter((r) => {
        if (OPS_F === "inc" && r.t !== "inc") return false;
        if (OPS_F === "exp" && r.t !== "exp") return false;
        if (OPS_F === "dist" && r.t !== "dist") return false;
        if (OPS_F === "asset" && !["gold", "stock"].includes(r.t)) return false;
        if (OPS_F.startsWith("w:")) {
          const w = window.KZLedger ? KZLedger.expWallet(r) : null;
          if (r.t === "exp" && w !== OPS_F.slice(2)) return false;
          if (r.t === "dist" && (OPS_F.slice(2) === "invest" ? !(r.w?.invest > 0) : !(r.w?.[OPS_F.slice(2)] > 0))) return false;
        }
        if (q && !(r.note || "").toLowerCase().includes(q) && !String(r.amt).includes(q) && !(r.sym || "").toLowerCase().includes(q)) return false;
        return true;
      });
      const boxOps = $("#ops-all");
      if (!list.length) { boxOps.innerHTML = `<div class="empty">${tr("empty_results")}</div>`; return; }
      let html = "", lastDay = "";
      for (const r of list) {
        const d = new Date(r.ts);
        const dayK = d.toLocaleDateString(LO(), { weekday: "long", day: "numeric", month: "long" });
        if (dayK !== lastDay) { html += `<div class="day-h">${dayK}</div>`; lastDay = dayK; }
        html += opRow(r);
      }
      boxOps.innerHTML = html;
      wireDel();
    }
  }

  /* ─── تسجيل أي سجل: محلي مشفر فوراً ثم سحابة أو طابور ─── */
  async function pushRec(rec) {
    const cid = hex2(12);
    rec.cid = cid;
    RECS = [{ id: "local:" + cid, ts: rec.ts || Date.now(), ...rec }, ...RECS];
    await saveLocal();
    if (ONLINE && KEY) {
      try {
        const { iv, ct } = await encRec(rec);
        const r = await api("/rec", { method: "POST", body: { iv, ct, cid } });
        const rec2 = RECS.find((x) => x.cid === cid);
        if (rec2) { rec2.id = r.id; rec2.ts = r.ts; delete rec2.cid; }
        await saveLocal();
        loadRates().then(() => { if (PAGE) renderPage(); }).catch(() => {});
      } catch (e) {
        if (!(e.status === 409 || e.status === 404)) QUEUE.push({ t: "add", rec, cid });
      }
    } else QUEUE.push({ t: "add", rec, cid });
    netBanner();
  }

  /* ─── الإضافة — أربعة أنماط: دخل / مصروف / ذهب / أسهم ─── */
  function openAdd(tab, preset) {
    tab = tab || "inc";
    preset = preset || {};
    const root = $("#modal-root");
    const tabsHtml = [["inc", tr("add_inc_ttl")], ["exp", tr("add_exp_ttl")], ["gold", tr("add_gold_ttl")], ["stock", tr("add_stock_ttl")]]
      .map(([id, lbl]) => `<button id="mt-${id}" class="${id === tab ? "on" : ""}">${lbl}</button>`).join("");
    root.innerHTML = `<div class="sheet-wrap on"><div class="sheet-bd" id="bd"></div>
      <div class="sheet"><div class="grabber"></div>
      <h3 id="ttl"></h3>
      <div class="tabs">${tabsHtml}</div>
      <div id="mbody"></div>
      <div class="err" id="merr"></div>
      <button class="btn" id="msave"></button></div></div>`;
    const close = () => { root.innerHTML = ""; };
    $("#bd").onclick = close;
    const DA = curSym("DZD");
    let mode = tab;
    const render = () => {
      $$(".tabs button").forEach((b) => b.classList.toggle("on", b.id === "mt-" + mode));
      const B = $("#mbody");
      const curSel = `<select id="f-cur" class="fld"><option value="DZD">${tr("cur_dzd")}</option><option value="USD">${tr("cur_usd")}</option><option value="EUR">${tr("cur_eur")}</option></select>`;
      if (mode === "inc") {
        $("#ttl").textContent = tr("ttl_inc");
        $("#msave").textContent = tr("save_btn");
        B.innerHTML = `<input id="f-amt" class="fld num" type="number" inputmode="decimal" step="0.01" min="0" placeholder="${tr("amt_ph")}">
          ${curSel}<input id="f-note" class="fld" placeholder="${tr("note_ph")}">
          <div class="split-preview" id="f-pv" style="display:none"></div>`;
        $("#f-amt").focus();
      } else if (mode === "exp") {
        $("#ttl").textContent = tr("ttl_exp");
        $("#msave").textContent = tr("save_btn");
        const st = LS();
        const balOf = (id) => id === "projects" ? st.projCash : id === "pot" ? st.pot : st.wallets[id] || 0;
        B.innerHTML = `<div class="kick-mini">${tr("exp_dest")}</div>
          <select id="f-dest" class="fld">
            <option value="projects" ${preset.wallet === "projects" ? "selected" : ""}>${tr("dest_cost")}</option>
            <option value="w" ${preset.wallet && preset.wallet !== "projects" ? "selected" : ""}>${tr("dest_wallet")}</option>
          </select>
          <select id="f-cat" class="fld" style="display:${preset.wallet === "projects" ? "block" : "none"}">
            ${CATS.map((c) => `<option value="${c}">${catName(c)}</option>`).join("")}
          </select>
          <select id="f-wallet" class="fld" style="display:${preset.wallet && preset.wallet !== "projects" ? "block" : "none"}">
            ${["dev", "home", "personal", "pot"].map((w) => `<option value="${w}" ${preset.wallet === w ? "selected" : ""}>${walletName(w)} — ${tr("wallet_bal")}: ${num(balOf(w))} ${DA}</option>`).join("")}
          </select>
          <input id="f-amt" class="fld num" type="number" inputmode="decimal" step="0.01" min="0" placeholder="${tr("amt_ph")}">
          ${curSel}<input id="f-note" class="fld" placeholder="${tr("note_ph")}">
          <div class="err" id="f-warn"></div>`;
      } else if (mode === "gold") {
        $("#ttl").textContent = tr("add_gold_ttl");
        $("#msave").textContent = tr("save_btn");
        B.innerHTML = `<select id="f-op" class="fld">
            <option value="buy">${tr("gop_buy")}</option><option value="sell">${tr("gop_sell")}</option><option value="price">${tr("gop_price")}</option>
          </select>
          <div id="g-fields"></div>`;
        const gf = () => {
          const op = $("#f-op").value;
          $("#g-fields").innerHTML = op === "buy"
            ? `<input id="f-grams" class="fld num" type="number" step="0.01" min="0" placeholder="${tr("grams_lbl")}">
               <select id="f-karat" class="fld"><option value="24">24</option><option value="21" selected>21</option><option value="18">18</option></select>
               <input id="f-cost" class="fld num" type="number" step="0.01" min="0" placeholder="${tr("cost_lbl")}">`
            : op === "sell"
            ? `<input id="f-grams" class="fld num" type="number" step="0.01" min="0" placeholder="${tr("grams_lbl")}">
               <input id="f-proceeds" class="fld num" type="number" step="0.01" min="0" placeholder="${tr("proceeds_lbl")}">`
            : `<input id="f-gprice" class="fld num" type="number" step="0.01" min="0" placeholder="${tr("gold_price_lbl")}">`;
        };
        $("#f-op").onchange = gf;
        gf();
      } else {
        $("#ttl").textContent = tr("add_stock_ttl");
        $("#msave").textContent = tr("save_btn");
        B.innerHTML = `<select id="f-op" class="fld">
            <option value="buy">${tr("sop_buy")}</option><option value="sell">${tr("sop_sell")}</option><option value="div">${tr("sop_div")}</option><option value="price">${tr("sop_price")}</option>
          </select>
          <div id="s-fields"></div>`;
        const sf = () => {
          const op = $("#f-op").value;
          $("#s-fields").innerHTML = op === "buy"
            ? `<input id="f-sym" class="fld" placeholder="${tr("sym_lbl")}">
               <input id="f-qty" class="fld num" type="number" step="0.000001" min="0" placeholder="${tr("qty_lbl")}">
               <input id="f-price" class="fld num" type="number" step="0.01" min="0" placeholder="${tr("price_lbl")}">
               <select id="f-scur" class="fld"><option value="USD">USD $</option><option value="DZD">${tr("cur_dzd")}</option></select>`
            : op === "sell"
            ? `<input id="f-sym" class="fld" placeholder="${tr("sym_lbl")}">
               <input id="f-qty" class="fld num" type="number" step="0.000001" min="0" placeholder="${tr("qty_lbl")}">
               <input id="f-price" class="fld num" type="number" step="0.01" min="0" placeholder="${tr("price_lbl")}">
               <select id="f-scur" class="fld"><option value="USD">USD $</option><option value="DZD">${tr("cur_dzd")}</option></select>`
            : op === "div"
            ? `<input id="f-sym" class="fld" placeholder="${tr("sym_lbl")}">
               <input id="f-amt2" class="fld num" type="number" step="0.01" min="0" placeholder="${tr("amt_ph")}">
               <select id="f-scur" class="fld"><option value="USD">USD $</option><option value="DZD">${tr("cur_dzd")}</option></select>`
            : `<input id="f-sym" class="fld" placeholder="${tr("sym_lbl")}">
               <input id="f-price" class="fld num" type="number" step="0.01" min="0" placeholder="${tr("price_lbl")}">
               <select id="f-scur" class="fld"><option value="USD">USD $</option><option value="DZD">${tr("cur_dzd")}</option></select>`;
        };
        $("#f-op").onchange = sf;
        sf();
      }
    };
    $$(".tabs button").forEach((b) => { b.onclick = () => { mode = b.id.replace("mt-", ""); render(); }; });
    render();
    $("#msave").onclick = async () => {
      const err = $("#merr");
      err.textContent = "";
      try {
        if (mode === "inc") {
          const a = parseFloat($("#f-amt").value);
          if (!(a > 0)) throw tr("err_amt");
          await pushRec({ t: "inc", area: "projects", cur: $("#f-cur").value, amt: a, note: $("#f-note").value.trim().slice(0, 120) });
          const s2 = LS();
          if (s2.available > 0.005) await pushRec({ t: "dist", total: Math.round(s2.available * 100) / 100, w: KZLedger.distribute(s2.available, s2.pcts), pcts: { ...s2.pcts } });
          toast(tr("toast_inc2"));
        } else if (mode === "exp") {
          const a = parseFloat($("#f-amt").value);
          if (!(a > 0)) throw tr("err_amt");
          const dest = $("#f-dest").value;
          const rec = { t: "exp", cur: $("#f-cur").value, amt: a, note: $("#f-note").value.trim().slice(0, 120) };
          if (dest === "projects") { rec.wallet = "projects"; rec.cat = $("#f-cat").value; }
          else rec.wallet = $("#f-wallet").value;
          await pushRec(rec);
          toast(tr("toast_exp"));
        } else if (mode === "gold") {
          const op = $("#f-op").value;
          if (op === "buy") {
            const g = parseFloat($("#f-grams").value), k = parseInt($("#f-karat").value, 10), cost = parseFloat($("#f-cost").value);
            if (!(g > 0) || !(cost > 0)) throw tr("err_amt");
            await pushRec({ t: "gold", op: "buy", grams: g, karat: k, cost });
          } else if (op === "sell") {
            const g = parseFloat($("#f-grams").value), p = parseFloat($("#f-proceeds").value);
            if (!(g > 0)) throw tr("err_amt");
            await pushRec({ t: "gold", op: "sell", grams: g, proceeds: p || 0 });
          } else {
            const p = parseFloat($("#f-gprice").value);
            if (!(p > 0)) throw tr("err_amt");
            await pushRec({ t: "gprice", price: p });
          }
          toast(tr("toast_rec"));
        } else {
          const op = $("#f-op").value;
          const sym = ($("#f-sym")?.value || "").trim().toUpperCase();
          if (op !== "div" && !sym) throw tr("err_amt");
          if (op === "buy" || op === "sell") {
            const q = parseFloat($("#f-qty").value), p = parseFloat($("#f-price").value);
            if (!(q > 0) || !(p > 0)) throw tr("err_amt");
            await pushRec({ t: "stock", op, sym, qty: q, price: p, cur: $("#f-scur").value });
          } else if (op === "div") {
            const a = parseFloat($("#f-amt2").value);
            if (!(a > 0)) throw tr("err_amt");
            await pushRec({ t: "stock", op: "div", sym, amt: a, cur: $("#f-scur").value });
          } else {
            const p = parseFloat($("#f-price").value);
            if (!(p > 0)) throw tr("err_amt");
            await pushRec({ t: "stock", op: "price", sym, price: p, cur: $("#f-scur").value });
          }
          toast(tr("toast_rec"));
        }
        close();
        renderApp();
      } catch (m) { err.textContent = m; }
    };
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
