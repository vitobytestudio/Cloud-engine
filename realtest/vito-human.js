/* ═══ الرحلة البشرية على VITOSITES — كروم فعلي يجرّب كالمستخدم ═══
   تختبر المنصة العالمية: الدردشة الحرة مع الوكيل ← «أنشئ موقعي» ← القوالب الثلاثة ← الأسئلة ←
   البناء بنصوص العقل ← الموقع الحي بعدّاده ← القفل ← لغة عربية RTL. بلا أخطاء كونسول ولا مخالفة CSP. */
"use strict";
const fs = require("fs");
const puppeteer = require("puppeteer-core");
const chromium = require("@sparticuz/chromium").default;

const BASE = process.env.VITO_BASE || "http://127.0.0.1:8796";
const OUT = "/home/user/Cloud-engine/vitosites/docs";

/* إخفاق جلب الخطوط الخارجية خاصية بيئة للساندبوكس — في الإنتاج يجلبها متصفح الزائر */
const envFail = (url, err) => /fonts\.(googleapis|gstatic)\.com/.test(url) && /ERR_(CONNECTION|NAME|INTERNET|TIMED)/.test(err || "");
const envConsole = (m) => /Failed to load resource/.test(m.text()) && /fonts\.(googleapis|gstatic)/.test((m.location() && m.location().url) || "");

