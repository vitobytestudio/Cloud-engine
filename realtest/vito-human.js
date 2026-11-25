/* ═══ الرحلة البشرية على مواقع VITOSITES — كروم فعلي يجرّب كالمستخدم ═══
   الفحوص: تحميل بلا أخطاء كونسول (باستثناء جلب الخطوط البيئي) ولا مخالفة CSP /
   الظهور المتسلسل / العدّادات / التحويم ثلاثي الأبعاد / طوابع القوالب الثلاثة /
   الريلز / عدّاد التجربة / بلا فيض أفقي على الهاتف / لقطات للمالك */
"use strict";
const fs = require("fs");
const puppeteer = require("puppeteer-core");
const chromium = require("@sparticuz/chromium").default;

const BASE = process.env.VITO_BASE || "http://127.0.0.1:8796";
const SUPER = process.env.VITO_SUPER || "/s/a5e8a307";   // موقع بقالب THE SUPER
const PRO = process.env.VITO_PRO || "/s/73ce7f40";        // موقع بقالب PRO
const TRIAL = process.env.VITO_TRIAL || "/s/7d4668d3";    // موقع بتجربة حية
const OUT = "/home/user/Cloud-engine/vitosites/docs";

/* إخفاق جلب الخطوط الخارجية خاصية بيئة للساندبوكس — في الإنتاج يجلبها متصفح الزائر */
const envFail = (url, err) => /fonts\.(googleapis|gstatic)\.com/.test(url) && /ERR_(CONNECTION|NAME|INTERNET|TIMED)/.test(err || "");

