/* ═══ VITOSITES UI — الوكيل ينتظر في الواجهة ويدردش بذكاء (منصة عالمية) ═══
   الإنجليزية افتراضية + العربية (قرار المالك) — دردشة حرة ← «أنشئ لي» ← القوالب الثلاثة ← الأسئلة ← البناء */
"use strict";
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const S = { user: JSON.parse(sessionStorage.getItem("vs_user") || "null"), csrf: sessionStorage.getItem("vs_csrf") || "" };
let PRICES = { essential: 0, pro: 0, super: 0 };
const PL = { essential: "Essential", pro: "PRO", super: "THE SUPER" };
const WA = "213777845635";

/* ─── اللغة: الإنجليزية افتراضياً ─── */
let LANG = localStorage.getItem("vs_lang") === "ar" ? "ar" : "en";
const T = {
  en: {
    greet: "Hey! I'm VITO's agent 👋 Tell me about your business — or tap the button below and I'll build you a world-class site in minutes.",
    inputPh: "Type your message…", send: "Send", create: "Create my website",
    dash: "Dashboard", logout: "Logout",
    plansTitle: "Plans — monthly, or several months in one payment",
    perMo: "/mo", planBtn: "Try it, then activate",
    featE: ["Elegant Essential identity", "6 gallery images", "1 Instagram reel", "Phone uploads"],
    featP: ["All three identities", "12 images + multiple reels", "Priority build", "Your logo & colors"],
    featS: ["Everything in PRO", "THE SUPER golden glow", "Unlimited edits", "Direct studio support"],
    trialOnce: "One 10-minute live trial per site — at zero it locks and shows a WhatsApp checkout.",
    heroTitle: "Your website, built while you chat.",
    heroSub: "VITO's agent asks about your business, designs a world-class site, and puts it live with a free 10-minute trial — no signup, no card.",
    hp1: "Agent-built in minutes — English & Arabic",
    hp2: "Free 10-minute live trial on a real public link",
    hp3: "Monthly plans — activate by WhatsApp in one message",
    howEyebrow: "How it works", howTitle: "From chat to a live site in four steps",
    s1t: "Chat with the agent", s1d: "Tell it about your business in your language. It asks the right questions — no forms, no jargon.",
    s2t: "Pick a template, answer quickly", s2d: "Three world-class identities. Upload your photos straight from your phone.",
    s3t: "Go live for 10 free minutes", s3d: "A real public link with a server-side countdown — share it everywhere.",
    s4t: "Activate when you love it", s4d: "One WhatsApp message to the studio. Monthly, or 3/6/12 months in one payment.",
    whoTitle: "Who it's for",
    whoD: "Freelancers, agencies, shops and studios — anyone who needs a premium site today, not next month.",
    plansEyebrow: "Pricing", popular: "MOST CHOSEN",
    faqEyebrow: "FAQ", faqTitle: "Questions, answered",
    faq1q: "Is the trial really free?", faq1a: "Yes — a full live site on a real public link for 10 minutes, once per site. No signup, no card.",
    faq2q: "What happens when the countdown hits zero?", faq2a: "The site locks server-side and shows a WhatsApp checkout screen. Your content is saved — activation reopens it instantly.",
    faq3q: "How do I pay?", faq3a: "Message the studio on WhatsApp: monthly, or 3/6/12 months at once. The owner grants your plan immediately.",
    footNote: "World-class websites, built by an agent.",
    tplHint: "Perfect! Pick your identity — each template is a full world-class look. Then I'll ask you a few quick questions.",
    tplTitle: "Pick your template", choose: "Choose",
    building: "⏳ Building your site…", build: "🚀 Build my site now", buildNote: "Your 10-minute live trial starts the second I finish — ready?",
    upload: "📷 Add your photos (up to 6)",
    successTitle: "🎉 Your site is ready — world-class!", shareHint: "Your live link — share it everywhere during the trial:",
    copy: "Copy", activate: "Activate via WhatsApp ←", claimHint: "Site code to claim after signing up:",
    claimIt: "I have an account — claim my site",
    brainNote: "✍️ Your copy was written by the agent's real brain — no generic templates.",
    chatErr: "Connection hiccup — send that again?", err: "Something broke — try again",
    trialUsed: "Today's builds are used up — come back tomorrow 🙏",
    authL: "Welcome back", authR: "New account", email: "Email", pass: "Password", nameL: "Your name",
    doLogin: "Login", doReg: "Create account", swToReg: "No account yet — create one", swToLogin: "Have an account — login",
    passHint: "Fill the fields — password 6+ chars", eExists: "Email already used", eBad: "Wrong credentials", eMany: "Too many attempts — wait a bit",
    mine: "My sites", open: "Open", edit: "Edit", live: "live", trialLive: "live trial", locked: "Locked 🔒", ends: "Ends:",
    trialHintS: "Locks at zero — activate via WhatsApp", lockHint: "Awaiting studio activation",
    claimTitle: "Claim a site prepared for you", claimPh: "Site code (8 chars)", claimBtn: "Claim",
    claimOK: "Site claimed ✓", claimDup: "Owned by another account", claimNF: "Code not found",
    claimNone: "No sites yet — build your first with the agent, or claim one by code.",
    newSite: "🚀 New site with the agent",
    eTitle: "Site name", eTag: "Tagline", eAbout: "About us", eSvc: "Services (one per line)",
    ePhone: "Clients' WhatsApp (intl)", eIG: "Instagram link", eReels: "Reels links (one per line)",
    eTpl: "Template", ePhotos: "Photos (upload from your phone)", eSave: "Save & publish", saved: "Saved & published ✓",
    eUp: "📷 Add photos", upFail: "Upload failed — try a smaller image", saveFail: "Save failed — try again",
    editOf: "Edit:", copied: "Link copied",
  },
  ar: {
    greet: "أهلاً! أنا الوكيل 👋 من فيتو بيت — حدثني عن نشاطك، أو اضغط الزر بالأسفل وأبني لك موقعاً بمستوى الشركات العالمية في دقائق.",
    inputPh: "اكتب رسالتك…", send: "إرسال", create: "أنشئ موقعي",
    dash: "لوحتي", logout: "خروج",
    plansTitle: "الباقات — شهرياً، أو عدة أشهر دفعة واحدة",
    perMo: "/شهر", planBtn: "جرّب ثم فعّل",
    featE: ["هوية Essential الفخمة", "6 صور معرض", "ريل إنستغرام", "رفع مباشر من الهاتف"],
    featP: ["القوالب الثلاثة كاملة", "12 صورة + ريلز متعددة", "أولوية في البناء", "شعارك وألوانك"],
    featS: ["كل شيء في PRO", "توهج THE SUPER الذهبي", "تعديلات غير محدودة", "دعم مباشر مع الاستوديو"],
    trialOnce: "تجربة حية 10 دقائق مرة واحدة لكل موقع — عند الصفر يُقفل وتظهر شاشة واتساب.",
    heroTitle: "موقعك يُبنى وأنت تتحادث.",
    heroSub: "وكيل فيتو يسألك عن نشاطك، يصمم موقعاً بمستوى الشركات العالمية، ويطلعه حياً بتجربة مجانية 10 دقائق — بلا تسجيل وبلا بطاقة.",
    hp1: "يبنيه الوكيل في دقائق — بالعربية والإنجليزية",
    hp2: "تجربة حية مجانية 10 دقائق برابط علني حقيقي",
    hp3: "اشتراك شهري — التفعيل برسالة واتساب واحدة",
    howEyebrow: "كيف تعمل", howTitle: "من الدردشة إلى موقع حي في أربع خطوات",
    s1t: "تحادث الوكيل", s1d: "حدّثه عن نشاطك بلغتك. يسألك الأسئلة الصحيحة — بلا استمارات ولا مصطلحات.",
    s2t: "اختر قالباً وأجب بسرعة", s2d: "ثلاث هويات عالمية. ارفع صورك من هاتفك مباشرة.",
    s3t: "ينطلق حياً 10 دقائق مجاناً", s3d: "رابط علني حقيقي بعدّاد خادمي — شاركه في كل مكان.",
    s4t: "فعّل عندما يعجبك", s4d: "رسالة واتساب واحدة للاستوديو. شهرياً، أو 3/6/12 شهراً دفعة واحدة.",
    whoTitle: "لمن هذه المنصة؟",
    whoD: "الفريلانسرز والوكالات والمتاجر والاستوديوهات — كل من يحتاج موقعاً بريميم اليوم لا الشهر القادم.",
    plansEyebrow: "الأسعار", popular: "الأكثر اختياراً",
    faqEyebrow: "أسئلة", faqTitle: "أسئلتك، مجابة",
    faq1q: "هل التجربة مجانية فعلاً؟", faq1a: "نعم — موقع حي كامل برابط علني حقيقي لمدة 10 دقائق، مرة واحدة لكل موقع. بلا تسجيل وبلا بطاقة.",
    faq2q: "ماذا يحدث عند وصول العدّاد للصفر؟", faq2a: "يُقفل الموقع خادمياً وتظهر شاشة تفعيل عبر واتساب. محتواك محفوظ — والتفعيل يفتحه فوراً.",
    faq3q: "كيف أدفع؟", faq3a: "راسل الاستوديو على واتساب: شهرياً، أو 3/6/12 شهراً دفعة واحدة. المالك يمنح باقتك فوراً.",
    footNote: "مواقع بمستوى عالمي، يبنيها الوكيل.",
    tplHint: "ممتاز! اختر هويتك — كل قالب عالمي كامل. بعدها أسألك بضعة أسئلة سريعة.",
    tplTitle: "اختر قالبك", choose: "اختر",
    building: "⏳ الوكيل يبني موقعك…", build: "🚀 ابنِ موقعي الآن", buildNote: "تجربتك الحية 10 دقائق تبدأ لحظة انتهاء البناء — جاهز؟",
    upload: "📷 أضف صورك (حتى 6)",
    successTitle: "🎉 موقعك جاهز — بمستوى عالمي!", shareHint: "رابطك الحي — شاركه في كل مكان أثناء التجربة:",
    copy: "نسخ", activate: "فعّل عبر واتساب ←", claimHint: "رمز موقعك للادّعاء بعد إنشاء الحساب:",
    claimIt: "لدي حساب — ادّعِ موقعي",
    brainNote: "✍️ نصوص موقعك كتبها عقل الوكيل الحقيقي — لا قوالب جاهزة.",
    chatErr: "خطأ اتصال — أعد الإرسال؟", err: "خطأ — حاول مجدداً",
    trialUsed: "بناءات اليوم انتهت — عد غداً 🙏",
    authL: "أهلاً بعودتك", authR: "حساب جديد", email: "البريد", pass: "كلمة السر", nameL: "اسمك",
    doLogin: "دخول", doReg: "إنشاء الحساب", swToReg: "ليس لدي حساب — إنشاء واحد", swToLogin: "لدي حساب — دخول",
    passHint: "أكمل الحقول — كلمة السر 6 أحرف فأكثر", eExists: "البريد مستعمل مسبقاً", eBad: "بيانات غير صحيحة", eMany: "محاولات كثيرة — انتظر قليلاً",
    mine: "مواقعي", open: "فتح", edit: "تحرير", live: "حي", trialLive: "تجربة حية", locked: "مقفل 🔒", ends: "ينتهي:",
    trialHintS: "يقفل عند الصفر — فعّل عبر واتساب", lockHint: "بانتظار تفعيل الاستوديو",
    claimTitle: "ادّعاء موقع جُهّز لك", claimPh: "رمز الموقع (8 أحرف)", claimBtn: "ادّعِ",
    claimOK: "أُلحق الموقع بحسابك ✓", claimDup: "الموقع مملوك لحساب آخر", claimNF: "رمز غير موجود",
    claimNone: "لا مواقع بعد — ابنِ أول موقعك مع الوكيل، أو ادّعِ موقعك برمزه.",
    newSite: "🚀 موقع جديد مع الوكيل",
    eTitle: "اسم الموقع", eTag: "السطر التعريفي", eAbout: "من نحن", eSvc: "الخدمات (سطر لكل خدمة)",
    ePhone: "واتساب الزبائن (دولي)", eIG: "رابط إنستغرام", eReels: "روابط الريلز (رابط بسطر)",
    eTpl: "القالب", ePhotos: "الصور (رفع مباشر من هاتفك)", eSave: "حفظ ونشر", saved: "حُفظ ونُشر ✓",
    eUp: "📷 أضف صوراً", upFail: "رفع فشل — حاول أصغر حجماً", saveFail: "الحفظ فشل — حاول مجدداً",
    editOf: "تحرير:", copied: "نُسخ الرابط",
  },
};
const t = (k) => (T[LANG] && T[LANG][k] !== undefined ? T[LANG][k] : T.en[k] !== undefined ? T.en[k] : k);
const applyLang = () => { document.documentElement.lang = LANG; document.documentElement.dir = LANG === "ar" ? "rtl" : "ltr"; };
function setLang(l) { LANG = l; localStorage.setItem("vs_lang", l); applyLang(); render(); }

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
const toast = (m) => { const el = $("#toast"); el.textContent = m; el.classList.add("on"); setTimeout(() => el.classList.remove("on"), 2600); };
const vibrate = (p = 8) => { try { navigator.vibrate && navigator.vibrate(p); } catch {} };
const money = (n) => new Intl.NumberFormat(LANG === "ar" ? "fr-DZ" : "en-US").format(n) + (LANG === "ar" ? " دج" : " DZD");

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
    if (r.user) sessionStorage.setItem("vs_user", JSON.stringify(r.user)); else sessionStorage.removeItem("vs_user");
    if (r.csrf) sessionStorage.setItem("vs_csrf", r.csrf);
    return r;
  } catch { S.user = null; sessionStorage.removeItem("vs_user"); return null; }
}
async function render() {
  applyLang();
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

/* ═══ الرئيسية: الوكيل يدردش في الواجهة — منصة عالمية ═══ */
const INTENT = /(create|build|website|web ?site|my site|template|get started|أنشئ|ابني|ابنِ|ابدأ|موقع|قالب|جاهز)/i;
rr("", async () => {
  try { const r = await api("/api/prices"); PRICES = r.prices; } catch {}
  view.innerHTML = `
  <header class="top">
    <span class="brand" data-home>VITO<b>SITES</b></span>
    <span class="sp"></span>
    <div class="lang-sw" role="group"><button data-l="en" class="${LANG === "en" ? "on" : ""}">EN</button><button data-l="ar" class="${LANG === "ar" ? "on" : ""}">ع</button></div>
    <a class="btn ghost sm" href="#/dash">${esc(t("dash"))}</a>
  </header>
  <section class="hero">
    <div class="hero-inner">
      <div class="hero-copy">
        <span class="eyebrow">VITO BYTE STUDIO</span>
        <h1>${esc(t("heroTitle"))}</h1>
        <p class="hero-sub">${esc(t("heroSub"))}</p>
        <ul class="hero-points">
          <li>${esc(t("hp1"))}</li>
          <li>${esc(t("hp2"))}</li>
          <li>${esc(t("hp3"))}</li>
        </ul>
        <div class="chat-actions"><button class="btn primary big" id="c-create">🚀 ${esc(t("create"))}</button></div>
      </div>
      <div>
        <div class="chatbig" id="chat"></div>
        <div class="chatrow">
          <input id="c-in" class="input" placeholder="${esc(t("inputPh"))}" autocomplete="off"/>
          <button class="btn primary" id="c-send">${esc(t("send"))}</button>
        </div>
      </div>
    </div>
  </section>
  <section class="sec band">
    <p class="eyebrow-row">${esc(t("howEyebrow"))}</p>
    <h2>${esc(t("howTitle"))}</h2>
    <div class="steps">
      ${[["1", "s1t", "s1d"], ["2", "s2t", "s2d"], ["3", "s3t", "s3d"], ["4", "s4t", "s4d"]].map(([n, tt, dd]) => `
      <div class="step"><span class="n">${n}</span><b>${esc(t(tt))}</b><p>${esc(t(dd))}</p></div>`).join("")}
    </div>
  </section>
  <section class="sec">
    <div class="who">
      <b>${esc(t("whoTitle"))}</b>
      <p>${esc(t("whoD"))}</p>
    </div>
  </section>
  <section class="sec band">
    <p class="eyebrow-row">${esc(t("plansEyebrow"))}</p>
    <h2>${esc(t("plansTitle"))}</h2>
    <div class="plans">
      ${["essential", "pro", "super"].map((k) => `
      <div class="plan ${k === "super" ? "super" : ""}">
        ${k === "pro" ? `<span class="tag">${esc(t("popular"))}</span>` : ""}
        <b class="pn">${PL[k]}</b>
        <span class="pp">${money(PRICES[k] || 0)}<i>${esc(t("perMo"))}</i></span>
        <ul>${(t("feat" + (k === "essential" ? "E" : k === "pro" ? "P" : "S")) || []).map((f) => `<li>${esc(f)}</li>`).join("")}</ul>
        <button class="btn ${k === "super" ? "gold" : "primary"}" data-plan="${k}">${esc(t("planBtn"))}</button>
      </div>`).join("")}
    </div>
    <p class="hint" style="text-align:center;margin-top:18px">${esc(t("trialOnce"))}</p>
  </section>
  <section class="sec band faq">
    <p class="eyebrow-row">${esc(t("faqEyebrow"))}</p>
    <h2>${esc(t("faqTitle"))}</h2>
    ${[["faq1q", "faq1a"], ["faq2q", "faq2a"], ["faq3q", "faq3a"]].map(([q, a]) => `<details><summary>${esc(t(q))}</summary><p>${esc(t(a))}</p></details>`).join("")}
  </section>
  <footer class="foot">VITO BYTE STUDIO © 2026 — ${esc(t("footNote"))}</footer>`;

  const chat = $("#chat");
  let SID = sessionStorage.getItem("vs_sid") || "";
  let CHATLOG = JSON.parse(sessionStorage.getItem("vs_chat") || "[]");
  let wid = "", answers = 0, images = [], TPL = "", MODE = "chat";
  const bub = (html, mine, cls) => { const d = document.createElement("div"); d.className = "bub " + (mine ? "me" : "bot") + (cls ? " " + cls : ""); d.innerHTML = html; chat.appendChild(d); chat.scrollTop = 1e6; return d; };
  const typing = (on) => { const ex = $("#tdots", chat); if (ex) ex.remove(); if (on) { const d = bub('<span class="dot"></span><span class="dot"></span><span class="dot"></span>', false, "tdots"); d.id = "tdots"; } };
  bub(esc(t("greet")));

  const sendChat = async () => {
    const inp = $("#c-in");
    const v = inp.value.trim();
    if (!v) return;
    inp.value = ""; bub(esc(v), true);
    typing(true);
    try {
      const r = await api("/api/agent/chat", { method: "POST", body: { sid: SID, text: v, lang: LANG } });
      SID = r.sid; sessionStorage.setItem("vs_sid", SID);
      CHATLOG.push(v); CHATLOG.push(r.reply || ""); CHATLOG = CHATLOG.slice(-16);
      sessionStorage.setItem("vs_chat", JSON.stringify(CHATLOG));
      typing(false); bub(esc(r.reply || ""));
      if (INTENT.test(v) && MODE === "chat") setTimeout(() => openGallery(), 650);
    } catch { typing(false); bub(esc(t("chatErr"))); }
  };
  $("#c-send").onclick = () => (MODE === "chat" ? sendChat() : sendGuided());
  $("#c-in").onkeydown = (e) => { if (e.key === "Enter") $("#c-send").click(); };
  view.addEventListener("click", (e) => {
    if (e.target.closest("[data-home]")) go("#/");
    const l = e.target.closest("[data-l]"); if (l) setLang(l.dataset.l);
    const pl = e.target.closest("[data-plan]"); if (pl) openGallery();
  });

  /* القوالب الثلاثة — تُعرض داخل الدردشة كمنصات عالمية */
  const openGallery = () => {
    if (MODE !== "chat") return;
    MODE = "templates";
    const cc = $("#c-create"); if (cc) cc.style.display = "none";
    typing(false);
    bub(`<b>${esc(t("tplTitle"))}</b><br>${esc(t("tplHint"))}`, false, "wide");
    const feats = { essential: t("featE"), pro: t("featP"), super: t("featS") };
    bub(`<div class="tpl-cards">
      ${["essential", "pro", "super"].map((k) => `
      <div class="tpl-card ${k === "super" ? "super" : ""}" data-tpl="${k}">
        <div class="mock m-${k}"><span class="mk"></span><span class="mk"></span><span class="mk"></span></div>
        <b>${PL[k]}</b>
        <ul>${(feats[k] || []).map((f) => `<li>${esc(f)}</li>`).join("")}</ul>
        <button class="btn ${k === "super" ? "gold" : "primary"} tpick" data-tpl="${k}">${esc(t("choose"))}</button>
      </div>`).join("")}
    </div>`, false, "wide");
    $$(".tpick", chat).forEach((b) => (b.onclick = () => chooseTpl(b.dataset.tpl)));
  };

  const chooseTpl = (tpl) => {
    TPL = tpl;
    MODE = "guided";
    for (const b of $$(".tpl-cards", chat)) { const p = b.closest(".bub"); if (p) p.style.opacity = ".35"; }
    startGuided();
  };

  const startGuided = async () => {
    typing(true);
    try {
      const r = await api("/api/wizard/start", { method: "POST", body: { lang: LANG } });
      wid = r.wid; answers = 0;
      typing(false); bub(esc(r.question));
    } catch { typing(false); bub(esc(t("chatErr"))); }
  };

  const sendGuided = async () => {
    const inp = $("#c-in");
    const v = inp.value.trim();
    if (!v) return;
    inp.value = ""; bub(esc(v), true);
    CHATLOG.push(v); CHATLOG = CHATLOG.slice(-16); sessionStorage.setItem("vs_chat", JSON.stringify(CHATLOG));
    if (MODE === "guided") {
      typing(true);
      try {
        const r = await api("/api/wizard/answer", { method: "POST", body: { wid, text: v } });
        answers++;
        typing(false);
        if (r.done) { bub(esc(t("buildNote"))); buildPanel(); MODE = "build"; }
        else bub(esc(r.question));
      } catch { typing(false); bub(esc(t("chatErr"))); }
    }
  };

  const buildPanel = () => {
    const d = bub(`
      <div class="chip on" style="display:inline-block">${esc(PL[TPL])}</div>
      <div style="margin:12px 0">
        <input type="file" id="c-up" accept="image/*" multiple capture="environment" hidden/>
        <button class="btn ghost" id="c-upbtn">${esc(t("upload"))}</button>
        <div id="c-prev" class="prevrow"></div>
      </div>
      <button class="btn primary big" id="c-build">${esc(t("build"))}</button>`);
    $$("#c-upbtn", chat).length; /* noop */
    d.querySelector("#c-upbtn").onclick = () => d.querySelector("#c-up").click();
    d.querySelector("#c-up").onchange = async (e) => {
      for (const f of [...e.target.files].slice(0, 6 - images.length)) {
        if (!/^image\//.test(f.type)) continue;
        const data = await compressImage(f);
        images.push(data);
        const im = document.createElement("img");
        im.src = data; im.className = "prev";
        d.querySelector("#c-prev").appendChild(im);
      }
    };
    d.querySelector("#c-build").onclick = async () => {
      const btn = d.querySelector("#c-build");
      btn.disabled = true; btn.textContent = esc(t("building"));
      chat.scrollTop = 1e6;
      try {
        const r = await api("/api/wizard/build", { method: "POST", body: { wid, template: TPL, images, chat: CHATLOG }, timeout: 90000 });
        vibrate([10, 40, 10]);
        sessionStorage.removeItem("vs_chat");
        bub(`<b>${esc(t("successTitle"))}</b><br><br>${esc(t("shareHint"))}
          <div class="linkbox"><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.url)}</a><button class="btn ghost sm" id="c-cp">${esc(t("copy"))}</button></div>
          <div class="count"><b id="c-cd">10:00</b><span>${esc(t("trialOnce"))}</span></div>
          <a class="btn primary big" href="https://wa.me/${WA}?text=${encodeURIComponent((LANG === "ar" ? "السلام عليكم استوديو VITO، جربت موقعي بالرمز " : "Hello VITO studio, I tried my site with code ") + r.code + (LANG === "ar" ? " وأريد تفعيله" : " and I want to activate it"))}" target="_blank" rel="noopener">${esc(t("activate"))}</a>
          <p class="hint">${r.brain === "ai" ? esc(t("brainNote")) + "<br>" : ""}${esc(t("claimHint"))} <b dir="ltr">${esc(r.code)}</b> — <a href="#/auth">${esc(t("claimIt"))}</a></p>`, false, "wide");
        $("#c-cp", chat).onclick = () => { navigator.clipboard?.writeText(r.url).then(() => toast(t("copied"))); };
        const end = r.trial_end;
        const cd = $("#c-cd", chat);
        const ti = setInterval(() => {
          const ms = end - Date.now();
          if (ms <= 0) { clearInterval(ti); cd.textContent = "0:00"; location.hash = "#/s/" + r.code; return; }
          cd.textContent = Math.floor(ms / 60000) + ":" + String(Math.floor((ms % 60000) / 1000)).padStart(2, "0");
        }, 500);
      } catch (ex) {
        btn.disabled = false; btn.textContent = esc(t("build"));
        toast(ex.error === "too_many" ? t("trialUsed") : t("err"));
      }
    };
  };

  $("#c-create").onclick = openGallery;
  if (sessionStorage.getItem("vs_open_gallery") === "1") { sessionStorage.removeItem("vs_open_gallery"); setTimeout(openGallery, 300); }
});

/* مسار قديم — يفتح الرئيسية والمعرض مباشرة */
rr("wizard", async () => { sessionStorage.setItem("vs_open_gallery", "1"); go("#/"); });

/* ─── المصادقة ─── */
rr("auth", async () => {
  let mode = "login";
  view.innerHTML = `<header class="top"><span class="brand" data-home>VITO<b>SITES</b></span></header><div class="page" id="ab" style="padding-top:30px"></div>`;
  const box = $("#ab");
  const k0of = async (email, pass) => {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode("vitosites:v1:" + email.toLowerCase()), iterations: 200000 }, key, 256);
    return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
  };
  const draw = () => {
    box.innerHTML = `
    <h2 style="text-align:center">${esc(mode === "login" ? t("authL") : t("authR"))}</h2>
    ${mode === "reg" ? `<div class="field"><label>${esc(t("nameL"))}</label><input class="input" id="r-name"/></div>` : ""}
    <div class="field"><label>${esc(t("email"))}</label><input class="input" id="a-email" type="email" dir="ltr"/></div>
    <div class="field"><label>${esc(t("pass"))}</label><input class="input" id="a-pass" type="password"/></div>
    <div id="a-err" style="min-height:20px"></div>
    <button class="btn primary wide" id="a-go">${esc(mode === "login" ? t("doLogin") : t("doReg"))}</button>
    <p class="hint" style="text-align:center"><a href="#/auth" id="sw">${esc(mode === "login" ? t("swToReg") : t("swToLogin"))}</a></p>`;
    $("#a-go", box).onclick = async () => {
      const email = $("#a-email", box).value.trim(), pass = $("#a-pass", box).value;
      const err = (m) => { $("#a-err", box).innerHTML = `<span class="err-text">${esc(m)}</span>`; vibrate([8, 30, 8]); };
      $("#a-err", box).innerHTML = "";
      if (!email || pass.length < 6) return err(t("passHint"));
      const btn = $("#a-go", box);
      btn.disabled = true; btn.style.opacity = ".6";
      clearTimeout(btn._bt);
      btn._bt = setTimeout(() => { btn.disabled = false; btn.style.opacity = ""; }, 22000);
      try {
        const k0 = await k0of(email, pass);
        const r = await api("/api/auth/" + (mode === "login" ? "login" : "register"), { method: "POST", body: mode === "login" ? { email, k0 } : { email, k0, name: $("#r-name", box)?.value.trim() || email.split("@")[0] } });
        S.csrf = r.csrf; S.user = r.user;
        sessionStorage.setItem("vs_csrf", r.csrf); sessionStorage.setItem("vs_user", JSON.stringify(r.user));
        go("#/dash");
      } catch (ex) {
        err(ex.error === "exists" ? t("eExists") : ex.error === "invalid" ? t("eBad") : ex.error === "too_many" ? t("eMany") : t("err"));
      } finally { btn.disabled = false; btn.style.opacity = ""; clearTimeout(btn._bt); }
    };
  };
  box.addEventListener("input", () => { const el = $("#a-err", box); if (el && el.innerHTML) el.innerHTML = ""; });
  box.addEventListener("click", (e) => { if (e.target.closest("[data-home]")) go("#/"); if (e.target.closest("#sw")) { e.preventDefault(); mode = mode === "login" ? "reg" : "login"; draw(); } });
  draw();
});