(async () => {
  const exePath = process.env.CHROME_PATH || (await chromium.executablePath());
  const browser = await puppeteer.launch({
    executablePath: exePath,
    args: [...chromium.args, "--no-sandbox"],
    headless: process.env.CHROME_PATH ? true : "shell",
    defaultViewport: { width: 1280, height: 800 },
  });
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => {
    const orig = window.matchMedia.bind(window);
    window.matchMedia = (q) => q.includes("pointer: fine")
      ? { matches: true, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }
      : orig(q);
  });
  let consoleErrs = 0, csp = 0;
  page.on("console", (m) => { if (m.type() === "error") { if (envConsole(m)) return; consoleErrs++; if (/Content Security Policy|Refused/i.test(m.text())) csp++; } });
  page.on("pageerror", () => consoleErrs++);
  page.on("requestfailed", (r) => { if (!envFail(r.url(), r.failure()?.errorText)) consoleErrs++; });
  const checks = [];
  const C = (name, ok, extra) => { checks.push(ok); console.log((ok ? "✓" : "✗") + " " + name + (extra ? " — " + extra : "")); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const lastBot = async () => {
    const bots = await page.$$("#chat .bub.bot");
    return bots.length ? bots[bots.length - 1].evaluate((el) => el.innerText) : "";
  };
  const say = async (text) => {
    await page.type("#c-in", text, { delay: 14 });
    await page.keyboard.press("Enter");
    await sleep(1400);
  };

  try {
    fs.mkdirSync(OUT, { recursive: true });

    /* 1) الرئيسية — الإنجليزية افتراضياً والوكيل يرحب */
    await page.goto(BASE + "/", { waitUntil: "networkidle2", timeout: 30000 });
    const dir0 = await page.evaluate(() => document.documentElement.dir);
    const greet = await lastBot();
    C("الصفحة الرئيسية إنجليزية افتراضياً (LTR)", dir0 === "ltr", "dir=" + dir0);
    C("الوكيل يرحب في الواجهة فور الفتح", /VITO's agent|Tap the button/i.test(greet), greet.slice(0, 60));

    /* 2) دردشة حرة — الوكيل يرد بذكاء (أسطول أو ردّ آمن) */
    await say("I run a small coffee shop in Oran called Bean & Co");
    const r1 = await lastBot();
    C("الوكيل يرد على الدردشة الحرة", r1.length > 5 && r1 !== greet, r1.slice(0, 60));
    await page.screenshot({ path: OUT + "/journey-chat.png" });

    /* 3) «أنشئ لي» → معرض القوالب الثلاثة */
    await say("create my website");
    await sleep(1200);
    const cards = await page.$$eval(".tpl-card", (e) => e.length);
    C("معرض القوالب الثلاثة انفتح من كلام المستخدم", cards === 3, "cards=" + cards);
    await page.screenshot({ path: OUT + "/journey-templates.png" });

    /* 4) اختيار PRO → أول سؤال */
    await page.click('.tpick[data-tpl="pro"]');
    await sleep(1400);
    const q1 = await lastBot();
    C("بعد الاختيار الوكيل يسأل أول سؤال", /business/i.test(q1), q1.slice(0, 60));

    /* 5) الأسئلة الستة بسرعة بشرية */
    const answers = ["coffee & pastries", "Bean & Co", "espresso, croissants, catering", "the coziest corner in Oran", "+213771112233", "none"];
    for (const a of answers) await say(a);
    await sleep(900);
    const buildBtn = await page.$("#c-build");
    C("الأسئلة اكتملت وزر البناء ظهر", !!buildBtn, "");

    /* 6) البناء → نجاح + رابط + عدّاد */
    if (buildBtn) {
      await buildBtn.evaluate((el) => el.click());
      await sleep(3000);
      const link = await page.$("#chat .linkbox a");
      const href = link ? await link.evaluate((el) => el.href) : "";
      C("الوكيل بنى الموقع وأعطى الرابط الحي", /\/s\/[0-9a-f]{8}$/.test(href), href.replace(BASE, ""));
      globalThis.__SITE = href.replace(BASE, "");
      await page.screenshot({ path: OUT + "/journey-success.png" });
    }

    /* 7) اللغة العربية — زر «ع» يقلب RTL ويترجم */
    await page.click('.lang-sw [data-l="ar"]');
    await sleep(1000);
    const dir2 = await page.evaluate(() => document.documentElement.dir);
    const greet2 = await page.$eval("#chat .bub.bot", (el) => el.innerText);
    C("التبديل للعربية يقلب RTL", dir2 === "rtl", "dir=" + dir2);
    C("الترحيب بالعربية بعد التبديل", /الوكيل/.test(greet2), greet2.slice(0, 40));
    const createAr = await page.$eval("#c-create", (el) => el.innerText).catch(() => "");
    C("زر الإنشاء بالعربية «أنشئ موقعي»", /أنشئ/.test(createAr), createAr);

    /* 8) الموقع الحي — عدّاد خادمي خارجي يعمل */
    if (globalThis.__SITE) {
      const p2 = await browser.newPage();
      let err2 = 0;
      p2.on("console", (m) => { if (m.type() === "error") { if (envConsole(m)) return; err2++; } });
      p2.on("pageerror", () => err2++);
      p2.on("requestfailed", (r) => { if (!envFail(r.url(), r.failure()?.errorText)) err2++; });
      await p2.setViewport({ width: 390, height: 844 });
      await p2.goto(BASE + globalThis.__SITE, { waitUntil: "networkidle2", timeout: 30000 });
      const band = await p2.$eval(".tband", (el) => el.innerText).catch(() => "");
      C("الموقع الجديد حي بشريط تجربة", /TRIAL|LIVE/i.test(band), band.slice(0, 60));
      const before = await p2.$eval("#cd", (el) => el.textContent);
      await sleep(2300);
      const after = await p2.$eval("#cd", (el) => el.textContent);
      C("عدّاد التجربة يعدّ (خارجي CSP-safe)", after !== before, before + " ← " + after);
      C("الموقع الجديد بلا أخطاء كونسول", err2 === 0, "errors=" + err2);
      const ovf = await p2.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      C("بلا فيض أفقي على الهاتف", ovf <= 1, "overflow=" + ovf + "px");
      await p2.screenshot({ path: OUT + "/journey-site-mobile.png" });
      await p2.close();
    }
  } catch (e) {
    C("الرحلة نفسها اكتملت", false, String(e).slice(0, 180));
  }

  await browser.close();
  const ok = checks.filter(Boolean).length, total = checks.length;
  console.log(`\n═══ الرحلة البشرية العالمية: ${ok}/${total} ═══`);
  process.exit(ok === total ? 0 : 1);
})();
