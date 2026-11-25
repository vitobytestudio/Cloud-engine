/* ═══ VITOSITES — محرك الأنيميشن العالمية للمواقع (CSP-safe: خارجي حصراً) ═══
   scroll-reveal متسلسل + عدّادات + hover ثلاثي الأبعاد + parallax + عدّاد التجربة */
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

  /* ── الظهور المتسلسل بالتمرير — مجموعات تتأرجح واحداً وراء واحد ── */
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
      el.style.transitionDelay = Math.min(i * 85, 480) + "ms";
      io.observe(el);
    }
  } else {
    $$("[data-rv]").forEach((el) => el.classList.add("rv-in"));
  }

  /* ── العدّادات — أرقام حقيقية من محتوى الموقع لا بيانات مفبركة ── */
  const cnts = $$("[data-cnt]");
  if (cnts.length) {
    if ("IntersectionObserver" in window) {
      const cio = new IntersectionObserver((ents) => {
        for (const e of ents) if (e.isIntersecting) {
          const el = e.target, n = +el.dataset.cnt || 0, t0 = performance.now();
          const step = (t) => {
            const p = Math.min(1, (t - t0) / 1100);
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

  /* ── التحويم ثلاثي الأبعاد — بطاقات تميل بيد الفأرة ── */
  if (matchMedia("(pointer: fine)").matches) {
    $$("[data-tilt]").forEach((card) => {
      card.addEventListener("pointermove", (ev) => {
        if (ev.pointerType !== "mouse") return;
        const r = card.getBoundingClientRect();
        const x = (ev.clientX - r.left) / r.width - 0.5;
        const y = (ev.clientY - r.top) / r.height - 0.5;
        card.style.transform = "perspective(720px) rotateX(" + (-y * 7).toFixed(2) + "deg) rotateY(" + (x * 7).toFixed(2) + "deg) translateY(-3px)";
      });
      card.addEventListener("pointerleave", () => { card.style.transform = ""; });
    });
  }

  /* ── parallax — كرات الهيرو تسبح مع التمرير ── */
  const px = $$("[data-px]");
  if (px.length) {
    let raf = 0;
    const on = () => {
      raf = 0;
      const y = scrollY;
      for (const el of px) el.style.transform = "translate3d(0," + (y * (+el.dataset.px || 0.1)).toFixed(1) + "px,0)";
    };
    addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(on); }, { passive: true });
  }
})();
