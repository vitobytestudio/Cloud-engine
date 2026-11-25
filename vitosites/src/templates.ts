/* ═══ VITOSITES — مصير المواقع العلنية بالأنيميشن العالمية (المرحلة 2) ═══ */
/* القفل خادمياً: إن لم تكن الباقة حية ولا التجربة فالزائر يرى شاشة الدفع لا الموقع — لا تلاعب بجهة الزائر يقفلها */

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
    pill: "\u2726 Premium site by VITO BYTE",
    about: "Who we are", services: "What we offer", gallery: "Our work",
    reels: "Instagram reels", contact: "Ready when you are",
    trial: "\u23f3 LIVE TRIAL \u2014 ends in", activate: "Activate now",
    waBtn: "WhatsApp us \u2190", igBtn: "Instagram \u2197", waBig: "Message us on WhatsApp \u2190",
    follow: "Follow us on Instagram \u2197", reelT: "Reel on Instagram", reelS: "Watch it on our profile \u2014 tap to view",
    lockT: "awaiting activation", lockP: "The free trial has ended and the site is temporarily closed.<br>Message VITO studio on WhatsApp and it will be unlocked for the world right away.",
    lockBtn: "Activate via WhatsApp \u2190", footer: "designed with a world-class mindset",
  },
  ar: {
    pill: "\u2726 \u0645\u0648\u0642\u0639 \u0628\u0631\u064a\u0645\u064a\u0645 \u0645\u0646 VITO BYTE",
    about: "\u0645\u0646 \u0646\u062d\u0646", services: "\u0645\u0627\u0630\u0627 \u0646\u0642\u062f\u0645", gallery: "\u0645\u0639\u0631\u0636 \u0623\u0639\u0645\u0627\u0644\u0646\u0627",
    reels: "\u0631\u064a\u0644\u0632 \u0625\u0646\u0633\u062a\u063a\u0631\u0627\u0645", contact: "\u062c\u0627\u0647\u0632\u0648\u0646 \u0644\u062e\u062f\u0645\u062a\u0643",
    trial: "\u23f3 \u062a\u062c\u0631\u0628\u0629 \u062d\u064a\u0629 \u2014 \u062a\u0646\u062a\u0647\u064a \u0628\u0639\u062f", activate: "\u0641\u0639\u0651\u0644 \u0627\u0644\u0622\u0646",
    waBtn: "\u0648\u0627\u062a\u0633\u0627\u0628 \u0645\u0628\u0627\u0634\u0631 \u2190", igBtn: "\u0625\u0646\u0633\u062a\u063a\u0631\u0627\u0645 \u2197", waBig: "\u0631\u0627\u0633\u0644\u0646\u0627 \u0648\u0627\u062a\u0633\u0627\u0628 \u2190",
    follow: "\u062a\u0627\u0628\u0639\u0646\u0627 \u0639\u0644\u0649 \u0625\u0646\u0633\u062a\u063a\u0631\u0627\u0645 \u2197", reelT: "\u0631\u064a\u0644 \u0639\u0644\u0649 \u0625\u0646\u0633\u062a\u063a\u0631\u0627\u0645", reelS: "\u0634\u0627\u0647\u062f\u0647 \u0639\u0644\u0649 \u062d\u0633\u0627\u0628\u0646\u0627 \u2014 \u0627\u0636\u063a\u0637 \u0644\u0644\u0645\u0634\u0627\u0647\u062f\u0629",
    lockT: "\u0641\u064a \u0627\u0646\u062a\u0638\u0627\u0631 \u0627\u0644\u062a\u0641\u0639\u064a\u0644", lockP: "\u0627\u0646\u062a\u0647\u062a \u0641\u062a\u0631\u0629 \u0627\u0644\u062a\u062c\u0631\u0628\u0629 \u0627\u0644\u0645\u062c\u0627\u0646\u064a\u0629 \u0648\u062a\u0645 \u0625\u063a\u0644\u0627\u0642 \u0627\u0644\u0645\u0648\u0642\u0639 \u0645\u0624\u0642\u062a\u0627\u064b.<br>\u0631\u0627\u0633\u0644 \u0627\u0633\u062a\u0648\u062f\u064a\u0648 VITO \u0639\u0644\u0649 \u0648\u0627\u062a\u0633\u0627\u0628 \u0644\u064a\u064f\u0641\u0639\u0651\u0644 \u0641\u0648\u0631\u0627\u064b \u0648\u062a\u0641\u062a\u062d \u0623\u0628\u0648\u0627\u0628\u0647 \u0644\u0644\u0639\u0627\u0644\u0645.",
    lockBtn: "\u0627\u0644\u062a\u0641\u0639\u064a\u0644 \u0639\u0628\u0631 \u0648\u0627\u062a\u0633\u0627\u0628 \u2190", footer: "\u0645\u0635\u0645\u0645 \u0628\u0639\u0642\u0644\u064a\u0629 \u0639\u0627\u0644\u0645\u064a\u0629",
  },
};
const ACCENTS: Record<string, { a1: string; a2: string; name: string }> = {
  essential: { a1: "#0ea5a4", a2: "#22d3ee", name: "Essential" },
  pro: { a1: "#7a5cff", a2: "#2ad4f6", name: "PRO" },
  super: { a1: "#b8860b", a2: "#ffd700", name: "THE SUPER" },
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

/* شاشة القفل — بعد انتهاء التجربة أو الاشتراك: كل مسار يرد بها */
export function renderLock(site: { code: string; title: string }, wa: string, lang: "en" | "ar" = "ar"): Response {
  const L = LABELS[lang] || LABELS.ar;
  const t = esc(site.title || (lang === "ar" ? "موقعك" : "Your site"));
  const html = `<!doctype html><html lang="${lang === "ar" ? "ar" : "en"}" dir="${lang === "ar" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t} — قيد التفعيل</title>
<style>
body{margin:0;height:100vh;display:grid;place-items:center;background:#07080d;color:#f4f6fb;font-family:'IBM Plex Sans Arabic',system-ui,sans-serif;text-align:center;padding:24px}
.card{max-width:440px}
.lock{font-size:46px;animation:pulse 2.2s ease-in-out infinite}
@keyframes pulse{0%,100%{transform:scale(1);opacity:.9}50%{transform:scale(1.08);opacity:1}}
h1{font-size:21px;margin:14px 0 8px}
p{color:#939ab1;line-height:2;font-size:14.5px;margin:0 0 22px}
.wa{display:inline-block;background:linear-gradient(135deg,#16a34a,#22c55e);color:#fff;text-decoration:none;font-weight:700;padding:14px 34px;border-radius:14px;font-size:15px}
.brand{margin-top:30px;font-size:11px;letter-spacing:.24em;color:#666e8a}
@media(prefers-reduced-motion:reduce){.lock{animation:none}}
</style></head><body>
<div class="card">
  <div class="lock">🔒</div>
  <h1>${t} ${L.lockT}</h1>
  <p>${L.lockP}</p>
  <a class="wa" href="${esc(waLink(wa, site.title || "موقعي"))}" target="_blank" rel="noopener">${L.lockBtn}</a>
  <div class="brand">VITO BYTE STUDIO</div>
</div></body></html>`;
  return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

/* ═══ الموقع الحي — القوالب الثلاثة بطابع عالمي ═══ */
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
  const pad = (n: number) => String(n).padStart(2, "0");

  const band = trialEndsAt ? `<div class="tband">${L.trial} <b id="cd" data-end="${trialEndsAt}">—</b> — <a href="${esc(waAct)}" target="_blank" rel="noopener">${L.activate}</a></div>` : "";

  const hero = `<header class="hero">
    <div class="orbs" aria-hidden="true"><i class="o1" data-px="0.12"></i><i class="o2" data-px="0.2"></i><i class="o3" data-px="0.07"></i></div>
    <div class="hwrap" data-rvg>
      <span class="pill" data-rv>${L.pill}</span>
      <h1 data-rv>${esc(title)}</h1>
      ${d.tagline ? `<p class="tg" data-rv>${esc(d.tagline)}</p>` : ""}
      <div class="cta" data-rv>
        ${waCust ? `<a class="btn-wa" href="${esc(waCust)}" target="_blank" rel="noopener">${L.waBtn}</a>` : ""}
        ${ig ? `<a class="btn-ig" href="${esc(ig)}" target="_blank" rel="noopener">${L.igBtn}</a>` : ""}
      </div>
    </div>
    <div class="chev" aria-hidden="true">⌄</div>
  </header>`;

  const sec = (cls: string, st: string, cnt: number, body: string) => `
  <section class="sec ${cls}"><div class="wrap">
    <h2 class="st" data-rv><i class="bar"></i>${st}<span class="cnt"><b data-cnt="${cnt}">${pad(cnt)}</b></span></h2>
    <div class="grid" data-rvg>${body}</div>
  </div></section>`;

  const aboutSec = d.about ? `
  <section class="sec"><div class="wrap narrow">
    <h2 class="st" data-rv><i class="bar"></i>${L.about}</h2>
    <p class="about" data-rv>${esc(d.about)}</p>
  </div></section>` : "";

  const svcSec = services.length ? sec("alt", L.services, services.length, services.map((s, i) => `
    <div class="rv" data-rv><div class="card svc" data-tilt><span class="no">${pad(i + 1)}</span><b>${esc(s)}</b></div></div>`).join("")) : "";

  const galSec = gallery.length ? sec("", L.gallery, gallery.length, gallery.map((g) => `
    <div class="rv" data-rv><figure class="card gcard" data-tilt><img src="${esc(g)}" alt="${esc(title)}" loading="lazy"></figure></div>`).join("")) : "";

  const reelSec = reels.length ? sec("", L.reels, reels.length, reels.map((r, i) => `
    <a class="rv" data-rv href="${esc(r)}" target="_blank" rel="noopener"><div class="card reel" data-tilt>
      <span class="play" aria-hidden="true">▶</span>
      <span class="rt"><b>${L.reelT}</b><span>${L.reelS}</span></span>
      <span class="rn">${pad(i + 1)}</span>
    </div></a>`).join("")) : "";

  const contactSec = (waCust || ig) ? `
  <section class="sec contact"><div class="wrap" data-rvg>
    <h2 class="st mid" data-rv><i class="bar"></i>${L.contact}</h2>
    <div class="cta mid" data-rv>
      ${waCust ? `<a class="wa-big" href="${esc(waCust)}" target="_blank" rel="noopener">${L.waBig}</a>` : ""}
      ${ig ? `<a class="btn-ig" href="${esc(ig)}" target="_blank" rel="noopener">${L.follow}</a>` : ""}
    </div>
  </div></section>` : "";

  const html = `<!doctype html><html lang="${d.lang === "ar" ? "ar" : "en"}" dir="${d.lang === "ar" ? "rtl" : "ltr"}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} — VITO BYTE</title>
<meta name="description" content="${esc((d.tagline || title).slice(0, 150))}">
<link rel="icon" href="/icon.png">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;700;800&display=swap" rel="stylesheet">
<style>
:root{--a1:${acc.a1};--a2:${acc.a2}}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:#0a0b10;color:#f4f6fb;font-family:'IBM Plex Sans Arabic',system-ui,-apple-system,sans-serif;overflow-x:hidden}
body.tpl-essential{--hero1:rgba(14,165,164,.18);--hero2:rgba(34,211,238,.09);--card:#12141d;--line:#1f2130;--glow:rgba(14,165,164,.4)}
body.tpl-pro{--hero1:rgba(122,92,255,.24);--hero2:rgba(42,212,246,.13);--card:rgba(18,20,29,.66);--line:rgba(122,92,255,.22);--glow:rgba(122,92,255,.5)}
body.tpl-super{--hero1:rgba(184,134,11,.2);--hero2:rgba(255,215,0,.08);--card:#14120b;--line:rgba(255,215,0,.24);--glow:rgba(255,215,0,.5);font-weight:500}
.wrap{max-width:1060px;margin:0 auto;padding:0 22px}
.wrap.narrow{max-width:760px}
/* ── شريط التجربة ── */
.tband{position:sticky;top:0;z-index:50;background:linear-gradient(90deg,var(--a1),var(--a2));padding:10px 16px;text-align:center;font-size:13.5px;color:#fff;box-shadow:0 6px 24px rgba(0,0,0,.35)}
.tband a{color:#fff;font-weight:800;text-decoration:none;border-bottom:1px solid rgba(255,255,255,.55)}
.tband b{font-variant-numeric:tabular-nums}
/* ── الهيرو ── */
.hero{position:relative;min-height:76vh;display:grid;place-items:center;text-align:center;padding:90px 22px 80px;overflow:hidden;
  background:radial-gradient(1100px 520px at 50% -14%,var(--hero1),transparent 70%),radial-gradient(760px 420px at 88% 112%,var(--hero2),transparent 72%)}
.orbs{position:absolute;inset:0;pointer-events:none}
.orbs i{position:absolute;border-radius:50%;filter:blur(48px);opacity:.5;animation:float 14s ease-in-out infinite;will-change:transform}
.orbs .o1{width:280px;height:280px;background:var(--a1);top:-70px;inset-inline-start:7%}
.orbs .o2{width:210px;height:210px;background:var(--a2);bottom:-30px;inset-inline-end:5%;animation-delay:-5s}
.orbs .o3{width:150px;height:150px;background:var(--glow);top:42%;inset-inline-end:31%;animation-delay:-9s;opacity:.35}
@keyframes float{0%,100%{transform:translateY(0) scale(1)}50%{transform:translateY(-26px) scale(1.06)}}
.hwrap{position:relative;max-width:860px}
.pill{display:inline-flex;align-items:center;gap:8px;font-size:11.5px;letter-spacing:.3em;color:#9aa1b6;border:1px solid var(--line);padding:8px 18px;border-radius:999px;background:rgba(10,11,16,.55);backdrop-filter:blur(6px)}
.tpl-super .pill{color:#e8c65a;box-shadow:0 0 26px rgba(255,215,0,.12)}
h1{font-size:clamp(34px,7.4vw,64px);line-height:1.22;margin:20px auto 14px;max-width:820px;font-weight:800}
.tpl-super h1{background:linear-gradient(100deg,#f8ecc0,#ffd700 48%,#b8860b);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 0 20px rgba(255,215,0,.3));letter-spacing:.01em}
.tg{color:#9aa1b6;font-size:clamp(15px,2.4vw,18px);line-height:2.15;max-width:620px;margin:0 auto 32px}
.cta{display:flex;gap:12px;justify-content:center;flex-wrap:wrap}
.cta.mid{margin-top:26px}
.btn-wa{background:linear-gradient(135deg,#16a34a,#22c55e);color:#fff;font-weight:800;padding:14px 30px;border-radius:14px;text-decoration:none;box-shadow:0 10px 30px rgba(34,197,94,.3);transition:transform .25s}
.btn-wa:hover{transform:translateY(-2px)}
.btn-ig{border:1px solid var(--line);background:rgba(18,20,29,.5);color:#f4f6fb;padding:14px 26px;border-radius:14px;text-decoration:none;font-weight:700;transition:border-color .3s,transform .25s}
.btn-ig:hover{border-color:var(--a2);transform:translateY(-2px)}
.chev{position:absolute;bottom:20px;inset-inline:0;text-align:center;color:#9aa1b6;font-size:22px;animation:bob 1.8s ease-in-out infinite}
@keyframes bob{50%{transform:translateY(8px)}}
/* ── الأقسام ── */
.sec{padding:78px 0}
.sec.alt{background:rgba(255,255,255,.016)}
.st{display:flex;align-items:center;gap:14px;font-size:clamp(21px,3.6vw,30px);margin:0 0 34px;font-weight:800}
.st .bar{width:6px;height:34px;border-radius:4px;background:linear-gradient(180deg,var(--a1),var(--a2));display:inline-block;flex:none}
.st .cnt{margin-inline-start:auto;font-size:13px;color:#9aa1b6;border:1px solid var(--line);padding:5px 13px;border-radius:999px;font-variant-numeric:tabular-nums}
.st.mid{justify-content:center}
.about{color:#b9bfd1;font-size:16.5px;line-height:2.3;margin:0}
.grid{display:grid;gap:14px}
.g-svcs{grid-template-columns:repeat(auto-fill,minmax(250px,1fr))}
.g-gal{grid-template-columns:repeat(auto-fill,minmax(240px,1fr))}
.g-reels{grid-template-columns:repeat(auto-fill,minmax(300px,1fr))}
/* ── الظهور المتسلسل ── */
.rv{opacity:0;transform:translateY(28px);transition:opacity .7s cubic-bezier(.2,.7,.2,1),transform .7s cubic-bezier(.2,.7,.2,1)}
.rv-in{opacity:1;transform:none}
/* ── البطاقات ── */
.card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:24px;transition:transform .12s ease-out,box-shadow .35s,border-color .35s;will-change:transform}
.card:hover{border-color:var(--a1);box-shadow:0 18px 44px rgba(0,0,0,.42),0 0 0 1px var(--glow)}
.svc{min-height:118px;display:flex;flex-direction:column;gap:12px;justify-content:flex-end}
.svc .no{font-size:36px;font-weight:800;opacity:.5;background:linear-gradient(90deg,var(--a1),var(--a2));-webkit-background-clip:text;background-clip:text;color:transparent;line-height:1}
.svc b{font-size:16.5px;line-height:1.8}
.gcard{padding:0;overflow:hidden;aspect-ratio:4/3;margin:0}
.gcard img{width:100%;height:100%;object-fit:cover;transition:transform .6s;display:block}
.gcard:hover img{transform:scale(1.07)}
.reel{display:flex;align-items:center;gap:16px;text-decoration:none;color:#f4f6fb}
.play{width:46px;height:46px;border-radius:50%;display:grid;place-items:center;background:linear-gradient(135deg,var(--a1),var(--a2));color:#fff;font-size:15px;box-shadow:0 6px 20px var(--glow);flex:none;padding-inline-start:2px}
.reel .rt{flex:1;min-width:0}
.reel .rt b{display:block;font-size:15px}
.reel .rt span{font-size:12.5px;color:#9aa1b6}
.reel .rn{font-size:12px;color:#666e8a;font-variant-numeric:tabular-nums}
/* ── التواصل ── */
.contact{text-align:center;padding-bottom:110px}
.wa-big{display:inline-block;background:linear-gradient(135deg,#16a34a,#22c55e);color:#fff;font-weight:800;font-size:17px;padding:17px 44px;border-radius:16px;text-decoration:none;box-shadow:0 14px 40px rgba(34,197,94,.35);transition:transform .25s}
.wa-big:hover{transform:translateY(-2px)}
/* ── التذييل ── */
footer{border-top:1px solid var(--line);padding:26px;text-align:center;color:#666e8a;font-size:12px;letter-spacing:.18em}
@media(max-width:600px){.sec{padding:58px 0}.hero{min-height:66vh}}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}.rv{opacity:1;transform:none}html{scroll-behavior:auto}}
</style></head><body class="tpl-${tpl}">
${band}
${hero}
<main>${aboutSec}${svcSec}${galSec}${reelSec}${contactSec}</main>
<footer>VITO BYTE STUDIO — ${L.footer}</footer>
<script src="/site.js" defer></script>
</body></html>`;
  return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
