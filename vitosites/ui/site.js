/* ═══ VITOSITES — محرك الحركة العالمي (سكيل docs/design-system.md) ═══
   fade + 12px متتالٍ + عدّادات حقيقية + عدّاد التجربة — بلا tilt ولا parallax (قديمان) */
"use strict";
(() => {
  const rm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];

  /* ── عدّاد التجربة الحية (يعمل حتى مع تقليل الحركة — أرقام لا زخرفة) ── */
  const cd = document.getElementById("cd");
  if (cd && cd.dataset.end) {
    const end = +cd.dataset.end;
    const isAr = (document.documentElement.lang || "en") === "ar";
    const uM = isAr ? " د " : "m ", uS = isAr ? " ث" : "s";
    const tick = () => {
      const ms = end - Date.now();
      if (ms <= 0) { location.reload(); return; }
      const m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000);
      cd.textContent = (m ? m + uM : "") + s + uS;
    };
    tick();
    setInterval(tick, 1000);
  }

  if (rm) { $$("[data-rv]").forEach((el) => el.classList.add("rv-in")); return; }

  /* ── الظهور المتتالي بالتمرير — fade + 12px، جماعات واحدة وراء واحدة ── */
  const els = $$("[data-rv]");
  if (els.length && "IntersectionObserver" in window) {
    const groups = new Map();
    const io = new IntersectionObserver((ents) => {
      for (const e of ents) if (e.isIntersecting) { e.target.classList.add("rv-in"); io.unobserve(e.target); }
    }, { threshold: 0.12, rootMargin: "0px 0px -36px 0px" });
    for (const el of els) {
      const g = el.closest("[data-rvg]") || document.body;
      const i = groups.get(g) || 0;
      groups.set(g, i + 1);
      el.style.transitionDelay = Math.min(i * 80, 400) + "ms";
      io.observe(el);
    }
  } else {
    $$("[data-rv]").forEach((el) => el.classList.add("rv-in"));
  }

  /* ── العدّادات — أرقام حقيقية من محتوى الموقع ── */
  const cnts = $$("[data-cnt]");
  if (cnts.length) {
    if ("IntersectionObserver" in window) {
      const cio = new IntersectionObserver((ents) => {
        for (const e of ents) if (e.isIntersecting) {
          const el = e.target, n = +el.dataset.cnt || 0, t0 = performance.now();
          const step = (t) => {
            const p = Math.min(1, (t - t0) / 1000);
            el.textContent = String(Math.round(n * (1 - Math.pow(1 - p, 3)))).padStart(2, "0");
            if (p < 1) requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
          cio.unobserve(el);
        }
      }, { threshold: 0.4 });
      cnts.forEach((el) => cio.observe(el));
    } else {
      cnts.forEach((el) => (el.textContent = String(+el.dataset.cnt || 0).padStart(2, "0")));
    }
  }
})();
