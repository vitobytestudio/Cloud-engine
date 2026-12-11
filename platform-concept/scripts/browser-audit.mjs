import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const playwrightRoot = process.env.PW_DIR;
const previewUrl = process.env.PREVIEW_URL;
const screenshotDir = process.env.SCREENSHOT_DIR || process.env.RUNNER_TEMP || process.cwd();
assert.ok(playwrightRoot, 'PW_DIR must point to the temporary Playwright install');
assert.ok(previewUrl, 'PREVIEW_URL must be set to the isolated review deployment');
const { chromium } = await import(pathToFileURL(path.join(playwrightRoot, 'node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({ headless: true });
const problems = [];
const screenshots = [];
let stage = 'browser launch';

try {
  for (const viewport of [{ name: 'desktop', width: 1440, height: 1000 }, { name: 'mobile', width: 390, height: 844 }, { name: 'narrow', width: 320, height: 740 }]) {
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors = [];
    const badResponses = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('response', response => {
      const url = new URL(response.url());
      if (url.origin === new URL(previewUrl).origin && response.status() >= 400) badResponses.push(`${url.pathname}: ${response.status()}`);
    });
    stage = `${viewport.name}: load document and static resources`;
    const response = await page.goto(previewUrl, { waitUntil: 'networkidle', timeout: 45000 });
    assert.equal(response?.status(), 200, `${viewport.name}: page returns HTTP 200`);
    await page.evaluate(() => document.fonts.ready);
    const layout = await page.evaluate(() => ({
      viewport: innerWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
      headingFont: getComputedStyle(document.querySelector('h1')).fontFamily,
      bodyFont: getComputedStyle(document.body).fontFamily,
      kufiArabic: document.fonts.check('600 24px "Reem Kufi"', 'مدار'),
      plexArabic: document.fonts.check('400 14px "IBM Plex"', 'منصة المتاجر'),
      direction: document.documentElement.dir,
      navVisible: getComputedStyle(document.querySelector('#sidebar')).display !== 'none',
      rowLayout: getComputedStyle(document.querySelector('#storeRows tr')).display
    }));
    stage = `${viewport.name}: viewport layout ${JSON.stringify(layout)}`;
    assert.ok(layout.document <= layout.viewport, `${viewport.name}: document must not overflow horizontally (${layout.document}px > ${layout.viewport}px)`);
    assert.ok(layout.kufiArabic && layout.plexArabic, `${viewport.name}: local Arabic fonts load`);
    assert.equal(layout.direction, 'rtl', `${viewport.name}: Arabic layout is RTL`);
    if (viewport.name === 'mobile' || viewport.name === 'narrow') assert.equal(layout.rowLayout, 'grid', `${viewport.name}: store rows become readable cards instead of a squeezed table`);
    const screenshotPath = path.join(screenshotDir, `platform-ui-${viewport.name}.png`);
    await page.screenshot({ path: screenshotPath, fullPage: true });
    screenshots.push(screenshotPath);

    if (viewport.name === 'desktop') {
      stage = 'desktop: pending filter and activation dialog interactions';
      await page.getByRole('tab', { name: /بانتظار التفعيل|Pending activation|Activation en attente/ }).click();
      assert.equal(await page.locator('#storeRows tr:visible').count(), 2, 'pending filter shows only two fictional pending stores');
      await page.getByRole('button', { name: /مراجعة|Review|Vérifier/ }).first().click();
      const confirm = page.locator('#confirmActivation');
      assert.equal(await confirm.isDisabled(), true, 'activation remains disabled until confirmation requirements are met');
      await page.locator('#termSelect').selectOption('30');
      await page.locator('#paymentCheck').check();
      assert.equal(await confirm.isDisabled(), false, 'demo activation enables only after both sample inputs are set');
      await confirm.click();
      assert.equal(await page.locator('#storeRows tr').first().getAttribute('data-status'), 'pending', 'the mock never changes store state');
      assert.match(await page.locator('#toastRegion').innerText(), /لم يُنشأ اشتراك حقيقي|no real subscription|aucun abonnement réel/i);
      await page.locator('#languageButton').click();
      await page.evaluate(() => document.fonts.ready);
      const latinHeadingFont = await page.evaluate(() => document.fonts.check('600 24px "Reem Kufi"', 'cœur français'));
      assert.equal(latinHeadingFont, true, 'Latin extended Reem Kufi loads for English and French headings');
      assert.equal(await page.locator('html').getAttribute('dir'), 'ltr', 'English locale switches to LTR');
      await page.locator('#languageButton').click();
      assert.equal(await page.locator('html').getAttribute('dir'), 'ltr', 'French locale stays LTR');
      await page.locator('#languageButton').click();
      assert.equal(await page.locator('html').getAttribute('dir'), 'rtl', 'switching back restores Arabic RTL');
    }
    assert.deepEqual(badResponses, [], `${viewport.name}: all static assets load successfully`);
    assert.deepEqual(errors, [], `${viewport.name}: no browser errors`);
    await context.close();
  }
  console.log(JSON.stringify({ status: 'passed', previewUrl, viewports: ['1440x1000', '390x844', '320x740'], screenshots }, null, 2));
} catch (error) {
  const message = String(error?.message || error).replace(/[\r\n%]/g, ' ');
  console.log(`::error title=Deployed UI audit failed::${stage} — ${message}`);
  console.error(error?.stack || error);
  throw error;
} finally {
  await browser.close();
}
