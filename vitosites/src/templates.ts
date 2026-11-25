/* ═══ VITOSITES — مصير المواقع العلنية (المرحلة 2 ترفع الأنيميشن للعالمية — هنا الأساس الخادمي الكامل) ═══ */
/* القفل خادمياً: إن لم تكن الباقة حية ولا التجربة فالزائر يرى شاشة الدفع لا الموقع — لا تلاعب بجهة الزائر يقفلها */

export type SiteData = {
  tagline?: string;
  about?: string;
  services?: string[];
  phone?: string;
  instagram?: string;
  gallery?: string[];   // /m/{hex}.{ext}
  reels?: string[];     // روابط ريلز إنستغرام
  color?: string;
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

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
export function renderLock(site: { code: string; title: string }, wa: string): Response {
  const t = esc(site.title || "موقعك");
  const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t} — قيد التفعيل</title>
<style>
body{margin:0;height:100vh;display:grid;place-items:center;background:#07080d;color:#f4f6fb;font-family:system-ui,'IBM Plex Sans Arabic',sans-serif;text-align:center;padding:24px}
.card{max-width:440px}
.lock{font-size:46px;animation:pulse 2.2s ease-in-out infinite}
@keyframes pulse{0%,100%{transform:scale(1);opacity:.9}50%{transform:scale(1.08);opacity:1}}
h1{font-size:21px;margin:14px 0 8px}
p{color:#939ab1;line-height:2;font-size:14.5px;margin:0 0 22px}
.wa{display:inline-block;background:linear-gradient(135deg,#16a34a,#22c55e);color:#fff;text-decoration:none;font-weight:700;padding:14px 34px;border-radius:14px;font-size:15px}
.brand{margin-top:30px;font-size:11px;letter-spacing:.24em;color:#666e8a}
</style></head><body>
<div class="card">
  <div class="lock">🔒</div>
  <h1>${t} في انتظار التفعيل</h1>
  <p>انتهت فترة التجربة المجانية وتم إغلاق الموقع مؤقتاً.<br>راسل استوديو VITO على واتساب ليُفعَّل فوراً وتفتح أبوابه للعالم.</p>
  <a class="wa" href="${esc(waLink(wa, site.title || "موقعي"))}" target="_blank" rel="noopener">التفعيل عبر واتساب ←</a>
  <div class="brand">VITO BYTE STUDIO</div>
</div></body></html>`;
  return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

/* الموقع الحي — أساس المرحلة 1 (الأنيميشن العالمية تُرفع في المرحلة 2) */
export function renderSite(site: { code: string; title: string; template: string; data: string }, wa: string, trialEndsAt: number | null): Response {
  let d: SiteData = {};
  try { d = JSON.parse(site.data || "{}") as SiteData; } catch {}
  const acc = ACCENTS[site.template] || ACCENTS.essential;
  const trialNote = trialEndsAt ? `<div class="trialband">⏳ تجربة حية — تنتهي بعد <b id="cd" data-end="${trialEndsAt}"></b> — <a href="${esc(waLink(wa, site.title || "موقعي"))}" target="_blank" rel="noopener">فعّل الآن</a></div>` : "";
  const services = (d.services || []).slice(0, 8).map((s) => `<div class="svc"><b>${esc(s)}</b></div>`).join("");
  const gallery = (d.gallery || []).slice(0, 12).map((g) => `<img src="${esc(g)}" alt="" loading="lazy">`).join("");
  const reels = (d.reels || []).slice(0, 6).filter((r) => /^https:\/\/(www\.)?(instagram\.com|instagr\.am)\//.test(r))
    .map((r) => `<a class="reel" href="${esc(r)}" target="_blank" rel="noopener"><span class="ri">▶</span> ريل على إنستغرام</a>`).join("");
  const ig = d.instagram && /^https:\/\//.test(d.instagram) ? `<a class="ig" href="${esc(d.instagram)}" target="_blank" rel="noopener">إنستغرام ↗</a>` : "";
  const contact = d.phone ? `<div class="contact"><a class="wa-btn" href="https://wa.me/${esc(d.phone.replace(/[^0-9]/g, ""))}" target="_blank" rel="noopener">تواصل واتساب ←</a></div>` : "";
  const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(site.title)} — VITO BYTE</title>
<style>
:root{--a1:${acc.a1};--a2:${acc.a2}}
*{box-sizing:border-box}
body{margin:0;background:#0a0b10;color:#f4f6fb;font-family:system-ui,'IBM Plex Sans Arabic',sans-serif}
.trialband{background:linear-gradient(90deg,var(--a1),var(--a2));padding:10px 16px;text-align:center;font-size:13px;color:#fff}
.trialband a{color:#fff;font-weight:800}
header{padding:60px 22px 44px;text-align:center;background:radial-gradient(900px 400px at 50% -10%,rgba(122,92,255,.18),transparent)}
h1{font-size:clamp(26px,6vw,44px);margin:0 0 10px;background:linear-gradient(90deg,var(--a1),var(--a2));-webkit-background-clip:text;background-clip:text;color:transparent}
.tag{color:#939ab1;font-size:15.5px;line-height:2;max-width:560px;margin:0 auto}
section{max-width:900px;margin:0 auto;padding:26px 22px}
h2{font-size:19px;border-inline-start:4px solid var(--a1);padding-inline-start:12px}
.svcs{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px}
.svc{background:#12141d;border:1px solid #1c1930;border-radius:14px;padding:16px;font-size:14.5px;transition:transform .3s,border-color .3s}
.svc:hover{transform:translateY(-3px);border-color:var(--a1)}
.gal{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px}
.gal img{width:100%;border-radius:12px;aspect-ratio:1;object-fit:cover}
.reel{display:flex;align-items:center;gap:10px;background:#12141d;border:1px solid #1c1930;border-radius:12px;padding:12px 16px;margin:8px 0;color:#f4f6fb;text-decoration:none;font-size:14px}
.ri{color:var(--a2)}
.wa-btn{display:inline-block;background:linear-gradient(135deg,#16a34a,#22c55e);color:#fff;text-decoration:none;font-weight:700;padding:13px 30px;border-radius:13px}
.contact{text-align:center;padding:10px 0 30px}
footer{border-top:1px solid #1c1930;padding:18px;text-align:center;color:#666e8a;font-size:12px;letter-spacing:.14em}
.ig{color:var(--a2);text-decoration:none;font-size:13.5px}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
</style></head><body>
${trialNote}
<header><h1>${esc(site.title || "موقعي")}</h1>${d.tagline ? `<p class="tag">${esc(d.tagline)}</p>` : ""}${ig ? `<p>${ig}</p>` : ""}</header>
${d.about ? `<section><h2>من نحن</h2><p class="tag" style="margin:0">${esc(d.about)}</p></section>` : ""}
${services ? `<section><h2>ماذا نقدم</h2><div class="svcs">${services}</div></section>` : ""}
${gallery ? `<section><h2>معرض أعمالنا</h2><div class="gal">${gallery}</div></section>` : ""}
${reels ? `<section><h2>ريلز إنستغرام</h2>${reels}</section>` : ""}
${contact ? `<section><div class="contact">${contact}</div></section>` : ""}
<footer>VITO BYTE STUDIO — مصمم بعقلية عالمية</footer>
${trialEndsAt ? `<script>setInterval(()=>{const e=document.getElementById("cd");if(!e)return;const ms=+e.dataset.end-Date.now();if(ms<=0){location.reload();return}const m=Math.floor(ms/60000),s=Math.floor(ms%60000/1000);e.textContent=(m?m+" د ":"")+s+" ث"},1000)</script>` : ""}
</body></html>`;
  return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
