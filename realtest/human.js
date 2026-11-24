/* ═══ الرحلة البشرية الحقيقية v2 — بعد الإصلاحات: كل ما كان ميتاً بالمعالجات المضمنة يُختبر بيد حية ═══ */
const puppeteer = require("puppeteer-core");
const chromium = require("@sparticuz/chromium").default;
const fs = require("fs");
const path = require("path");

const BASE = "http://127.0.0.1:8792";
const RUN = Date.now().toString(36); /* هوية فريدة كل جولة — لا تلوث بين الجولات */
const SHOTS = path.join(__dirname, "shots");
fs.mkdirSync(SHOTS, { recursive: true });

let pass = 0, fail = 0, cspViolations = 0;
const bugs = [];
const ok = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("✓ " + name + (extra ? " — " + extra : "")); }
  else { fail++; console.log("::error::✗ الرحلة البشرية: " + name + (extra ? " — " + extra.slice(0, 200) : "")); bugs.push(name + (extra ? " | " + extra : "")); }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, name + ".png") }).then(() => console.log("  📸 " + name));
const humanType = async (page, sel, text) => {
  await page.focus(sel);
  await page.evaluate((s) => { const el = document.querySelector(s); if (el) el.value = ""; }, sel);
  for (const ch of text) { await page.keyboard.type(ch, { delay: 25 + Math.floor(Math.random() * 45) }); await sleep(12); }
};

