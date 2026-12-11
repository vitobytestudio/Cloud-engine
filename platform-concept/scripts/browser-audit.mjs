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
    const stores = [{ store_id: 'review-store-001', slug: 'sample-market', display_name: 'Sample Market', status: 'trial', trial_started_at: '2026-11-29T00:00:00.000Z', trial_ends_at: '2026-12-06T00:00:00.000Z', created_at: '2026-11-29T00:00:00.000Z', shard_key: 'review-shard' }];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('response', response => {
      const url = new URL(response.url());
      if (url.origin === new URL(previewUrl).origin && response.status() >= 400 && !url.pathname.startsWith('/api/')) badResponses.push(`${url.pathname}: ${response.status()}`);
    });
    await page.route('**/api/admin/session', route => route.fulfill({ status: 401, json: { error: 'unauthorized' } }));
    await page.route('**/api/admin/login', async route => {
      await route.fulfill({ status: 200, json: { authenticated: true, role: 'owner', csrfToken: 'synthetic-csrf-token' } });
    });
    await page.route('**/api/admin/stores', async route => {
      if (route.request().method() === 'POST') {
        const input = route.request().postDataJSON();
        stores.push({ store_id: `review-store-${stores.length + 1}`, slug: input.slug, display_name: input.displayName, status: 'trial', trial_started_at: '2026-11-29T00:00:00.000Z', trial_ends_at: '2026-12-06T00:00:00.000Z', created_at: '2026-11-29T00:00:00.000Z', shard_key: 'review-shard' });
        await route.fulfill({ status: 201, json: { store: stores.at(-1) } });
        return;
      }
      await route.fulfill({ status: 200, json: { stores } });
    });
    await page.route('**/api/admin/logout', route => route.fulfill({ status: 200, json: { authenticated: false } }));

    const response = await page.goto(previewUrl, { waitUntil: 'networkidle', timeout: 45000 });
    assert.equal(response?.status(), 200, `${viewport.name}: app shell returns HTTP 200`);
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.locator('#authScreen').isVisible(), true, `${viewport.name}: private sign-in is the initial view`);
    await page.locator('#loginSecret').fill('synthetic-review-secret-that-is-never-used');
    await page.locator('#totpCode').fill('123456');
    await page.locator('#loginForm button[type="submit"]').click();
    await page.locator('#appShell:not([hidden])').waitFor();
    await page.locator('#storeRows tr').first().waitFor();

    const layout = await page.evaluate(() => ({
      viewport: innerWidth,
      document: document.documentElement.scrollWidth,
      headingFont: getComputedStyle(document.querySelector('h1')).fontFamily,
      bodyFont: getComputedStyle(document.body).fontFamily,
      kufiArabic: document.fonts.check('600 24px "Reem Kufi"', 'مدار'),
      plexArabic: document.fonts.check('400 14px "IBM Plex Arabic"', 'منصة المتاجر'),
      direction: document.documentElement.dir,
      rowLayout: getComputedStyle(document.querySelector('#storeRows tr')).display,
      showsLatinDigits: !/[٠-٩۰-۹]/u.test(document.body.innerText)
    }));
    assert.ok(layout.document <= layout.viewport, `${viewport.name}: no horizontal overflow (${layout.document}px > ${layout.viewport}px)`);
    assert.ok(layout.kufiArabic && layout.plexArabic, `${viewport.name}: local Arabic fonts load`);
    assert.equal(layout.direction, 'rtl', `${viewport.name}: Arabic interface is RTL`);
    assert.equal(layout.showsLatinDigits, true, `${viewport.name}: no Arabic-Indic digits are rendered`);
    if (viewport.name !== 'desktop') assert.equal(layout.rowLayout, 'grid', `${viewport.name}: store rows become readable cards`);

    if (viewport.name === 'desktop') {
      await page.locator('#addStoreButton').click();
      await page.locator('#storeName').fill('متجر المدار');
      await page.locator('#storeSlug').fill('madar-demo-shop');
      await page.locator('#ownerName').fill('مالك اختباري');
      await page.locator('#ownerContact').fill('synthetic@example.test');
      await page.locator('#createStoreForm button[type="submit"]').click();
      await page.getByText('متجر المدار').waitFor();
      assert.equal(await page.locator('#metricTotal').innerText(), '2', 'store count reflects the API response');
      await page.locator('#languageToggle').click();
      assert.equal(await page.locator('html').getAttribute('dir'), 'ltr', 'English switches to LTR');
      await page.locator('#languageToggle').click();
      assert.equal(await page.locator('html').getAttribute('dir'), 'ltr', 'French remains LTR');
      await page.locator('#languageToggle').click();
      assert.equal(await page.locator('html').getAttribute('dir'), 'rtl', 'Arabic restores RTL');
    }
    const screenshotPath = path.join(screenshotDir, `platform-ui-${viewport.name}.png`);
    await page.screenshot({ path: screenshotPath, fullPage: true });
    screenshots.push(screenshotPath);
    assert.deepEqual(badResponses, [], `${viewport.name}: static resources load successfully`);
    assert.deepEqual(errors, [], `${viewport.name}: no browser errors`);
    await context.close();
  }
  console.log(JSON.stringify({ status: 'passed', previewUrl, api: 'synthetic browser mock only', viewports: ['1440x1000', '390x844', '320x740'], screenshots }, null, 2));
} catch (error) {
  const message = String(error?.message || error).replace(/[\r\n%]/g, ' ');
  console.log(`::error title=Platform UI audit failed::${message}`);
  console.error(error?.stack || error);
  throw error;
} finally {
  await browser.close();
}