(async () => {
  const exePath = process.env.CHROME_PATH || (await chromium.executablePath());
  const browser = await puppeteer.launch({
    executablePath: exePath,
    args: [...chromium.args, "--no-sandbox"],
    headless: process.env.CHROME_PATH ? true : "shell",
    defaultViewport: { width: 1280, height: 800 },
  });
  const page = await browser.newPage();
  /* headless-shell بلا مؤشر — نكسر matchMedia لنقطة دقيقة كي يُركَّب الميلان ونختبره بيد فعلية */
  await page.evaluateOnNewDocument(() => {
    const orig = window.matchMedia.bind(window);
    window.matchMedia = (q) => q.includes("pointer: fine")
      ? { matches: true, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }
      : orig(q);
  });
  let consoleErrs = 0, csp = 0;
  page.on("console", (m) => { if (m.type() === "error") { const u = (m.location() && m.location().url) || ""; if (/Failed to load resource/.test(m.text()) && /fonts\.(googleapis|gstatic)/.test(u)) return; consoleErrs++; if (/Content Security Policy|Refused/i.test(m.text())) csp++; } });
  page.on("pageerror", () => consoleErrs++);
  page.on("requestfailed", (r) => { if (!envFail(r.url(), r.failure()?.errorText)) consoleErrs++; });
  const checks = [];
  const C = (name, ok, extra) => { checks.push(ok); console.log((ok ? "✓" : "✗") + " " + name + (extra ? " — " + extra : "")); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  try {
    fs.mkdirSync(OUT, { recursive: true });

    /* 1) موقع THE SUPER — الطابع الذهبي */
    await page.goto(BASE + SUPER, { waitUntil: "networkidle2", timeout: 30000 });
    const errs1 = consoleErrs, csp1 = csp;
    C("التحميل بلا أخطاء كونسول", errs1 === 0, "errors=" + errs1 + " csp=" + csp1);
    C("لا مخالفة CSP", csp1 === 0, "السكربتات خارجية كما يجب");
    const cls = await page.evaluate(() => document.body.className);
    C("طابع THE SUPER", cls.includes("tpl-super"), cls);
    const gold = await page.evaluate(() => getComputedStyle(document.body).getPropertyValue("--a2").trim());
    C("التوهج الذهبي متصل", /ffd700/i.test(gold), "--a2=" + gold);

    /* 2) الظهور المتسلسل — أول ما يفتح بلا تمرير */
    await sleep(1600);
    const rvIn0 = await page.$$eval(".rv-in", (e) => e.length);
    const rvTotal = await page.$$eval("[data-rv]", (e) => e.length);
    C("الظهور المتسلسل يعمل فور الفتح", rvIn0 > 0 && rvIn0 < rvTotal, rvIn0 + " ظهر من " + rvTotal);

    /* 3) التحويم ثلاثي الأبعاد — يد الفأرة تميل البطاقة */
    const card = await page.$("[data-tilt]");
    await card.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await sleep(900);
    let box = await card.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
    await sleep(240);
    let tr = await card.evaluate((el) => el.style.transform);
    if (!tr.includes("rotateY")) {
      await card.evaluate((el) => {
        const r = el.getBoundingClientRect();
        el.dispatchEvent(new PointerEvent("pointermove", { pointerType: "mouse", clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true }));
      });
      await sleep(200);
      tr = await card.evaluate((el) => el.style.transform);
    }
    C("التحويم ثلاثي الأبعاد يميل", tr.includes("rotateY"), tr.slice(0, 56));

    /* 4) التمرير — الظهور يكمل والعدّادات تحسب */
    const totalH = await page.evaluate(() => document.body.scrollHeight);
    for (let y = 0; y < totalH; y += 640) {
      await page.evaluate((yy) => window.scrollTo({ top: yy, behavior: "instant" }), y);
      await sleep(260);
    }
    await sleep(1200);
    const rvAll = await page.$$eval(".rv-in", (e) => e.length);
    C("الظهور بالتمرير يكمل كاملاً", rvAll === rvTotal, rvAll + "/" + rvTotal);
    const cnt = await page.$eval("[data-cnt]", (el) => el.textContent);
    C("العدّادات تحسب فعلاً", cnt !== "00", "cnt=" + cnt);
    const reelHref = await page.$$eval("a .reel", (els) => els.map((e) => e.parentElement.href || ""));
    C("بطاقات الريلز بروابط إنستغرام", reelHref.length > 0 && reelHref.every((h) => /instagram\.com|instagr\.am/.test(h)), "n=" + reelHref.length);

    /* 5) لقطة سطح المكتب للمالك */
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await sleep(1300);
    await page.screenshot({ path: OUT + "/preview-super-desktop.png" });

    /* 6) الهاتف — 390×844 بلا فيض أفقي + لقطة كاملة */
    await page.setViewport({ width: 390, height: 844 });
    await sleep(700);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    C("بلا فيض أفقي على الهاتف", overflow <= 1, "overflow=" + overflow + "px");
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await sleep(1100);
    await page.screenshot({ path: OUT + "/preview-super-mobile.png", fullPage: true });

    /* 7) موقع PRO — الطابع الزجاجي */
    const p3 = await browser.newPage();
    let err3 = 0;
    p3.on("console", (m) => { if (m.type() === "error") { const u = (m.location() && m.location().url) || ""; if (/Failed to load resource/.test(m.text()) && /fonts\.(googleapis|gstatic)/.test(u)) return; err3++; } });
    p3.on("pageerror", () => err3++);
    p3.on("requestfailed", (r) => { if (!envFail(r.url(), r.failure()?.errorText)) err3++; });
    await p3.goto(BASE + PRO, { waitUntil: "networkidle2", timeout: 30000 });
    const cls3 = await p3.evaluate(() => document.body.className);
    C("طابع PRO زجاجي بلا أخطاء", cls3.includes("tpl-pro") && err3 === 0, cls3 + " errors=" + err3);
    await p3.screenshot({ path: OUT + "/preview-pro-desktop.png" });
    await p3.close();

    /* 8) موقع تجربة حي — عدّاد خارجي يعدّ */
    const p2 = await browser.newPage();
    let err2 = 0;
    p2.on("console", (m) => { if (m.type() === "error") { const u = (m.location() && m.location().url) || ""; if (/Failed to load resource/.test(m.text()) && /fonts\.(googleapis|gstatic)/.test(u)) return; err2++; } });
    p2.on("pageerror", () => err2++);
    p2.on("requestfailed", (r) => { if (!envFail(r.url(), r.failure()?.errorText)) err2++; });
    await p2.setViewport({ width: 390, height: 844 });
    await p2.goto(BASE + TRIAL, { waitUntil: "networkidle2", timeout: 30000 });
    const before = await p2.$eval("#cd", (el) => el.textContent);
    await sleep(2300);
    const after = await p2.$eval("#cd", (el) => el.textContent);
    C("عدّاد التجربة يعدّ ثوانياً (خارجي CSP-safe)", /\d/.test(after) && after !== before, before + " ← " + after);
    C("موقع التجربة بلا أخطاء", err2 === 0, "errors=" + err2);
    await p2.screenshot({ path: OUT + "/preview-trial-mobile.png" });
    await p2.close();
  } catch (e) {
    C("الرحلة نفسها اكتملت", false, String(e).slice(0, 160));
  }

  await browser.close();
  const ok = checks.filter(Boolean).length, total = checks.length;
  console.log(`\n═══ الرحلة البشرية: ${ok}/${total} ═══`);
  process.exit(ok === total ? 0 : 1);
})();
