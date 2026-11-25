/* ═══ VITOSITES — مصير المواقع العلنية بنظام المنصات العالمية (سكيل docs/design-system.md) ═══
   قانونان رسميان: #000 هيرو/تواصل + #0d0d0f أسطح — لون واحد نادر — طباعة عملاقة — hover شفافية حصراً */
/* القفل خادمياً: إن لم تكن الباقة حية ولا التجربة فالزائر يرى شاشة الدفع لا الموقع */

export type SiteData = {
  lang?: "en" | "ar";
  tagline?: string;
  about?: string;
  services?: string[];
  phone?: string;
  instagram?: string;
  gallery?: string[];   // /m/{hex}.{ext}
  reels?: string[];     // روابط ريلز إنستغرام — تضمين بروابط المنشورات
  color?: string;
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const LABELS: Record<"en" | "ar", Record<string, string>> = {
  en: {
    pill: "PREMIUM SITE — VITO BYTE",
    about: "About", services: "What we offer", gallery: "Selected work",
    reels: "Instagram reels", contact: "Let's build something together",
    trial: "LIVE TRIAL — ends in", activate: "Activate now",
    waBtn: "WhatsApp us", igBtn: "Instagram ↗",
    follow: "Instagram ↗", reelT: "Watch on Instagram", reelS: "Open the reel on our profile",
    lockT: "awaiting activation", lockP: "The free trial has ended and the site is temporarily closed.<br>Message VITO studio on WhatsApp and it will be unlocked for the world right away.",
    lockBtn: "Activate via WhatsApp", footer: "VITO BYTE STUDIO",
    navCta: "Contact",
  },
  ar: {
    pill: "موقع بريميم — VITO BYTE",
    about: "من نحن", services: "ماذا نقدم", gallery: "أعمال مختارة",
    reels: "ريلز إنستغرام", contact: "لنبنِ شيئاً معاً",
    trial: "تجربة حية — تنتهي بعد", activate: "فعّل الآن",
    waBtn: "واتساب", igBtn: "إنستغرام ↗",
    follow: "إنستغرام ↗", reelT: "شاهده على إنستغرام", reelS: "افتح الريل من حسابنا",
    lockT: "في انتظار التفعيل", lockP: "انتهت فترة التجربة المجانية وتم إغلاق الموقع مؤقتاً.<br>راسل استوديو VITO على واتساب ليُفعَّل فوراً وتفتح أبوابه للعالم.",
    lockBtn: "التفعيل عبر واتساب", footer: "VITO BYTE STUDIO",
    navCta: "تواصل",
  },
};

const ACCENTS: Record<string, { a: string; heavy: boolean; name: string }> = {
  essential: { a: "#f26207", heavy: false, name: "Essential" },
  pro: { a: "#10b981", heavy: false, name: "PRO" },
  super: { a: "#ffd700", heavy: true, name: "THE SUPER" },
};

export function isTrialActive(site: { trial_started_at: number | null }, trialMs: number): boolean {
  return !!site.trial_started_at && Date.now() <= site.trial_started_at + trialMs;
}
export function isPlanActive(site: { plan_expires_at: number | null }): boolean {
  return !!site.plan_expires_at && Date.now() < site.plan_expires_at;
}

export function waLink(wa: string, title: string): string {
  return `https://wa.me/${wa}?text=${encodeURIComponent("السلام عليكم استوديو VITO، أريد تفعيل موقعي: " + title)}`;
}

/* شاشة القفل — قانون عالمي: أسود مطلق، لون واحد، طباعة تحمل الشاشة */
export function renderLock(site: { code: string; title: string }, wa: string, lang: "en" | "ar" = "ar"): Response {
  const L = LABELS[lang] || LABELS.ar;
  const t = esc(site.title || (lang === "ar" ? "موقعك" : "Your site"));
  const html = `<!doctype html><html lang="${lang === "ar" ? "ar" : "en"}" dir="${lang === "ar" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t}</title>
<style>
:root{--a:#f26207}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#000;color:#f5f5f4;font-family:'IBM Plex Sans Arabic',system-ui,sans-serif;text-align:center;padding:28px}
.card{max-width:520px}
.kick{font-size:11px;font-weight:700;letter-spacing:.3em;color:#6e6e74;margin-bottom:22px}
h1{font-size:clamp(26px,5vw,40px);margin:0 0 14px;font-weight:800;letter-spacing:-.02em}
h1 span{color:var(--a)}
p{color:#a3a3a8;line-height:2;font-size:15px;margin:0 0 30px}
.wa{display:inline-block;background:var(--a);color:#fff;text-decoration:none;font-weight:700;padding:15px 36px;border-radius:11px;font-size:15px;transition:opacity .25s}
.wa:hover{opacity:.82}
.brand{margin-top:44px;font-size:10.5px;letter-spacing:.3em;color:#4b4b50}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
</style></head><body>
<div class="card">
  <div class="kick">${L.footer}</div>
  <h1>${t} <span>${L.lockT}</span></h1>
  <p>${L.lockP}</p>
  <a class="wa" href="${esc(waLink(wa, site.title || (lang === "ar" ? "موقعي" : "my site")))}" target="_blank" rel="noopener">${L.lockBtn}</a>
  <div class="brand">VITO BYTE STUDIO</div>
</div></body></html>`;
  return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

/* ═══ الموقع الحي — النظام العالمي ═══ */
export function renderSite(site: { code: string; title: string; template: string; data: string }, wa: string, trialEndsAt: number | null): Response {
  let d: SiteData = {};
  try { d = JSON.parse(site.data || "{}") as SiteData; } catch {}
  const acc = ACCENTS[site.template] || ACCENTS.essential;
  const tpl = ACCENTS[site.template] ? site.template : "essential";
  const L = LABELS[d.lang === "ar" ? "ar" : "en"];
  const title = site.title || (d.lang === "ar" ? "موقعي" : "My site");
  const services = (d.services || []).slice(0, 8).filter(Boolean);
  const gallery = (d.gallery || []).slice(0, 12);
  const reels = (d.reels || []).slice(0, 6).filter((r) => /^https:\/\/(www\.)?(instagram\.com|instagr\.am)\//.test(r));
  const ig = d.instagram && /^https:\/\//.test(d.instagram) ? d.instagram : "";
  const waCust = d.phone ? "https://wa.me/" + d.phone.replace(/[^0-9]/g, "") : "";
  const waAct = waLink(wa, title);
  const ctaHref = waCust || waAct;
  const ctaLabel = waCust ? L.waBtn : L.activate;
  const pad = (n: number) => String(n).padStart(2, "0");

  const band = trialEndsAt ? `<div class="tband">${esc(L.trial)} <b id="cd" data-end="${trialEndsAt}">—</b> — <a href="${esc(waAct)}" target="_blank" rel="noopener">${esc(L.activate)}</a></div>` : "";

  const nav = `<nav class="nav"><span class="nm">${esc(title)}</span><a class="ncta" href="${esc(ctaHref)}" target="_blank" rel="noopener">${esc(L.navCta)}</a></nav>`;

  const hero = `<header class="hero" data-rvg>
    <span class="pill" data-rv><i></i>${esc(L.pill)}</span>
    <h1 data-rv>${esc(title)}</h1>
    ${d.tagline ? `<p class="tg" data-rv>${esc(d.tagline)}</p>` : ""}
    <div class="cta" data-rv>
      <a class="btn-a" href="${esc(ctaHref)}" target="_blank" rel="noopener">${esc(ctaLabel)}</a>
      ${ig ? `<a class="btn-g" href="${esc(ig)}" target="_blank" rel="noopener">${esc(L.igBtn)}</a>` : ""}
    </div>
  </header>`;

  const aboutSec = d.about ? `
  <section class="sec" data-rvg>
    <div class="kick" data-rv><span>${esc(L.about)}</span><i></i></div>
    <p class="statement" data-rv>${esc(d.about)}</p>
  </section>` : "";

  const svcSec = services.length ? `
  <section class="sec" data-rvg>
    <div class="kick" data-rv><span>${esc(L.services)}</span><i></i><b data-cnt="${services.length}">${pad(services.length)}</b></div>
    <div class="rows">
      ${services.map((s, i) => `<div class="row-svc" data-rv><span class="no">${pad(i + 1)}</span><b>${esc(s)}</b></div>`).join("")}
    </div>
  </section>` : "";

  const galSec = gallery.length ? `
  <section class="sec" data-rvg>
    <div class="kick" data-rv><span>${esc(L.gallery)}</span><i></i><b data-cnt="${gallery.length}">${pad(gallery.length)}</b></div>
    <div class="shots">
      ${gallery.map((g) => `<figure class="shot" data-rv><img src="${esc(g)}" alt="${esc(title)}" loading="lazy"></figure>`).join("")}
    </div>
  </section>` : "";

  const reelSec = reels.length ? `
  <section class="sec" data-rvg>
    <div class="kick" data-rv><span>${esc(L.reels)}</span><i></i><b data-cnt="${reels.length}">${pad(reels.length)}</b></div>
    <div class="rows">
      ${reels.map((r, i) => `<a class="row-svc" data-rv href="${esc(r)}" target="_blank" rel="noopener"><span class="no">${pad(i + 1)}</span><span class="rt"><b>${esc(L.reelT)}</b><span>${esc(L.reelS)}</span></span><span class="go">↗</span></a>`).join("")}
    </div>
  </section>` : "";

  const contactSec = `
  <section class="band-black contact" data-rvg>
    <h2 class="big" data-rv>${esc(L.contact)}</h2>
    <div class="cta" data-rv>
      <a class="btn-a" href="${esc(ctaHref)}" target="_blank" rel="noopener">${esc(ctaLabel)}</a>
      ${ig ? `<a class="btn-g" href="${esc(ig)}" target="_blank" rel="noopener">${esc(L.follow)}</a>` : ""}
    </div>
  </section>`;

  const html = `<!doctype html><html lang="${d.lang === "ar" ? "ar" : "en"}" dir="${d.lang === "ar" ? "rtl" : "ltr"}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc((d.tagline || title).slice(0, 150))}">
<link rel="icon" href="/icon.png">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;700&display=swap" rel="stylesheet">
<style>
:root{--a:${acc.a};--bg:#0d0d0f;--ink:#f5f5f4;--mut:#a3a3a8;--dim:#6e6e74;--hair:rgba(255,255,255,.08);--r:11px}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--ink);font-family:'IBM Plex Sans Arabic',system-ui,-apple-system,sans-serif;overflow-x:hidden}
::selection{background:var(--a);color:#fff}
/* شريط التجربة — أسود مطابق للقانون */
.tband{position:sticky;top:0;z-index:60;background:#000;border-bottom:1px solid var(--hair);padding:11px 16px;text-align:center;font-size:13px;color:var(--mut)}
.tband b{color:var(--a);font-variant-numeric:tabular-nums}
.tband a{color:var(--a);font-weight:700;text-decoration:none}
.tband a:hover{opacity:.75}
/* الطوبار — شعري شفاف */
.nav{position:sticky;top:0;z-index:50;display:flex;align-items:center;gap:14px;padding:14px 26px;background:rgba(0,0,0,.72);backdrop-filter:blur(12px);border-bottom:1px solid var(--hair)}
.nm{font-weight:700;font-size:13.5px;letter-spacing:.12em}
.ncta{margin-inline-start:auto;font-size:12.5px;font-weight:700;color:var(--a);text-decoration:none;border:1px solid rgba(255,255,255,.14);padding:8px 18px;border-radius:999px;transition:opacity .25s}
.ncta:hover{opacity:.7}
/* هيرو — أسود مطلق، طباعة عملاقة */
.band-black{background:#000}
.hero{background:#000;display:grid;place-items:center;text-align:center;padding:150px 24px 130px;min-height:88vh}
.pill{display:inline-flex;align-items:center;gap:10px;font-size:10.5px;font-weight:700;letter-spacing:.34em;color:var(--dim);border:1px solid var(--hair);padding:9px 20px;border-radius:999px;margin-bottom:36px}
.pill i{width:6px;height:6px;border-radius:50%;background:var(--a)}
h1{font-size:clamp(44px,8.4vw,96px);line-height:1.02;letter-spacing:-.03em;font-weight:800;margin:0 auto 26px;max-width:1050px}
${acc.heavy ? `h1{color:var(--a)}` : ""}
.tg{color:var(--mut);font-size:clamp(15px,2.1vw,18px);line-height:1.95;max-width:560px;margin:0 auto 44px;font-weight:400}
.cta{display:flex;gap:12px;justify-content:center;flex-wrap:wrap}
.btn-a{background:var(--a);color:#fff;font-weight:700;font-size:15px;padding:15px 34px;border-radius:var(--r);text-decoration:none;transition:opacity .25s}
.btn-a:hover{opacity:.82}
.btn-g{border:1px solid var(--hair);color:var(--ink);font-weight:700;font-size:14px;padding:14px 26px;border-radius:var(--r);text-decoration:none;transition:opacity .25s}
.btn-g:hover{opacity:.65}
/* الأقسام — مسافات تتنفس */
.sec{max-width:1120px;margin:0 auto;padding:130px 26px 120px}
.kick{display:flex;align-items:center;gap:14px;margin-bottom:44px}
.kick span{font-size:11px;font-weight:700;letter-spacing:.3em;text-transform:uppercase;color:var(--dim)}
.kick i{flex:1;height:1px;background:var(--hair)}
.kick b{font-size:12px;color:var(--a);font-variant-numeric:tabular-nums;font-weight:700}
.statement{font-size:clamp(20px,3vw,29px);line-height:1.85;font-weight:500;color:var(--ink);max-width:880px;margin:0;letter-spacing:-.01em}
/* الخدمات — صفوف تحريرية شعرية */
.rows{border-top:1px solid var(--hair)}
.row-svc{display:flex;align-items:center;gap:22px;padding:27px 6px;border-bottom:1px solid var(--hair);color:var(--ink);text-decoration:none;transition:opacity .25s}
.row-svc:hover{opacity:.55}
.row-svc .no{font-size:13px;font-weight:700;color:var(--a);font-variant-numeric:tabular-nums;flex:none}
.row-svc b{font-size:clamp(17px,2.4vw,21px);font-weight:700;letter-spacing:-.01em}
.row-svc .rt{flex:1;min-width:0}
.row-svc .rt b{display:block;font-size:16.5px}
.row-svc .rt span{font-size:12.5px;color:var(--dim)}
.row-svc .go{color:var(--a);font-size:15px;flex:none}
/* الأعمال — شبكة شعرية بلا كروت */
.shots{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:14px}
.shot{margin:0;border:1px solid var(--hair);border-radius:var(--r);overflow:hidden;aspect-ratio:4/3;background:#101013}
.shot img{width:100%;height:100%;object-fit:cover;display:block;transition:opacity .3s}
.shot:hover img{opacity:.82}
/* التواصل — عودة إلى الأسود المطلق */
.contact{text-align:center;padding:150px 24px}
.contact .big{font-size:clamp(30px,5.4vw,58px);font-weight:800;letter-spacing:-.025em;margin:0 auto 44px;max-width:900px;line-height:1.14}
/* التذييل */
footer{border-top:1px solid var(--hair);padding:30px;text-align:center;color:#4b4b50;font-size:11px;letter-spacing:.3em;text-transform:uppercase}
/* الظهور — fade + 12px فقط، مرة واحدة */
.rv{opacity:0;transform:translateY(12px);transition:opacity .7s ease,transform .7s ease}
.rv-in{opacity:1;transform:none}
@media(max-width:640px){.sec{padding:80px 20px 70px}.hero{padding:110px 22px 90px;min-height:70vh}.shots{grid-template-columns:1fr}}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}.rv{opacity:1;transform:none}html{scroll-behavior:auto}}
</style></head><body class="tpl-${tpl}">
${band}
${nav}
${hero}
<main>${aboutSec}${svcSec}${galSec}${reelSec}</main>
${contactSec}
<footer>${esc(L.footer)} © ${new Date().getFullYear()}</footer>
<script src="/site.js" defer></script>
</body></html>`;
  return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