/* ─── لوحة العميل ─── */
rr("dash", async () => {
  if (!S.user) { const r = await me(); if (!r?.user) { go("#/auth"); return; } }
  const r = await api("/api/me");
  const sites = r.sites || [];
  view.innerHTML = `
  <header class="top"><span class="brand" data-home>VITO<b>SITES</b></span><span class="sp"></span><span class="title">${esc(t("mine"))}</span><button class="btn ghost sm" id="lo">${esc(t("logout"))}</button></header>
  <div class="page">
    ${sites.length ? sites.map((x) => {
      const active = x.plan_expires_at && Date.now() < x.plan_expires_at;
      const trial = x.trial_started_at && Date.now() <= x.trial_started_at + 10 * 60000;
      return `<div class="sitecard">
        <div class="sc-h"><b>${esc(x.title || x.code)}</b><span class="badge ${active ? "on" : "off"}">${esc(active ? PL[x.plan_id] + " — " + t("live") : trial ? t("trialLive") : t("locked"))}</span></div>
        <p class="hint">${active ? esc(t("ends")) + " " + new Date(x.plan_expires_at).toLocaleDateString(LANG === "ar" ? "ar-DZ" : "en-GB") : trial ? esc(t("trialHintS")) : esc(t("lockHint"))}</p>
        <div class="row"><a class="btn ghost" href="/s/${x.code}" target="_blank">${esc(t("open"))}</a><a class="btn ghost" href="#/edit/${x.code}">${esc(t("edit"))}</a></div>
      </div>`;
    }).join("") : `<p class="hint">${esc(t("claimNone"))}</p>`}
    <h2 style="margin-top:26px">${esc(t("claimTitle"))}</h2>
    <div class="row"><input class="input" id="cl-code" placeholder="${esc(t("claimPh"))}" dir="ltr" size="12"/><button class="btn primary" id="cl-go">${esc(t("claimBtn"))}</button></div>
    <div id="cl-msg" class="msg"></div>
    <button class="btn primary big" style="margin-top:22px" id="nw">${esc(t("newSite"))}</button>
  </div>`;
  view.addEventListener("click", (e) => {
    if (e.target.closest("[data-home]")) go("#/");
    if (e.target.closest("#lo")) api("/api/auth/logout", { method: "POST" }).finally(() => { S.user = null; S.csrf = ""; sessionStorage.clear(); go("#/"); });
    if (e.target.closest("#nw")) { sessionStorage.setItem("vs_open_gallery", "1"); go("#/"); }
  });
  $("#cl-go").onclick = async () => {
    const code = $("#cl-code").value.trim().toLowerCase();
    try { await api("/api/site/claim", { method: "POST", body: { code } }); toast(t("claimOK")); render(); }
    catch (e) { $("#cl-msg").textContent = e.error === "already_owned" ? t("claimDup") : e.error === "not_found" ? t("claimNF") : t("err"); }
  };
});

