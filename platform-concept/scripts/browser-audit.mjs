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
const screenshots = [];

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

    const response = await page.goto(previewUrl, { waitUntil: 'networkidle', timeout: 45000 });
    assert.equal(response?.status(), 200, `${viewport.name}: public landing page returns HTTP 200`);
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.locator('#plans').isVisible(), true, `${viewport.name}: pricing and trial information is public`);
    assert.equal(await page.locator('#faq').isVisible(), true, `${viewport.name}: product details are public`);
    const layout = await page.evaluate(() => ({
      viewport: innerWidth,
      document: document.documentElement.scrollWidth,
      direction: document.documentElement.dir,
      arabicFonts: document.fonts.check('600 24px ReemKufi', 'سير') && document.fonts.check('400 14px IBMPlexArabic', 'منصة المتاجر'),
      latinDigitsOnly: !/[٠-٩۰-۹]/u.test(document.body.innerText),
    }));
    assert.ok(layout.document <= layout.viewport, `${viewport.name}: no horizontal overflow (${layout.document}px > ${layout.viewport}px)`);
    assert.ok(layout.arabicFonts, `${viewport.name}: locally hosted Arabic fonts load`);
    assert.equal(layout.direction, 'rtl', `${viewport.name}: Arabic landing is RTL`);
    assert.equal(layout.latinDigitsOnly, true, `${viewport.name}: rendered text uses Latin digits only`);
    const sceneSpace = await page.evaluate(() => {
      const scene = document.querySelector('#threeWorld').getBoundingClientRect();
      const dashboard = document.querySelector('.dashboard-window').getBoundingClientRect();
      return dashboard.top - scene.top;
    });
    assert.ok(sceneSpace >= 140, `${viewport.name}: the 3D planet has visible room above the dashboard (${sceneSpace}px)`);

    for (const locale of ['en', 'fr', 'ar']) {
      await page.locator('#languageToggle').click();
      await page.evaluate(() => document.fonts.ready);
      const localizedLayout = await page.evaluate(() => {
        const headings = [...document.querySelectorAll('h1,h2,h3')].filter(node => node.offsetWidth && !node.matches('.mock-heading h2'));
        const collisions = headings.flatMap(node => {
          const next = node.nextElementSibling;
          if (!next || !next.getClientRects().length) return [];
          return node.getBoundingClientRect().bottom > next.getBoundingClientRect().top + 1 ? [node.innerText] : [];
        });
        return {
          lang: document.documentElement.lang,
          dir: document.documentElement.dir,
          width: document.documentElement.scrollWidth,
          headingsOverflow: headings.filter(node => node.scrollWidth > node.clientWidth + 2).map(node => node.innerText),
          collisions,
          latinFonts: document.fonts.check('600 24px ReemKufi', 'Business performance') && document.fonts.check('400 14px IBMPlexLatin', 'activité commerciale'),
        };
      });
      assert.equal(localizedLayout.lang, locale, `${viewport.name}: language switch reaches ${locale}`);
      assert.equal(localizedLayout.dir, locale === 'ar' ? 'rtl' : 'ltr', `${viewport.name}: ${locale} uses its correct reading direction`);
      assert.ok(localizedLayout.width <= viewport.width, `${viewport.name}/${locale}: no horizontal overflow (${localizedLayout.width}px > ${viewport.width}px)`);
      if (locale !== 'ar') {
        assert.ok(localizedLayout.latinFonts, `${viewport.name}/${locale}: Latin headline fonts load`);
        assert.deepEqual(localizedLayout.headingsOverflow, [], `${viewport.name}/${locale}: headings fit their boxes`);
        assert.deepEqual(localizedLayout.collisions, [], `${viewport.name}/${locale}: headings do not collide with following content`);
      }
    }

    if (viewport.name === 'desktop') {
      await page.locator('#languageToggle').click();
      assert.equal(await page.locator('html').getAttribute('lang'), 'en', 'public landing switches to English');
      assert.equal(await page.locator('html').getAttribute('dir'), 'ltr', 'English landing is LTR');
      assert.ok((await page.locator('#plans').innerText()).includes('DZD'), 'English pricing section has localized currency');
      await page.locator('#languageToggle').click();
      assert.equal(await page.locator('html').getAttribute('lang'), 'fr', 'public landing switches to French');
      assert.equal(await page.locator('html').getAttribute('dir'), 'ltr', 'French landing remains LTR');
      await page.locator('#languageToggle').click();
      assert.equal(await page.locator('html').getAttribute('lang'), 'ar', 'public landing restores Arabic');
      await page.locator('a[href="#plans"]').first().click();
      assert.ok(page.url().endsWith('#plans'), 'primary calls to action lead to public plan information');
    }
    const screenshotPath = path.join(screenshotDir, `sayyer-public-${viewport.name}.png`);
    await page.screenshot({ path: screenshotPath, fullPage: true });
    screenshots.push(screenshotPath);

    for (const internalPath of ['/admin.html', '/admin', '/admin/']) {
      const internalAsset = await page.request.get(new URL(internalPath, previewUrl).href);
      assert.equal(internalAsset.status(), 404, `${viewport.name}: internal manager route ${internalPath} is not directly exposed`);
    }
    assert.deepEqual(badResponses, [], `${viewport.name}: public resources load successfully`);
    assert.deepEqual(errors, [], `${viewport.name}: no browser errors`);
    await context.close();
  }
  console.log(JSON.stringify({ status: 'passed', previewUrl, viewports: ['1440x1000', '390x844', '320x740'], screenshots }, null, 2));
} catch (error) {
  const message = String(error?.message || error).replace(/[\r\n%]/g, ' ');
  console.log(`::error title=Sayyer public site audit failed::${message}`);
  console.error(error?.stack || error);
  throw error;
} finally {
  await browser.close();
}