(async () => {
  /* المتصفح: كروم مشغّلات CI إن وجد (CHROME_PATH)، وإلا ثنائي الحزمة المضمن (الساندبوكس) */
  let execPath = process.env.CHROME_PATH || "";
  let extraArgs = ["--no-sandbox", "--disable-setuid-sandbox"];
  if (!execPath) {
    execPath = await chromium.executablePath();
    extraArgs = [...chromium.args, ...extraArgs];
  } else {
    for (const c of ["google-chrome-stable", "google-chrome", "chromium", "chromium-browser"]) {
      try { execPath = require("node:child_process").execSync("which " + c, { encoding: "utf8" }).trim(); break; } catch {}
    }
  }
  const browser = await puppeteer.launch({
    executablePath: execPath,
    args: process.env.CHROME_PATH ? [...extraArgs, "--disable-gpu", "--disable-dev-shm-usage"] : extraArgs,
    /* كروم الحديث (132+) أزال headless القديم — shell للثنائي المضمن فقط، والجديد للكروم الحقيقي */
    headless: process.env.CHROME_PATH ? true : "shell",
    defaultViewport: { width: 390, height: 844 },
  });
  const consoleMsgs = [];
  const newPage = async (label) => {
    const page = await browser.newPage();
    page.on("console", (m) => {
      const t = m.text();
      if (t.includes("Content Security Policy")) {
        if (t.includes("script-src")) { cspViolations++; consoleMsgs.push(`[${label}] CSP-script: ${t.slice(0, 110)}`); }
        else consoleMsgs.push(`[${label}] CSP-img: ${t.slice(0, 90)}`);
      }
      else if (m.type() === "error" && !t.includes("favicon")) consoleMsgs.push(`[${label}] error: ${t.slice(0, 160)}`);
    });
    page.on("pageerror", (e) => consoleMsgs.push(`[${label}] PAGEERROR: ${String(e).slice(0, 200)}`));
    return page;
  };
  const errText = (page) => page.evaluate(() => document.querySelector("#a-err")?.textContent.trim() || "");

  /* ═══ J0: الشعار الذي كان ميتاً بالـCSP ═══ */
  console.log("\n═══ J0: شعار NEXUS (كان ميتاً بالمعالج المضمن) ═══");
  const p0 = await newPage("J0");
  await p0.goto(BASE + "/#/auth", { waitUntil: "networkidle2", timeout: 30000 });
  await sleep(900);
  await p0.evaluate(() => document.querySelector(".brand")?.click());
  await sleep(900);
  const hash0 = await p0.evaluate(() => location.hash);
  await shot(p0, "01-brand-click");
  ok("الشعار ينقل للرئيسية (كان ميتاً بالCSP)", hash0 === "#/" || hash0 === "", hash0);
  await p0.close();

  /* ═══ J1: بلاغ المالك — خطأ ← يظهر ← أول تصحيح يمسحه ← إنشاء ناجح ═══ */
  console.log("\n═══ J1: التسجيل — خطأ ثم تصحيح ثم إنشاء (بلاغ المالك) ═══");
  const p1 = await newPage("J1");
  await p1.goto(BASE + "/#/auth", { waitUntil: "networkidle2", timeout: 30000 });
  await sleep(800);
  await p1.evaluate(() => { document.querySelector('.seg [data-m="reg"]')?.click(); });
  await sleep(600);
  await humanType(p1, "#r-name", "علي بوعلام");
  await humanType(p1, "#r-store", "متجر علي للهواتف");
  await humanType(p1, "#r-slug", "Ali_Store");
  await humanType(p1, "#r-email", "ali.boualem." + RUN + "@gmail.com");
  await humanType(p1, "#r-pass", "Secret-99");
  await p1.evaluate(() => document.querySelector("#r-go")?.click());
  await sleep(1800);
  const e1 = await errText(p1);
  await shot(p1, "02-error-shown");
  ok("الخطأ ظهر للمستخدم", e1.length > 0, "«" + e1.slice(0, 44) + "»");
  /* أول حرف تصحيح يمسح الخطأ العالق */
  await p1.focus("#r-slug");
  await p1.keyboard.type("x", { delay: 30 });
  await sleep(400);
  const e1b = await errText(p1);
  ok("أول حرف تصحيح مسح الخطأ العالق (جديد)", e1b === "", "«" + e1b.slice(0, 30) + "»");
  await humanType(p1, "#r-slug", "xali-" + RUN + "-store");
  await shot(p1, "03-fixed");
  await p1.evaluate(() => document.querySelector("#r-go")?.click());
  await sleep(3500);
  const hash1 = await p1.evaluate(() => location.hash);
  const e2 = await errText(p1);
  await shot(p1, "04-created-dashboard");
  ok("بعد التصحيح: الحساب أُنشئ والرحلة وصلت اللوحة", hash1.startsWith("#/dash"), hash1 + " err=«" + e2.slice(0, 30) + "»");
  await p1.close();

  /* ═══ J5: زر «إضافة منتج» الذي كان ميتاً — دورة منتج كاملة بيد حية ═══ */
  console.log("\n═══ J5: زر الإضافة (كان ميتاً بالCSP) — إضافة منتج كاملة ═══");
  const p5 = await newPage("J5");
  await p5.goto(BASE + "/#/auth", { waitUntil: "networkidle2", timeout: 30000 });
  await sleep(900);
  await humanType(p5, "#a-email", "ali.boualem." + RUN + "@gmail.com");
  await humanType(p5, "#a-pass", "Secret-99");
  await p5.evaluate(() => document.querySelector("#a-go")?.click());
  await sleep(3000);
  const dashHash = await p5.evaluate(() => location.hash);
  ok("تاجر J1 دخل لوحته للجولة نفسها", dashHash.startsWith("#/dash"), dashHash);
  await p5.goto(BASE + "/#/dash/products", { waitUntil: "networkidle2", timeout: 30000 });
  await sleep(1400);
  await shot(p5, "05-dash-products");
  await p5.evaluate(() => { document.querySelector('[data-act="pe"]')?.click(); });
  await sleep(900);
  const editorUp = await p5.evaluate(() => !!document.querySelector("#e-title"));
  await shot(p5, "06-editor-open");
  ok("زر «إضافة منتج» يفتح المحرر (كان ميتاً بالCSP)", editorUp);
  if (editorUp) {
    await humanType(p5, "#e-title", "ساعة الحصن الذكية v2");
    await humanType(p5, "#e-desc", "بطارية أسبوعين وشاشة أموليد وضمان سنة كاملة مع التوصيل لكل الولايات");
    await p5.evaluate(() => {
      const el = document.querySelector("#e-price"); if (el) { el.value = "5900"; el.dispatchEvent(new Event("input", { bubbles: true })); }
      const c = document.querySelector("#e-cat"); if (c) { c.value = "electronics"; c.dispatchEvent(new Event("change", { bubbles: true })); }
    });
    await shot(p5, "07-editor-filled");
    await p5.evaluate(() => document.querySelector("#e-save")?.click());
    await sleep(2500);
    await shot(p5, "08-product-saved");
    const listed = await p5.evaluate(() => document.body.innerText.includes("ساعة الحصن الذكية v2"));
    ok("المنتج الجديد ظهر في قائمة متجر التاجر", listed);
  }
  await p5.close();

  /* ═══ J4: زائر يشتري كإنسان — الفيد ← متجر ← منتج ← استمارة الطلب ═══ */
  console.log("\n═══ J4: زائر حقيقي يشتري ═══");
  const p4 = await newPage("J4");
  await p4.goto(BASE + "/#/", { waitUntil: "networkidle2", timeout: 30000 });
  await sleep(1300);
  const feedCards = await p4.$$eval(".p-card", (els) => els.length).catch(() => 0);
  await shot(p4, "09-home-feed");
  ok("الفيد يعرض منتجات (.p-card)", feedCards > 0, "cards=" + feedCards);
  await p4.evaluate(() => { const a = [...document.querySelectorAll('a[href*="#/s/"]')][0]; if (a) a.click(); });
  await sleep(1300);
  await shot(p4, "10-store");
  await p4.evaluate(() => { const a = [...document.querySelectorAll('a[href*="#/p/"]')][0]; if (a) a.click(); });
  await sleep(1300);
  await p4.evaluate(() => { [...document.querySelectorAll("button")].find((b) => b.textContent.includes("اطلب"))?.click(); });
  await sleep(900);
  await shot(p4, "11-order-sheet");
  await humanType(p4, "#o-name", "محمد الأمين");
  await humanType(p4, "#o-phone", "0551234567");
  await p4.evaluate(() => {
    const w = document.querySelector("#o-wil");
    if (w) { w.value = "16"; w.dispatchEvent(new Event("change", { bubbles: true })); }
  });
  await sleep(900);
  await p4.evaluate(() => {
    const c = document.querySelector("#o-com");
    if (c) { const o = c.querySelector("option[value]:not([value=''])") || c.querySelector("option:nth-child(2)"); if (o) { c.value = o.value; c.dispatchEvent(new Event("change", { bubbles: true })); } }
  });
  await humanType(p4, "#o-addr", "شارع ديدوش مراد 12، الجزائر الوسطى");
  await shot(p4, "12-order-filled");
  await p4.evaluate(() => document.querySelector("#o-send")?.click());
  await sleep(2500);
  await shot(p4, "13-order-result");
  const bodyTxt = await p4.evaluate(() => document.body.innerText.slice(0, 500));
  ok("الطلبية تأكدت برقم ظاهر للزبون", /o_[a-z0-9]+|تم استلام/.test(bodyTxt), bodyTxt.split("\n").find((l) => /o_|تم استلام/.test(l))?.slice(0, 60) || "لم يظهر");
  await p4.close();

  /* ═══ J3: دخول خاطئ ← صحيح ═══ */
  console.log("\n═══ J3: الدخول — خطأ ثم صواب ═══");
  const p3 = await newPage("J3");
  await p3.goto(BASE + "/#/auth", { waitUntil: "networkidle2", timeout: 30000 });
  await sleep(800);
  await humanType(p3, "#a-email", "ali.boualem." + RUN + "@gmail.com");
  await humanType(p3, "#a-pass", "WrongPass-01");
  await p3.evaluate(() => document.querySelector("#a-go")?.click());
  await sleep(1800);
  const e4 = await errText(p3);
  await shot(p3, "14-wrong-pass");
  ok("خطأ كلمة السر ظهر", e4.length > 0, "«" + e4.slice(0, 40) + "»");
  await humanType(p3, "#a-pass", "Secret-99");
  await p3.evaluate(() => document.querySelector("#a-go")?.click());
  await sleep(3000);
  const hash3 = await p3.evaluate(() => location.hash);
  ok("الدخول الصحيح وصل اللوحة", hash3.startsWith("#/dash"), hash3);
  await p3.close();

  /* ═══ J6: نقر متسارع على إنشاء الحساب — لا ازدواج ولا علّق (طبقات الحماية الثلاث) ═══ */
  console.log("\n═══ J6: نقر متسارع ×3 على زر إنشاء الحساب ═══");
  const p6 = await newPage("J6");
  await p6.goto(BASE + "/#/auth", { waitUntil: "networkidle2", timeout: 30000 });
  await sleep(800);
  await p6.evaluate(() => { document.querySelector('.seg [data-m="reg"]')?.click(); });
  await sleep(600);
  await humanType(p6, "#r-name", "ناقة المبارك");
  await humanType(p6, "#r-store", "حلويات ناقة");
  await humanType(p6, "#r-slug", "Ali_Store");
  await humanType(p6, "#r-email", "naqa.m." + RUN + "@gmail.com");
  await humanType(p6, "#r-pass", "Secret-77");
  /* ثلاث نقرات متتالية سريعة جداً قبل أي رد */
  await p6.evaluate(() => {
    const b = document.querySelector("#r-go");
    b.click(); b.click(); b.click();
  });
  await sleep(2500);
  const b6 = await p6.evaluate(() => { const x = document.querySelector("#r-go"); return { disabled: x.disabled, op: x.style.opacity }; });
  const e6 = await p6.evaluate(() => document.querySelector("#a-err")?.textContent.trim() || "");
  await shot(p6, "15-rapid-clicks");
  ok("بعد النقر المتسارع: الزر حر وشفافيته سليمة (لا علّق)", b6 && !b6.disabled && b6.op !== ".6", JSON.stringify(b6));
  ok("رسالة الخطأ واحدة واضحة (لا ازدواج)", e6.length > 0 && !e6.includes("undefined"), "«" + e6.slice(0, 40) + "»");
  /* والتصحيح يمر فوراً — العلّق القديم كان يموت هنا */
  await humanType(p6, "#r-slug", "naqa-" + RUN + "-sweets");
  await p6.evaluate(() => document.querySelector("#r-go")?.click());
  await sleep(3500);
  const hash6 = await p6.evaluate(() => location.hash);
  ok("النقر المتسارع لم يفسد المحاولة: الحساب أُنشئ بعد التصحيح", hash6.startsWith("#/dash"), hash6);
  await p6.close();

  /* ═══ الحكم ═══ */
  console.log("\n═══ كونسول الرحلة ═══");
  consoleMsgs.slice(0, 8).forEach((m) => console.log("  ⚠ " + m));
  ok("صفر انتهاكات CSP في متصفح حقيقي (كانت 5)", cspViolations === 0, "n=" + cspViolations);
  const jsErrs = consoleMsgs.filter((m) => m.includes("PAGEERROR") || (m.includes("error:") && !m.includes("Failed to load resource")));
  ok("صفر أخطاء JavaScript عبر الرحلة", jsErrs.length === 0, jsErrs.slice(0, 2).join(" | ").slice(0, 120));
  console.log("\n═══ الحكم البشري: " + pass + " اجتاز | " + fail + " سقط ═══");
  if (bugs.length) { console.log("الأعطال:"); bugs.forEach((b) => console.log("  • " + b)); }
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("انقطاع الرحلة:", e.message.slice(0, 300)); process.exit(2); });
