const chromium = require("@sparticuz/chromium").default;
(async () => {
  const p = await chromium.executablePath();
  console.log("chromium path:", p);
  const puppeteer = require("puppeteer-core");
  const browser = await puppeteer.launch({
    executablePath: p,
    args: [...chromium.args, "--no-sandbox", "--disable-setuid-sandbox"],
    headless: "shell",
    defaultViewport: { width: 390, height: 844 },
  });
  const page = await browser.newPage();
  await page.setContent("<h1>hi from real chrome</h1>");
  const txt = await page.evaluate(() => document.body.innerText);
  console.log("RENDER:", txt);
  console.log("UA:", await browser.userAgent());
  await browser.close();
  console.log("REAL BROWSER OK ✓");
})().catch((e) => { console.error("FAIL:", e.message.slice(0, 400)); process.exit(1); });