/* ─── محرر الموقع ─── */
rr("edit/:code", async (p) => {
  if (!S.user) { const r = await me(); if (!r?.user) { go("#/auth"); return; } }
  let site;
  try { site = (await api("/api/site/" + p.code)).site; } catch { toast(t("claimNF")); go("#/dash"); return; }
  const d = site.data || {};
  view.innerHTML = `
  <header class="top"><span class="brand" data-home>VITO<b>SITES</b></span><span class="sp"></span><span class="title">${esc(t("editOf"))} ${esc(site.title)}</span></header>
  <div class="page">
    <div class="field"><label>${esc(t("eTitle"))}</label><input class="input" id="e-title" value="${esc(site.title)}"/></div>
    <div class="field"><label>${esc(t("eTag"))}</label><input class="input" id="e-tag" value="${esc(d.tagline || "")}"/></div>
    <div class="field"><label>${esc(t("eAbout"))}</label><textarea class="input" id="e-about" rows="3">${esc(d.about || "")}</textarea></div>
    <div class="field"><label>${esc(t("eSvc"))}</label><textarea class="input" id="e-svc" rows="4">${esc((d.services || []).join("\n"))}</textarea></div>
    <div class="field"><label>${esc(t("ePhone"))}</label><input class="input" id="e-phone" dir="ltr" value="${esc(d.phone || "")}"/></div>
    <div class="field"><label>${esc(t("eIG"))}</label><input class="input" id="e-ig" dir="ltr" value="${esc(d.instagram || "")}"/></div>
    <div class="field"><label>${esc(t("eReels"))}</label><textarea class="input" id="e-reels" rows="2" dir="ltr">${esc((d.reels || []).join("\n"))}</textarea></div>
    <div class="field"><label>${esc(t("eTpl"))}</label><select class="input" id="e-tpl">
      ${["essential", "pro", "super"].map((tp) => `<option value="${tp}" ${site.template === tp ? "selected" : ""}>${PL[tp]}</option>`).join("")}</select></div>
    <div class="field"><label>${esc(t("ePhotos"))}</label>
      <input type="file" id="e-up" accept="image/*" multiple capture="environment" hidden/>
      <button class="btn ghost" id="e-upbtn">${esc(t("eUp"))}</button>
      <div class="prevrow" id="e-gal">${(d.gallery || []).map((g) => `<span class="gwrap"><img src="${esc(g)}" class="prev"/><button class="gx" data-url="${esc(g)}">×</button></span>`).join("")}</div>
    </div>
    <button class="btn primary big" id="e-save">${esc(t("eSave"))}</button>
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
      } catch { toast(t("upFail")); }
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
            reels: $("#e-reels").value.split("\n").map((x) => x.trim()).filter(Boolean), gallery, lang: d.lang || LANG } },
      });
      toast(t("saved")); vibrate([10, 30, 10]);
      window.open("/s/" + p.code, "_blank");
    } catch (e) { $("#e-msg").textContent = t("saveFail"); }
  };
});

rr("s/:code", async (p) => { location.replace("/s/" + p.code); });

window.addEventListener("hashchange", render);
render();
