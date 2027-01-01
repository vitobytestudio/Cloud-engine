import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const playwrightRoot = process.env.PW_DIR;
const previewUrl = process.env.PREVIEW_URL;
const screenshotDir = process.env.SCREENSHOT_DIR || process.env.RUNNER_TEMP || process.cwd();
assert.ok(playwrightRoot, 'PW_DIR must point to the temporary Playwright install');
assert.ok(previewUrl, 'PREVIEW_URL must be set to the isolated review deployment');
const { chromium } = await import(pathToFileURL(path.join(playwrightRoot, 'node_modules/playwright/index.mjs')).href);
const launchOptions = { headless: true };
async function waitForPosCatalog(page, checkpoint) {
  try { await page.locator('#posProductGrid .pos-add-product').first().waitFor({ state: 'visible' }); }
  catch (error) { throw new Error(`${checkpoint}: ${error.message}`); }
}
if (process.env.CHROMIUM_EXECUTABLE_PATH) launchOptions.executablePath = process.env.CHROMIUM_EXECUTABLE_PATH;
if (process.env.CHROMIUM_LAUNCH_ARGS) launchOptions.args = JSON.parse(process.env.CHROMIUM_LAUNCH_ARGS);
const browser = await chromium.launch(launchOptions);
const screenshots = [];

try {
  for (const viewport of [{ name: 'desktop', width: 1440, height: 1000 }, { name: 'mobile', width: 390, height: 844 }, { name: 'narrow', width: 320, height: 740 }]) {
    const isPhoneViewport = viewport.width <= 390;
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      reducedMotion: 'reduce',
      timezoneId: 'Asia/Kolkata',
      isMobile: isPhoneViewport,
      hasTouch: isPhoneViewport,
      deviceScaleFactor: isPhoneViewport ? 3 : 1,
    });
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
    let landingDiagnostic = '';
    if (response?.status() !== 200) {
      const responseBody = await response?.text().catch(() => '') || '';
      landingDiagnostic = `; finalUrl=${response?.url()}; contentType=${response?.headers()['content-type'] || 'unknown'}; body=${responseBody.slice(0, 700).replace(/\\s+/gu, ' ')}`;
    }
    assert.equal(response?.status(), 200, `${viewport.name}: public landing page returns HTTP 200${landingDiagnostic}`);
    const headerLogin = page.locator('.header-login');
    assert.equal(await headerLogin.isVisible(), true, `${viewport.name}: merchant sign-in remains visible in the public site header`);
    assert.equal(await headerLogin.getAttribute('href'), '/login', `${viewport.name}: header sign-in opens the dedicated merchant login selector`);
    assert.equal(await headerLogin.innerText(), 'تسجيل الدخول', `${viewport.name}: Arabic header login label is clear`);
    if (viewport.name === 'desktop') {
      const loginPage = await context.newPage();
      await loginPage.goto(new URL(await headerLogin.getAttribute('href'), previewUrl).href, { waitUntil: 'domcontentloaded' });
      assert.equal(await loginPage.locator('#workspaceLoginForm').count(), 1, 'homepage sign-in link reaches the dedicated merchant workspace login form');
      assert.match(await loginPage.locator('h1').innerText(), /تسجيل الدخول/u, 'merchant login route offers the expected Arabic sign-in entry');
      await loginPage.close();
    }
    const existingMerchantPage = await context.newPage();
    const signupResponse = await existingMerchantPage.goto(new URL('/join', previewUrl).href, { waitUntil: 'networkidle' });
    assert.equal(signupResponse?.status(), 200, `${viewport.name}: merchant signup page loads`);
    assert.equal(await existingMerchantPage.locator('#loginLink').getAttribute('href'), '/login', `${viewport.name}: existing merchants are not sent to the public homepage`);
    await existingMerchantPage.locator('#loginLink').click();
    assert.equal(new URL(existingMerchantPage.url()).pathname, '/login', `${viewport.name}: existing merchant link opens the dedicated login selector`);
    await existingMerchantPage.locator('#workspaceSlug').fill('qa-store');
    const workspacePassword = existingMerchantPage.locator('#workspacePassword');
    assert.equal(await workspacePassword.isVisible(), true, `${viewport.name}: workspace login explicitly asks for a password`);
    await existingMerchantPage.locator('#workspaceLoginForm button[type="submit"]').click();
    assert.equal(new URL(existingMerchantPage.url()).pathname, '/login', `${viewport.name}: workspace identifier alone cannot submit login`);
    await existingMerchantPage.route('**/api/merchant/login', async route => {
      const body = route.request().postDataJSON();
      assert.equal(body.slug, 'qa-store');
      assert.equal(body.password, 'AuditPassword123');
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ csrfToken: 'audit-csrf-token' }) });
    });
    await workspacePassword.fill('AuditPassword123');
    await existingMerchantPage.locator('#workspaceLoginForm button[type="submit"]').click();
    await existingMerchantPage.waitForURL(url => url.pathname === '/s/qa-store');
    await existingMerchantPage.locator('#authScreen').waitFor({ state: 'visible' });
    await existingMerchantPage.close();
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
      assert.equal(await headerLogin.innerText(), { en: 'Sign in', fr: 'Se connecter', ar: 'تسجيل الدخول' }[locale], `${viewport.name}: merchant login remains clearly labeled in ${locale}`);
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
    if (process.env.AUDIT_PUBLIC_ONLY === 'true') {
      assert.deepEqual(badResponses, [], `${viewport.name}: public resources load successfully`);
      assert.deepEqual(errors, [], `${viewport.name}: no browser errors`);
      await context.close();
      continue;
    }

    let signedIn = false;
    let sessionUnavailable = false;
    let demoProduct = { product_id: 'demo-product', name: 'Coffee', sku: 'COF-1', unit_code: 'unit', stock_on_hand: 20, retail_price_minor: 10000, wholesale_price_minor: 8000, cost_price_minor: 5000, currency: 'DZD', description: '' };
    const auditProducts = Array.from({ length: 60 }, (_, index) => ({
      product_id: `audit-product-${index + 1}`, name: `ZZ Audit product ${String(index + 1).padStart(3, '0')}`,
      sku: `AUD-${index + 1}`, unit_code: 'unit', stock_on_hand: 4, retail_price_minor: 2500,
      wholesale_price_minor: 2000, cost_price_minor: 1500, currency: 'DZD', description: 'Pagination fixture',
    }));
    let demoSales = [];
    let auditDebts = [];
    let demoRevision = 100;
    let nextInvoiceSequence = 2;
    let offlineCreatedProducts = [];
    let invoiceConflictRemaining = 0;
    const invoiceBatchRequests = [];
    const merchantActionRequests = [];
    const agentDebtRequests = [];
    const passwordChangeRequests = [];
    const demoPurchases = [{ purchase_id: 'audit-purchase-2026', invoice_number: '001/2026', supplier_name: 'QA supplier', status: 'received', occurred_at: '2026-02-01T12:34:56.000Z', total_minor: 5000, currency: 'DZD', items: [{ name: 'Coffee beans', quantity: 3 }] }];
    const demoStore = { slug: 'qa-store', displayName: 'QA Store', status: 'trial', trialEndsAt: new Date(Date.now() + 3 * 86400000).toISOString(), theme: 'green' };
    const merchantPage = await context.newPage();
    await merchantPage.addInitScript(() => {
      window.__auditRecordedAudioDurations = [];
      function testWav(seconds) {
        const sampleRate = 8000;
        const sampleCount = Math.max(800, Math.round(sampleRate * seconds));
        const buffer = new ArrayBuffer(44 + sampleCount);
        const view = new DataView(buffer);
        const write = (offset, value) => [...value].forEach((character, index) => view.setUint8(offset + index, character.charCodeAt(0)));
        write(0, 'RIFF'); view.setUint32(4, 36 + sampleCount, true); write(8, 'WAVE'); write(12, 'fmt ');
        view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
        view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate, true);
        view.setUint16(32, 1, true); view.setUint16(34, 8, true); write(36, 'data'); view.setUint32(40, sampleCount, true);
        for (let index = 0; index < sampleCount; index += 1) view.setUint8(44 + index, 128 + Math.round(36 * Math.sin(2 * Math.PI * 440 * index / sampleRate)));
        return new Uint8Array(buffer);
      }
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } });
      class AuditMediaRecorder {
        static isTypeSupported() { return false; }
        constructor() { this.mimeType = 'audio/wav'; this.state = 'inactive'; }
        start() { this.state = 'recording'; this.startedAt = performance.now(); }
        stop() {
          this.state = 'inactive';
          const elapsedSeconds = (performance.now() - this.startedAt) / 1000;
          const sampleRate = 8000;
          const sampleCount = Math.max(800, Math.round(sampleRate * elapsedSeconds));
          window.__auditRecordedAudioDurations.push(sampleCount / sampleRate);
          const data = new Blob([testWav(elapsedSeconds)], { type: this.mimeType });
          queueMicrotask(() => { this.ondataavailable?.({ data }); this.onstop?.(); });
        }
      }
      window.MediaRecorder = AuditMediaRecorder;
    });
    merchantPage.on('pageerror', error => errors.push(error.message));
    merchantPage.on('console', message => {
      const expectedFailure = message.text().includes('ERR_INTERNET_DISCONNECTED')
        || message.text().includes('status of 409 (Conflict)')
        || (sessionUnavailable && message.text().includes('status of 503 (Service Unavailable)'));
      if (message.type() === 'error' && !expectedFailure) errors.push(message.text());
    });
    merchantPage.on('response', response => {
      const url = new URL(response.url());
      const expectedRevisionConflict = url.pathname === '/api/merchant/invoices/batch' && response.status() === 409;
      const expectedSessionUnavailable = sessionUnavailable && url.pathname === '/api/merchant/session' && response.status() === 503;
      if (url.origin === new URL(previewUrl).origin && response.status() >= 400 && !expectedRevisionConflict && !expectedSessionUnavailable) badResponses.push(`${url.pathname}: ${response.status()}`);
    });
    await merchantPage.route('**/api/merchant/session', route => sessionUnavailable
      ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'unavailable' }) })
      : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(signedIn ? {
        authenticated: true, csrfToken: 'browser-audit-csrf', store: demoStore,
        access: { allowed: true, endsAt: demoStore.trialEndsAt }, aiUsage: { used: 2, limit: 250, remaining: 248, resetsAt: new Date(Date.now() + 3600000).toISOString() },
      } : { authenticated: false }) }));
    await merchantPage.route('**/api/merchant/login', async route => {
      signedIn = true;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ csrfToken: 'browser-audit-csrf' }) });
    });
    await merchantPage.route('**/api/merchant/password', async route => {
      const request = route.request();
      const body = request.postDataJSON();
      assert.equal(request.headers()['x-csrf-token'], 'browser-audit-csrf', `${viewport.name}: password change sends its CSRF token`);
      passwordChangeRequests.push(body);
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ passwordChanged: true, csrfToken: 'rotated-audit-csrf' }) });
    });
    await merchantPage.route('**/api/merchant/overview', route => {
      const products = [demoProduct, ...auditProducts, ...offlineCreatedProducts].filter(product => Number(product.active ?? 1) === 1);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        revision: demoRevision,
        store: demoStore,
        stats: { product_count: 1 + offlineCreatedProducts.filter(product => Number(product.active ?? 1) === 1).length,
          total_stock: demoProduct.stock_on_hand + offlineCreatedProducts.filter(product => Number(product.active ?? 1) === 1).reduce((sum, product) => sum + Number(product.stock_on_hand || 0), 0),
          low_stock_count: 0 },
        summary: { sales_total_minor: demoSales.reduce((sum, sale) => sum + sale.total_minor, 0), purchase_total_minor: demoPurchases.reduce((sum, purchase) => sum + purchase.total_minor, 0), completed_sales: demoSales.filter(sale => sale.status === 'completed').length, today_sales_total_minor: 12500, today_sales_count: 1, today_gross_profit_minor: 7500, today_missing_cost_count: 0 },
        products, sales: demoSales, purchases: demoPurchases,
      }) });
    });
    await merchantPage.route('**/api/merchant/debts', async route => {
      const request = route.request();
      if (request.method() === 'GET') {
        const visibleDebts = auditDebts.filter(debt => !debt.voided);
        const open = visibleDebts.filter(debt => debt.remainingMinor > 0);
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
          debts: visibleDebts,
          summary: { openCount: open.length, overdueCount: 0, outstandingMinor: open.reduce((sum, debt) => sum + debt.remainingMinor, 0) },
        }) });
      }
      assert.equal(request.headers()['x-csrf-token'], 'browser-audit-csrf', `${viewport.name}: debt writes include CSRF protection`);
      const body = request.postDataJSON();
      assert.equal(body.debtorName, 'QA Customer');
      assert.equal(body.amountMinor, 12500, `${viewport.name}: DZD amounts convert to integer centimes`);
      assert.equal(body.dueAt, '2099-12-31');
      auditDebts.push({ debtId: 'audit-debt-00000001', debtorName: body.debtorName, debtorPhone: body.debtorPhone,
        note: body.note, amountMinor: body.amountMinor, paidMinor: 0, remainingMinor: body.amountMinor,
        dueAt: body.dueAt, occurredAt: '2026-11-29T12:00:00.000Z', status: 'open', payments: [] });
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ ok: true, debtId: auditDebts[0].debtId }) });
    });
    await merchantPage.route('**/api/merchant/debts/**', async route => {
      const request = route.request();
      assert.equal(request.method(), 'POST');
      assert.equal(request.headers()['x-csrf-token'], 'browser-audit-csrf', `${viewport.name}: debt writes include CSRF protection`);
      const body = request.postDataJSON();
      const debt = auditDebts.find(item => request.url().includes(item.debtId));
      assert.ok(debt, `${viewport.name}: debt write is scoped to an existing debt`);
      if (request.url().endsWith('/void')) {
        debt.voided = true;
        return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
      }
      assert.ok(body.amountMinor > 0 && body.amountMinor <= debt.remainingMinor);
      debt.paidMinor += body.amountMinor;
      debt.remainingMinor -= body.amountMinor;
      debt.status = debt.remainingMinor === 0 ? 'paid' : 'open';
      debt.payments.unshift({ paymentId: `audit-payment-${debt.payments.length + 1}`, amountMinor: body.amountMinor, receivedAt: new Date().toISOString() });
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
    });
    await merchantPage.route('**/api/merchant/agent', async route => {
      const payload = route.request().postDataJSON();
      assert.match(payload.message, /QA Assistant/u);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        message: 'أقترح تسجيل دين على QA Assistant بقيمة 50 دج؛ راجع التفاصيل ثم أكد.',
        proposedAction: { type: 'record_debt', debtorName: 'QA Assistant', debtorPhone: '', amountMinor: 5000,
          dueAt: '2099-12-31', note: 'Synthetic agent debt only' },
        aiUsage: { used: 3, limit: 250, remaining: 247, resetsAt: new Date(Date.now() + 3600000).toISOString() },
      }) });
    });
    await merchantPage.route('**/api/merchant/invoices/batch', async route => {
      const body = route.request().postDataJSON();
      invoiceBatchRequests.push({ batchId: body.batchId, requestId: body.requestId, baseRevision: body.baseRevision, invoices: body.invoices });
      if (invoiceConflictRemaining > 0) {
        invoiceConflictRemaining -= 1;
        demoRevision += 1;
        await route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'revision_conflict', revision: demoRevision }) });
        return;
      }
      for (const invoice of body.invoices || []) {
        const quantity = (invoice.items || []).reduce((sum, item) => sum + Number(item.quantity || 0), 0);
        const total = (invoice.items || []).reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.unitPriceMinor || 0), 0);
        const isSale = invoice.type === 'sale';
        demoProduct = { ...demoProduct, stock_on_hand: demoProduct.stock_on_hand + (isSale ? -quantity : quantity) };
        const record = { [isSale ? 'sale_id' : 'purchase_id']: invoice.invoiceId,
          invoice_number: `${String(nextInvoiceSequence++).padStart(3, '0')}/2026`, status: isSale ? 'completed' : 'received',
          supplier_name: invoice.supplierName || '', occurred_at: isSale ? '2026-02-01T12:34:56.000Z' : invoice.occurredAt, total_minor: total, currency: 'DZD',
          items: (invoice.items || []).map(item => ({ name: demoProduct.name, quantity: item.quantity })) };
        if (isSale) demoSales = [record, ...demoSales]; else demoPurchases.unshift(record);
      }
      demoRevision += 1;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, revision: demoRevision }) });
    });
    await merchantPage.route('**/api/merchant/analytics**', async route => {
      const range = new URL(route.request().url()).searchParams.get('range') || 'week';
      const parts = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
      const part = key => parts.find(value => value.type === key)?.value || '00';
      const day = `${part('year')}-${part('month')}-${part('day')}`;
      const periodKey = range === 'day' ? `${day} ${part('hour')}` : day;
      const previousDay = new Date(`${day}T12:00:00Z`);
      if (range === 'day') previousDay.setUTCDate(previousDay.getUTCDate() - 1);
      else if (range === 'week') previousDay.setUTCDate(previousDay.getUTCDate() - 7);
      else if (range === 'month') {
        const targetMonth = previousDay.getUTCMonth() - 1;
        const lastDay = new Date(Date.UTC(previousDay.getUTCFullYear(), targetMonth + 1, 0)).getUTCDate();
        previousDay.setUTCDate(1); previousDay.setUTCMonth(targetMonth); previousDay.setUTCDate(Math.min(Number(part('day')), lastDay));
      } else {
        const targetYear = previousDay.getUTCFullYear() - 1, dayOfMonth = previousDay.getUTCDate();
        const month = previousDay.getUTCMonth();
        const lastDay = new Date(Date.UTC(targetYear, month + 1, 0)).getUTCDate();
        previousDay.setUTCDate(1); previousDay.setUTCFullYear(targetYear); previousDay.setUTCDate(Math.min(dayOfMonth, lastDay));
      }
      const previousPeriodKey = range === 'day' ? `${previousDay.toISOString().slice(0, 10)} ${part('hour')}` : previousDay.toISOString().slice(0, 10);
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ range,
        points: [{ period_key: previousPeriodKey, total_minor: 90000, sales_count: 1 }, { period_key: periodKey, total_minor: 125000, sales_count: 2 }],
      }) });
    });
    await merchantPage.route('**/api/merchant/agent/action', async route => {
      const payload = route.request().postDataJSON();
      const action = payload.action;
      if (action.type === 'record_debt') {
        assert.equal(route.request().headers()['x-csrf-token'], 'browser-audit-csrf', `${viewport.name}: confirming an agent debt includes CSRF protection`);
        assert.equal(action.debtorName, 'QA Assistant');
        assert.equal(action.amountMinor, 5000, `${viewport.name}: the merchant confirms the DZD amount in integer centimes`);
        assert.equal(action.dueAt, '2099-12-31');
        assert.match(action.requestId, /^[A-Za-z0-9_-]{16,128}$/u, `${viewport.name}: the confirmed debt has a stable idempotency key`);
        agentDebtRequests.push(action);
        auditDebts.unshift({ debtId: 'audit-agent-debt-00000001', debtorName: action.debtorName, debtorPhone: action.debtorPhone,
          note: action.note, amountMinor: action.amountMinor, paidMinor: 0, remainingMinor: action.amountMinor,
          dueAt: action.dueAt, occurredAt: new Date().toISOString(), status: 'open', payments: [] });
        return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({
          ok: true, action: 'debt.created', debtId: 'audit-agent-debt-00000001', idempotent: false,
        }) });
      }
      merchantActionRequests.push({ actionId: payload.actionId, baseRevision: payload.baseRevision, type: action.type });
      let status = 200;
      const result = { ok: true, revision: ++demoRevision };
      const created = offlineCreatedProducts.find(product => product.product_id === action.productId);
      if (action.type === 'create_product') {
        status = 201;
        offlineCreatedProducts.push({ product_id: action.productId, name: action.name, sku: action.sku || null,
          description: action.description || '', unit_code: action.unitCode || 'unit', currency: 'DZD', active: 1,
          stock_on_hand: Number(action.stock || 0), retail_price_minor: Number(action.retailPriceMinor || 0),
          wholesale_price_minor: action.wholesalePriceMinor ?? null, cost_price_minor: action.costPriceMinor ?? null });
        result.productId = action.productId;
      } else if (action.type === 'update_product' && created) {
        if (action.name !== undefined) created.name = action.name;
        if (action.sku !== undefined) created.sku = action.sku || null;
        if (action.description !== undefined) created.description = action.description;
        if (action.unitCode !== undefined) created.unit_code = action.unitCode;
        if (action.retailPriceMinor !== undefined) created.retail_price_minor = action.retailPriceMinor;
        if (action.wholesalePriceMinor !== undefined) created.wholesale_price_minor = action.wholesalePriceMinor;
        if (action.costPriceMinor !== undefined) created.cost_price_minor = action.costPriceMinor;
        result.productId = action.productId;
      } else if (action.type === 'adjust_stock' && created) {
        created.stock_on_hand += Number(action.delta || 0);
        result.productId = action.productId;
      } else if (action.type === 'archive_product' && created) {
        created.active = 0;
        result.productId = action.productId;
      } else if (action.type === 'void_sale') {
        assert.equal(route.request().headers()['x-csrf-token'], 'browser-audit-csrf', `${viewport.name}: cloud cancellation includes CSRF protection`);
        assert.match(payload.actionId || '', /^[A-Za-z0-9_-]{16,128}$/u, `${viewport.name}: cloud cancellation sends an idempotency key`);
        assert.ok(Number.isSafeInteger(payload.baseRevision), `${viewport.name}: cloud cancellation includes the current workspace revision`);
        const sale = demoSales.find(record => record.sale_id === action.recordId);
        assert.ok(sale && sale.status === 'completed', `${viewport.name}: cloud cancellation targets an existing completed sale`);
        sale.status = 'voided';
        demoProduct = { ...demoProduct, stock_on_hand: demoProduct.stock_on_hand + sale.items.reduce((sum, item) => sum + Number(item.quantity || 0), 0) };
        result.action = 'sale.voided'; result.recordId = action.recordId;
      } else if (action.type === 'record_sale' || action.type === 'record_purchase') {
        const isSale = action.type === 'record_sale';
        const quantity = action.items.reduce((sum, item) => sum + item.quantity, 0);
        demoProduct = { ...demoProduct, stock_on_hand: demoProduct.stock_on_hand + (isSale ? -quantity : quantity) };
        const total = action.items.reduce((sum, item) => sum + item.quantity * item.unitPriceMinor, 0);
        const record = { [isSale ? 'sale_id' : 'purchase_id']: 'audit-sale-2026', status: isSale ? 'completed' : 'received',
          occurred_at: action.occurredAt, total_minor: total, currency: 'DZD',
          items: action.items.map(item => ({ name: demoProduct.name, quantity: item.quantity })) };
        if (isSale) demoSales = [record, ...demoSales]; else demoPurchases.unshift({ ...record, supplier_name: action.supplierName });
        result.recordId = 'audit-sale-2026';
      }
      await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(result) });
    });
    const merchantResponse = await merchantPage.goto(new URL('/s/qa-store', previewUrl).href, { waitUntil: 'networkidle', timeout: 45000 });
    let merchantRouteDiagnostic = '';
    if (merchantResponse?.status() !== 200) {
      const responseBody = await merchantResponse?.text().catch(() => '') || '';
      merchantRouteDiagnostic = `; finalUrl=${merchantResponse?.url()}; contentType=${merchantResponse?.headers()['content-type'] || 'unknown'}; body=${responseBody.slice(0, 500).replace(/\\s+/gu, ' ')}`;
    }
    assert.equal(merchantResponse?.status(), 200, `${viewport.name}: private merchant workspace route loads${merchantRouteDiagnostic}`);
    await merchantPage.locator('#authScreen').waitFor({ state: 'visible' });
    await merchantPage.locator('#authLanguage').selectOption('fr');
    await merchantPage.getByRole('heading', { name: 'Ravi de vous revoir' }).waitFor();
    assert.equal(await merchantPage.locator('html').getAttribute('dir'), 'ltr', `${viewport.name}: French dashboard uses LTR layout`);
    assert.equal(await merchantPage.locator('#authLanguage').inputValue(), 'fr', `${viewport.name}: French choice is selected`);
    const frenchTypography = await merchantPage.evaluate(() => ({
      bodyFont: getComputedStyle(document.body).fontFamily,
      headingFont: getComputedStyle(document.querySelector('#authScreen h1')).fontFamily,
      numberingSystem: new Intl.NumberFormat(window.MerchantI18n.tag()).resolvedOptions().numberingSystem,
    }));
    assert.match(frenchTypography.bodyFont, /IBMPlexLatin/, `${viewport.name}: French interface uses the local Latin UI font`);
    assert.match(frenchTypography.headingFont, /IBMPlexLatin/, `${viewport.name}: French headings use the local Latin UI font`);
    assert.equal(frenchTypography.numberingSystem, 'latn', `${viewport.name}: French figures use consistent Latin digits`);
    await merchantPage.locator('#authLanguage').selectOption('en');
    await merchantPage.getByRole('heading', { name: 'Welcome back' }).waitFor();
    assert.equal(await merchantPage.locator('html').getAttribute('lang'), 'en', `${viewport.name}: English dashboard is active`);
    await merchantPage.locator('#merchantPassword').fill('AuditPassword123');
    await merchantPage.locator('#merchantLoginForm button[type="submit"]').click();
    const legacyOfflineSetupButton = merchantPage.locator('#offlineSetupButton');
    if (await legacyOfflineSetupButton.count() && await legacyOfflineSetupButton.isVisible()) await legacyOfflineSetupButton.click();
    const legacyPinDialog = merchantPage.locator('#offlinePinDialog');
    if (await legacyPinDialog.count() && await legacyPinDialog.isVisible()) {
      await merchantPage.locator('#offlinePinCreate').fill('12345678');
      await merchantPage.locator('#offlinePinConfirm').fill('12345678');
      await merchantPage.locator('#offlinePinForm button[type="submit"]').click();
      await legacyPinDialog.waitFor({ state: 'hidden' });
    }
    await merchantPage.locator('#overviewView').waitFor({ state: 'visible' });
    if (viewport.width <= 700) {
      await merchantPage.locator('#menuButton').click();
      await merchantPage.locator('#merchantSidebar.open').waitFor({ state: 'visible' });
    }
    await merchantPage.locator('.nav-item[data-view="debts"]').click();
    await merchantPage.locator('#debtsView').waitFor({ state: 'visible' });
    await merchantPage.locator('#debtsEmpty').waitFor({ state: 'visible' });
    await merchantPage.locator('#debtCreateForm [name="debtorName"]').fill('QA Customer');
    await merchantPage.locator('#debtCreateForm [name="debtorPhone"]').fill('+213 550 111 222');
    await merchantPage.locator('#debtCreateForm [name="amountDzd"]').fill('125');
    await merchantPage.locator('#debtCreateForm [name="dueAt"]').fill('2099-12-31');
    await merchantPage.locator('#debtCreateForm [name="note"]').fill('Synthetic follow-up only');
    await merchantPage.locator('#debtCreateForm button[type="submit"]').click();
    await merchantPage.locator('#debtsRows tr').waitFor({ state: 'attached' });
    await merchantPage.waitForFunction(() => document.querySelector('#debtsOpenCount')?.textContent.trim() === '1');
    assert.equal(auditDebts.length, 1, `${viewport.name}: a customer debt is stored once`);
    assert.equal(await merchantPage.locator('#debtsView').evaluate(view => view.scrollWidth <= innerWidth), true,
      `${viewport.name}: the debt view fits without page-width overflow`);
    await merchantPage.locator('#debtsView .debt-payment-button:visible').first().click();
    await merchantPage.locator('#debtPaymentDialog[open]').waitFor();
    await merchantPage.locator('#debtPaymentForm [name="amountDzd"]').fill('25');
    await merchantPage.locator('#debtPaymentForm button[type="submit"]').click();
    await merchantPage.locator('#debtPaymentDialog[open]').waitFor({ state: 'hidden' });
    await merchantPage.waitForFunction(() => document.querySelector('#debtsOutstanding')?.textContent.includes('100'));
    assert.equal(auditDebts[0].paidMinor, 2500, `${viewport.name}: partial payment reduces the outstanding balance`);
    await merchantPage.locator('#debtsView .debt-payment-button:visible').first().click();
    await merchantPage.locator('#debtPaymentDialog[open]').waitFor();
    await merchantPage.locator('#debtPaymentForm [name="amountDzd"]').fill('100');
    await merchantPage.locator('#debtPaymentForm button[type="submit"]').click();
    await merchantPage.locator('#debtPaymentDialog[open]').waitFor({ state: 'hidden' });
    await merchantPage.waitForFunction(() => document.querySelector('#debtsOpenCount')?.textContent.trim() === '0');
    assert.equal(auditDebts[0].remainingMinor, 0, `${viewport.name}: final payment settles the debt`);
    assert.equal(auditDebts[0].payments.length, 2, `${viewport.name}: both partial payments remain in the history`);
    assert.equal(await merchantPage.locator('#debtsView .debt-payment-button').count(), 0,
      `${viewport.name}: fully settled debts no longer offer payment collection`);
    const visibleDebtDeleteButton = merchantPage.locator(viewport.width <= 640
      ? '#debtsMobileList .debt-delete-button'
      : '#debtsRows .debt-delete-button');
    await visibleDebtDeleteButton.waitFor({ state: 'visible' });
    await merchantPage.evaluate(() => { window.__debtDeleteConfirm = ''; window.confirm = message => { window.__debtDeleteConfirm = message; return false; }; });
    await visibleDebtDeleteButton.first().click();
    assert.equal(auditDebts[0].voided, undefined, `${viewport.name}: cancelling the delete prompt keeps the debt active`);
    const debtDeletePrompt = await merchantPage.evaluate(() => window.__debtDeleteConfirm);
    assert.match(debtDeletePrompt, /QA Customer/u,
      `${viewport.name}: the delete prompt identifies which debt is being removed`);
    assert.match(debtDeletePrompt, /payment history.*retained/u,
      `${viewport.name}: the delete prompt warns that the financial and payment audit trail is preserved`);
    await merchantPage.evaluate(() => { window.confirm = () => true; });
    await visibleDebtDeleteButton.first().click();
    await merchantPage.locator('#debtsRows tr').waitFor({ state: 'detached' });
    await merchantPage.locator('#debtsEmpty').waitFor({ state: 'visible' });
    assert.equal(auditDebts[0].voided, true, `${viewport.name}: confirmed delete hides the debt while keeping its audit record`);
    assert.equal(auditDebts[0].payments.length, 2, `${viewport.name}: deleting a debt preserves its payment history`);
    if (viewport.width <= 700) {
      await merchantPage.locator('#menuButton').click();
      await merchantPage.locator('#merchantSidebar.open').waitFor({ state: 'visible' });
    }
    await merchantPage.locator('.nav-item[data-view="overview"]').click();
    const samePasswordOfflineAuth = await merchantPage.locator('#offlinePassword').count() > 0;
    if (samePasswordOfflineAuth) {
      assert.equal(await merchantPage.locator('#offlineSetupBanner').count(), 0, `${viewport.name}: no separate local PIN setup is required`);
      await merchantPage.locator('#productList').getByText('Coffee', { exact: true }).waitFor({ state: 'visible' });
      if (viewport.width <= 390) {
        const recentProductLayout = await merchantPage.locator('#productList .product-row').first().evaluate(row => {
          const stock = row.querySelector('.stock-pill').getBoundingClientRect();
          const price = row.querySelector('.product-price').getBoundingClientRect();
          return { rowWidth: row.clientWidth, scrollWidth: row.scrollWidth, stockRight: stock.right, priceLeft: price.left, priceRight: price.right, rowRight: row.getBoundingClientRect().right };
        });
        assert.ok(recentProductLayout.scrollWidth <= recentProductLayout.rowWidth + 1, `${viewport.name}: recent inventory row does not horizontally overflow`);
        assert.ok(recentProductLayout.stockRight <= recentProductLayout.priceLeft + 1, `${viewport.name}: stock quantity and sale price are visually separated`);
        assert.ok(recentProductLayout.priceRight <= recentProductLayout.rowRight + 1, `${viewport.name}: sale price stays inside the recent-products card`);
      }
      await merchantPage.waitForFunction(() => document.querySelector('#merchantPassword')?.value === '');
      const savedOfflineAuth = await merchantPage.evaluate(async () => {
        const db = await new Promise((resolve, reject) => {
          const request = indexedDB.open('sayyer-merchant-invoice-outbox-v1', 1);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        const record = await new Promise((resolve, reject) => {
          const request = db.transaction('stores', 'readonly').objectStore('stores').get('qa-store');
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        db.close();
        return record?.offlineAuth || null;
      });
      assert.ok(savedOfflineAuth?.salt && savedOfflineAuth.scheme === 'pbkdf2-aes-gcm-v1', `${viewport.name}: PBKDF2/AES-GCM key metadata is saved in IndexedDB (${JSON.stringify({ hasSalt: Boolean(savedOfflineAuth?.salt), hasVerifier: Boolean(savedOfflineAuth?.verifier), scheme: savedOfflineAuth?.scheme || null })})`);
      assert.equal(savedOfflineAuth.verifier, undefined, `${viewport.name}: no standalone password verifier is stored`);
      assert.equal(JSON.stringify(savedOfflineAuth).includes('AuditPassword123'), false, `${viewport.name}: raw account password is never stored`);
      const storageProtection = await merchantPage.evaluate(async () => {
        const db = await new Promise((resolve, reject) => {
          const request = indexedDB.open('sayyer-merchant-invoice-outbox-v1', 1);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        const record = await new Promise((resolve, reject) => {
          const request = db.transaction('stores', 'readonly').objectStore('stores').get('qa-store');
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        db.close();
        const serialized = JSON.stringify(record);
        let decryptedPayload = null; let wrongPasswordRejected = false; let tamperRejected = false;
        if (record?.offlineAuth?.salt && record?.encryptedPayload?.ciphertext) {
          const salt = Uint8Array.from(atob(record.offlineAuth.salt), character => character.charCodeAt(0));
          const deriveKey = async password => {
            const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
            return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, material,
              { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
          };
          const aad = new TextEncoder().encode('sayyer-merchant-outbox-v1:qa-store:1');
          const iv = Uint8Array.from(atob(record.encryptedPayload.iv), character => character.charCodeAt(0));
          const ciphertext = Uint8Array.from(atob(record.encryptedPayload.ciphertext), character => character.charCodeAt(0));
          const decrypt = (key, bytes) => crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, bytes);
          const rightKey = await deriveKey('AuditPassword123');
          decryptedPayload = JSON.parse(new TextDecoder().decode(await decrypt(rightKey, ciphertext)));
          try { await decrypt(await deriveKey('WrongPassword123'), ciphertext); } catch { wrongPasswordRejected = true; }
          const tampered = ciphertext.slice(); tampered[tampered.length - 1] ^= 1;
          try { await decrypt(rightKey, tampered); } catch { tamperRejected = true; }
        }
        return { encrypted: record?.encryptedPayload?.version === 1 && Boolean(record.encryptedPayload.iv && record.encryptedPayload.ciphertext),
          plaintextVisible: serialized.includes('Coffee') || ['cachedWorkspace', 'cachedProducts', 'cachedProductStats', 'invoices', 'pendingActions', 'activeBatch'].some(key => Object.hasOwn(record || {}, key)),
          rawFields: Object.keys(record || {}),
          decryptedPayload, wrongPasswordRejected, tamperRejected };
      });
      assert.equal(storageProtection.encrypted, true, `${viewport.name}: merchant data is stored in an authenticated encrypted envelope`);
      assert.equal(storageProtection.plaintextVisible, false, `${viewport.name}: workspace/product data is not readable from raw IndexedDB`);
      assert.equal(storageProtection.decryptedPayload.cachedWorkspace.store.slug, 'qa-store', `${viewport.name}: correct account password decrypts the merchant workspace`);
      assert.equal(storageProtection.wrongPasswordRejected, true, `${viewport.name}: wrong derived key cannot decrypt cached workspace`);
      assert.equal(storageProtection.tamperRejected, true, `${viewport.name}: AES-GCM rejects modified stored ciphertext`);
    }
    await merchantPage.locator('#overviewView').waitFor({ state: 'visible' });
    assert.equal(await merchantPage.locator('#crumbView').innerText(), 'Overview', `${viewport.name}: dashboard labels render in English after sign-in`);
    assert.equal(await merchantPage.locator('html').getAttribute('data-theme'), 'orange', `${viewport.name}: a legacy green preference cannot override the orange dashboard identity`);
    const sidebarBackground = await merchantPage.locator('.merchant-sidebar').evaluate(node => getComputedStyle(node).backgroundColor);
    assert.ok(['rgb(17, 17, 17)', 'rgb(23, 23, 23)'].includes(sidebarBackground), `${viewport.name}: merchant navigation uses a black surface rather than a green one`);
    if (viewport.width <= 700) await merchantPage.locator('#menuButton').click();
    await merchantPage.locator('#merchantSettingsButton').click();
    await merchantPage.locator('#settingsCurrentPassword').waitFor({ state: 'visible' });
    assert.equal(passwordChangeRequests.length, 0, `${viewport.name}: opening account settings never submits a password`);
    await merchantPage.locator('#settingsCurrentPassword').fill('AuditPassword123');
    await merchantPage.locator('#settingsNewPassword').fill('AuditNewPassword456');
    await merchantPage.locator('#settingsConfirmPassword').fill('AuditNewPassword456');
    await merchantPage.locator('#settingsPasswordSubmit').click();
    await merchantPage.locator('#settingsPasswordStatus:not([hidden])').waitFor();
    assert.deepEqual(passwordChangeRequests, [{ currentPassword: 'AuditPassword123', newPassword: 'AuditNewPassword456' }], `${viewport.name}: password is sent only from account settings after explicit submission`);
    assert.equal(await merchantPage.locator('#settingsCurrentPassword').inputValue(), '', `${viewport.name}: current password is cleared after success`);
    assert.equal(await merchantPage.locator('#settingsNewPassword').inputValue(), '', `${viewport.name}: new password is cleared after success`);
    const rotatedLocalKey = await merchantPage.evaluate(async () => {
      const db = await new Promise((resolve, reject) => { const request = indexedDB.open('sayyer-merchant-invoice-outbox-v1', 1); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      const record = await new Promise((resolve, reject) => { const request = db.transaction('stores', 'readonly').objectStore('stores').get('qa-store'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      db.close();
      const salt = Uint8Array.from(atob(record.offlineAuth.salt), character => character.charCodeAt(0));
      const keyFor = async password => {
        const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
        return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, material, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
      };
      const decrypts = async password => {
        try {
          const aad = new TextEncoder().encode('sayyer-merchant-outbox-v1:qa-store:1');
          await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Uint8Array.from(atob(record.encryptedPayload.iv), character => character.charCodeAt(0)), additionalData: aad },
            await keyFor(password), Uint8Array.from(atob(record.encryptedPayload.ciphertext), character => character.charCodeAt(0)));
          return true;
        } catch { return false; }
      };
      return { scheme: record.offlineAuth.scheme, newPasswordWorks: await decrypts('AuditNewPassword456'), oldPasswordWorks: await decrypts('AuditPassword123') };
    });
    assert.equal(rotatedLocalKey.scheme, 'pbkdf2-aes-gcm-v1', `${viewport.name}: password rotation keeps the encrypted-record scheme`);
    assert.equal(rotatedLocalKey.newPasswordWorks, true, `${viewport.name}: changed account password decrypts the re-encrypted outbox`);
    assert.equal(rotatedLocalKey.oldPasswordWorks, false, `${viewport.name}: previous password cannot decrypt after successful rotation`);
    await merchantPage.locator('#dialogClose').click();
    await merchantPage.reload({ waitUntil: 'networkidle' });
    await merchantPage.locator('#merchantApp').waitFor({ state: 'visible' });
    assert.equal(await merchantPage.locator('#offlineUnlockForm').isVisible(), false, `${viewport.name}: a valid cloud session does not require a second password entry after reload`);
    assert.equal(await merchantPage.locator('#offlineSessionBanner').isVisible(), false, `${viewport.name}: reload resumes the authenticated cloud workspace, not offline mode`);
    const retainedEncryptedOutbox = await merchantPage.evaluate(async () => {
      const db = await new Promise((resolve, reject) => { const request = indexedDB.open('sayyer-merchant-invoice-outbox-v1', 1); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      const record = await new Promise((resolve, reject) => { const request = db.transaction('stores', 'readonly').objectStore('stores').get('qa-store'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      db.close();
      return Boolean(record?.encryptedPayload && record?.offlineAuth?.salt);
    });
    assert.equal(retainedEncryptedOutbox, true, `${viewport.name}: locked local encrypted data remains intact after cloud session restoration`);
    await merchantPage.locator('#localDataUnlockButton').waitFor({ state: 'visible' });
    await merchantPage.evaluate(() => document.querySelector('.nav-item[data-view="sale"]').click());
    await waitForPosCatalog(merchantPage, 'cloud sale after session restoration');
    await merchantPage.locator('#posProductGrid .pos-add-product').first().click();
    await merchantPage.locator('#posCompleteSale').click();
    await merchantPage.locator('#productForm button[type="submit"]').click();
    await merchantPage.locator('#posReceiptSaved').waitFor({ state: 'visible' });
    assert.equal(await merchantPage.locator('#posReceiptState').innerText(), 'Synced successfully', `${viewport.name}: an authenticated cloud session records sales directly even while local encryption is locked`);
    assert.equal(await merchantPage.locator('#posReceiptId').innerText(), '002/2026', `${viewport.name}: locked local storage does not force an offline-only receipt`);
    assert.equal(invoiceBatchRequests.length, 1, `${viewport.name}: the sale uses the cloud invoice endpoint without touching the encrypted local outbox`);
    assert.equal(demoSales.length, 1, `${viewport.name}: direct cloud sale is authoritative immediately`);
    assert.equal(await merchantPage.locator('#offlineSessionBanner').isVisible(), false, `${viewport.name}: making a cloud sale does not switch the session into local mode`);
    assert.equal(await merchantPage.locator('#offlineUnlockForm').isVisible(), false, `${viewport.name}: cloud sale never prompts for the local password`);
    await merchantPage.evaluate(() => document.querySelector('.nav-item[data-view="history"]').click());
    const lockedDataSaleRow = merchantPage.locator('#salesRows tr').filter({ hasText: '002/2026' }).first();
    await lockedDataSaleRow.waitFor({ state: 'visible' });
    await lockedDataSaleRow.locator('button.row-action').click();
    await merchantPage.locator('#productDialog').waitFor({ state: 'visible' });
    await merchantPage.locator('#productForm button[type="submit"]').click();
    await merchantPage.locator('#productDialog').waitFor({ state: 'hidden' });
    assert.equal(merchantActionRequests.filter(request => request.type === 'void_sale').length, 1, `${viewport.name}: cloud void endpoint is called despite locked local encryption`);
    assert.match(merchantActionRequests.find(request => request.type === 'void_sale')?.actionId || '', /^[A-Za-z0-9_-]{16,128}$/u, `${viewport.name}: cloud void uses a stable idempotency key`);
    assert.equal(merchantActionRequests.find(request => request.type === 'void_sale')?.baseRevision, 101, `${viewport.name}: cloud void is fenced by the current workspace revision`);
    const voidedHistoryText = await merchantPage.locator('#salesRows tr').filter({ hasText: '002/2026' }).innerText();
    assert.match(voidedHistoryText, /ملغاة/u, `${viewport.name}: the confirmed cloud cancellation appears as voided in history; row=${JSON.stringify(voidedHistoryText)}`);
    assert.equal(invoiceBatchRequests.length, 1, `${viewport.name}: cancelling the sale does not add a local or invoice-batch write`);
    assert.equal(await merchantPage.locator('#offlineSessionBanner').isVisible(), false, `${viewport.name}: cancelling a cloud invoice does not enter local mode`);
    demoSales = []; demoRevision = 100;
    demoProduct = { ...demoProduct, stock_on_hand: 20 };
    await merchantPage.evaluate(async () => {
      await loadOverview();
      document.querySelector('.nav-item[data-view="overview"]').click();
    });
    await merchantPage.locator('#newProductButton').waitFor({ state: 'visible' });
    await merchantPage.locator('#localDataUnlockButton').waitFor({ state: 'visible' });
    await merchantPage.locator('#localDataUnlockButton').click();
    await merchantPage.locator('#offlineUnlockForm').waitFor({ state: 'visible' });
    await merchantPage.locator('#localUnlockCancelButton').click();
    await merchantPage.locator('#merchantApp').waitFor({ state: 'visible' });
    assert.equal(await merchantPage.locator('#offlineSessionBanner').isVisible(), false, `${viewport.name}: canceling optional local-data unlock keeps the cloud session active`);
    await merchantPage.locator('#localDataUnlockButton').click();
    await merchantPage.locator('#offlinePassword').fill('AuditNewPassword456');
    await merchantPage.locator('#offlineUnlockForm button[type="submit"]').click();
    await merchantPage.locator('#merchantApp').waitFor({ state: 'visible' });
    assert.equal(await merchantPage.locator('#offlineSessionBanner').isVisible(), false, `${viewport.name}: unlocking local data rejoins the online session without entering offline mode`);
    if (viewport.name === 'desktop') {
      const secondStoreSlug = 'qa-second-store';
      const secondPassword = 'SecondAuditPassword789';
      const secondPage = await context.newPage();
      let secondSignedIn = false;
      const secondStore = { slug: secondStoreSlug, displayName: 'Second QA Store', status: 'trial', trialEndsAt: new Date(Date.now() + 3 * 86400000).toISOString(), theme: 'orange' };
      await secondPage.route('**/api/merchant/session', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(secondSignedIn
        ? { authenticated: true, csrfToken: 'second-audit-csrf', store: secondStore, access: { allowed: true, endsAt: secondStore.trialEndsAt }, aiUsage: { used: 0, limit: 250, remaining: 250 } }
        : { authenticated: false }) }));
      await secondPage.route('**/api/merchant/login', async route => {
        const body = route.request().postDataJSON();
        assert.equal(body.slug, secondStoreSlug, 'second account login uses its own workspace identifier');
        assert.equal(body.password, secondPassword, 'second account login sends only its own password');
        secondSignedIn = true;
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ csrfToken: 'second-audit-csrf' }) });
      });
      await secondPage.route('**/api/merchant/overview', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        revision: 1, store: secondStore, stats: { product_count: 1, total_stock: 2, low_stock_count: 0 }, summary: {},
        products: [{ product_id: 'second-only-product', name: 'Second account item', sku: 'SECOND-1', unit_code: 'unit', stock_on_hand: 2, retail_price_minor: 3000, currency: 'DZD' }], sales: [], purchases: [],
      }) }));
      await secondPage.route('**/api/merchant/analytics**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ range: 'week', points: [] }) }));
      await secondPage.goto(new URL(`/s/${secondStoreSlug}`, previewUrl).href, { waitUntil: 'networkidle' });
      await secondPage.locator('#merchantPassword').fill(secondPassword);
      await secondPage.locator('#merchantLoginForm button[type="submit"]').click();
      await secondPage.locator('#merchantApp').waitFor({ state: 'visible' });
      await secondPage.locator('#productList').getByText('Second account item', { exact: true }).waitFor({ state: 'visible' });
      await secondPage.waitForFunction(slug => new Promise(resolve => {
        const request = indexedDB.open('sayyer-merchant-invoice-outbox-v1', 1);
        request.onsuccess = () => { const db = request.result; const get = db.transaction('stores', 'readonly').objectStore('stores').get(slug); get.onsuccess = () => { db.close(); resolve(Boolean(get.result?.encryptedPayload?.ciphertext)); }; get.onerror = () => { db.close(); resolve(false); }; };
        request.onerror = () => resolve(false);
      }), secondStoreSlug);
      const multiUserIsolation = await secondPage.evaluate(async ({ firstSlug, secondSlug, firstPassword, secondPassword }) => {
        const db = await new Promise((resolve, reject) => { const request = indexedDB.open('sayyer-merchant-invoice-outbox-v1', 1); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
        const read = slug => new Promise((resolve, reject) => { const request = db.transaction('stores', 'readonly').objectStore('stores').get(slug); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
        const records = { first: await read(firstSlug), second: await read(secondSlug) };
        db.close();
        const decryptStore = async (record, password) => {
          try {
            const salt = Uint8Array.from(atob(record.offlineAuth.salt), value => value.charCodeAt(0));
            const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
            const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, material, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
            const aad = new TextEncoder().encode(`sayyer-merchant-outbox-v1:${record.storeSlug}:1`);
            const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Uint8Array.from(atob(record.encryptedPayload.iv), value => value.charCodeAt(0)), additionalData: aad }, key,
              Uint8Array.from(atob(record.encryptedPayload.ciphertext), value => value.charCodeAt(0)));
            return JSON.parse(new TextDecoder().decode(plaintext)).cachedWorkspace?.store?.slug || null;
          } catch { return null; }
        };
        return {
          recordSlugs: [records.first?.storeSlug || null, records.second?.storeSlug || null],
          authSlugs: [records.first?.offlineAuth?.storeSlug || null, records.second?.offlineAuth?.storeSlug || null],
          firstByFirstPassword: await decryptStore(records.first, firstPassword),
          firstBySecondPassword: await decryptStore(records.first, secondPassword),
          secondByFirstPassword: await decryptStore(records.second, firstPassword),
          secondBySecondPassword: await decryptStore(records.second, secondPassword),
        };
      }, { firstSlug: 'qa-store', secondSlug: secondStoreSlug, firstPassword: 'AuditNewPassword456', secondPassword });
      assert.deepEqual(multiUserIsolation.recordSlugs, ['qa-store', secondStoreSlug], `${viewport.name}: two users retain separate IndexedDB records in one browser profile`);
      assert.deepEqual(multiUserIsolation.authSlugs, ['qa-store', secondStoreSlug], `${viewport.name}: each offline authorization is bound to its matching workspace`);
      assert.equal(multiUserIsolation.firstByFirstPassword, 'qa-store', `${viewport.name}: first user's password decrypts only the first user's cached data`);
      assert.equal(multiUserIsolation.firstBySecondPassword, null, `${viewport.name}: second user's password cannot decrypt the first user's cache`);
      assert.equal(multiUserIsolation.secondByFirstPassword, null, `${viewport.name}: first user's password cannot decrypt the second user's cache`);
      assert.equal(multiUserIsolation.secondBySecondPassword, secondStoreSlug, `${viewport.name}: second user's password decrypts only the second user's cached data`);
      await secondPage.close();
    }
    const agentCardLayout = await merchantPage.evaluate(() => {
      const card = document.querySelector('.agent-teaser');
      const action = card.querySelector('.primary-button');
      const cardStyle = getComputedStyle(card);
      const actionStyle = getComputedStyle(action);
      return {
        cardColor: cardStyle.color,
        cardBackground: cardStyle.backgroundImage,
        actionBackground: actionStyle.backgroundColor,
        actionColor: actionStyle.color,
        cardWidth: card.getBoundingClientRect().width,
        actionWidth: action.getBoundingClientRect().width,
        actionMinHeight: action.getBoundingClientRect().height,
      };
    });
    assert.equal(agentCardLayout.cardColor, 'rgb(255, 255, 255)', `${viewport.name}: assistant card copy stays white against its dark brand surface`);
    assert.notEqual(agentCardLayout.cardBackground, 'none', `${viewport.name}: assistant card carries the subtle dark gradient treatment`);
    assert.equal(agentCardLayout.actionBackground, 'rgb(255, 104, 29)', `${viewport.name}: assistant call-to-action uses the Sayyer orange`);
    assert.ok(agentCardLayout.actionWidth >= agentCardLayout.cardWidth - 48, `${viewport.name}: assistant call-to-action fills the card content width`);
    assert.ok(agentCardLayout.actionMinHeight >= 44, `${viewport.name}: assistant call-to-action remains comfortably tappable`);
    assert.match(await merchantPage.locator('#metricTodaySales').innerText(), /DZD|دج/iu, `${viewport.name}: overview leads with today’s recorded sales`);
    assert.match(await merchantPage.locator('#metricTodayCount').innerText(), /1/u, `${viewport.name}: overview shows completed sales count for today`);
    assert.match(await merchantPage.locator('#metricTodayProfit').innerText(), /DZD|دج/iu, `${viewport.name}: overview labels gross profit separately from sales`);
    assert.match(await merchantPage.locator('#analyticsRevenue').innerText(), /DZD|دج/iu, `${viewport.name}: analytics displays the all-time completed sales total`);
    assert.match(await merchantPage.locator('#analyticsAverage').innerText(), /DZD|دج/iu, `${viewport.name}: analytics displays an average sale even when there are no sales`);
    assert.equal(await merchantPage.locator('#metricLowStock').innerText(), '0', `${viewport.name}: overview highlights the low-stock alert count`);
    const overviewScreenshot = path.join(screenshotDir, `sayyer-merchant-overview-${viewport.name}.png`);
    await merchantPage.screenshot({ path: overviewScreenshot, fullPage: true });
    screenshots.push(overviewScreenshot);
    const typography = await merchantPage.evaluate(() => ({
      bodyFont: getComputedStyle(document.body).fontFamily,
      headingFont: getComputedStyle(document.querySelector('#historyView h1')).fontFamily,
      metricNumerals: getComputedStyle(document.querySelector('#metricTodayCount')).fontVariantNumeric,
      numberingSystem: new Intl.NumberFormat(window.MerchantI18n.tag()).resolvedOptions().numberingSystem,
    }));
    assert.match(typography.bodyFont, /IBMPlexLatin/, `${viewport.name}: English interface uses the local Latin UI font`);
    assert.match(typography.headingFont, /IBMPlexLatin/, `${viewport.name}: English headings use the local Latin UI font`);
    const currencyPrecision = await merchantPage.evaluate(() => [money(200000), money(200050)]);
    assert.doesNotMatch(currencyPrecision[0], /[.,]00(?:\D|$)/u, `${viewport.name}: whole dinar amounts omit unnecessary decimal zeros`);
    assert.match(currencyPrecision[1], /[.,]5(?:\D|$)/u, `${viewport.name}: meaningful fractional dinars remain visible`);
    assert.match(typography.metricNumerals, /tabular-nums/, `${viewport.name}: dashboard figures use aligned tabular numerals`);
    assert.equal(typography.numberingSystem, 'latn', `${viewport.name}: English figures use consistent Latin digits`);
    await merchantPage.locator('#dashboardLanguage').selectOption('ar');
    const arabicNumerals = await merchantPage.evaluate(() => ({
      direction: document.documentElement.dir,
      metricFont: getComputedStyle(document.querySelector('#metricTodayCount')).fontFamily,
      metricNumerals: getComputedStyle(document.querySelector('#metricTodayCount')).fontVariantNumeric,
      numberingSystem: new Intl.NumberFormat(window.MerchantI18n.tag()).resolvedOptions().numberingSystem,
      todayCountDisplay: document.querySelector('#metricTodayCount').textContent,
    }));
    assert.equal(arabicNumerals.direction, 'rtl', `${viewport.name}: Arabic dashboard keeps RTL layout`);
    assert.match(arabicNumerals.metricFont, /IBMPlexLatin/, `${viewport.name}: Arabic dashboard uses the polished Latin face for figures`);
    assert.match(arabicNumerals.metricNumerals, /tabular-nums/, `${viewport.name}: Arabic dashboard figures use aligned tabular numerals`);
    assert.equal(arabicNumerals.numberingSystem, 'latn', `${viewport.name}: Arabic figures keep consistent Latin digits`);
    assert.match(arabicNumerals.todayCountDisplay, /1/u, `${viewport.name}: Arabic dashboard keeps the daily sales count readable`);
    await merchantPage.locator('#dashboardLanguage').selectOption('en');
    const merchantLayout = await merchantPage.evaluate(() => ({ viewport: innerWidth, content: document.documentElement.scrollWidth }));
    assert.ok(merchantLayout.content <= merchantLayout.viewport, `${viewport.name}: translated merchant dashboard overflows (${merchantLayout.content}px > ${merchantLayout.viewport}px)`);
    await merchantPage.evaluate(() => document.querySelector('.nav-item[data-view="sale"]').click());
    await merchantPage.locator('#posNewSale').click();
    await waitForPosCatalog(merchantPage, 'POS sale interaction audit');
    assert.equal(await merchantPage.locator('#saleView #posPurchaseMode, #saleView #posOpenPurchase').count(), 0, `${viewport.name}: sales page has no purchase entry flow`);
    const catalogInvoiceOrder = await merchantPage.evaluate(() => {
      const catalog = document.querySelector('#posProductGrid').getBoundingClientRect();
      const invoice = document.querySelector('#posInvoiceDraft').getBoundingClientRect();
      return invoice.top >= catalog.bottom - 1;
    });
    assert.equal(catalogInvoiceOrder, true, `${viewport.name}: sale invoice is arranged below the product catalog`);
    await merchantPage.locator('#posProductGrid .pos-add-product').first().click();
    await merchantPage.locator('#posProductGrid .pos-card-qty-controls button:last-of-type').click();
    assert.equal(await merchantPage.locator('#posCartItems .pos-qty-input').inputValue(), '2', `${viewport.name}: tapping a product and its plus control updates the invoice quantity`);
    const quantityInput = merchantPage.locator('#posCartItems .pos-qty-input');
    await quantityInput.fill('4');
    await quantityInput.dispatchEvent('change');
    assert.equal(await quantityInput.inputValue(), '4', `${viewport.name}: sale quantity can be entered directly`);
    await quantityInput.fill('2');
    await quantityInput.dispatchEvent('change');
    assert.equal(await merchantPage.locator('#posCartItems .pos-qty-input').inputValue(), '2', `${viewport.name}: directly entered quantity updates the invoice line`);
    assert.equal(await merchantPage.locator('#posProductGrid .pos-card-qty-controls button').count(), 2, `${viewport.name}: each selected product exposes plus and minus controls`);
    await merchantPage.locator('#posWholesaleMode').click();
    await merchantPage.locator('#posCartItems .pos-qty-controls button:last-of-type').click();
    assert.match(await merchantPage.locator('#posCartTotal').innerText(), /240/, `${viewport.name}: wholesale price and quantity update invoice total`);
    assert.equal(await merchantPage.locator('#posInvoiceMode').innerText(), 'Wholesale sale', `${viewport.name}: selected invoice mode is wholesale before confirmation`);
    await merchantPage.locator('#posCompleteSale').click();
    assert.equal(await merchantPage.locator('#productDialog').isVisible(), true, `${viewport.name}: sale asks for final confirmation`);
    assert.equal(await merchantPage.locator('#productDialog input[name="quantity_0"]').evaluate(input => input.readOnly), true, `${viewport.name}: checkout needs no manual quantity re-entry`);
    const saleDateInput = merchantPage.locator('#productDialog input[name="occurredAt"]');
    assert.equal(await saleDateInput.getAttribute('type'), 'datetime-local', `${viewport.name}: sale confirmation exposes an editable date and time`);
    assert.equal(await saleDateInput.isEditable(), true, `${viewport.name}: default sale date and time remain editable`);
    const defaultSaleDate = await saleDateInput.inputValue();
    const currentLocalMinute = await merchantPage.evaluate(() => {
      const now = new Date();
      const part = value => String(value).padStart(2, '0');
      return `${now.getFullYear()}-${part(now.getMonth() + 1)}-${part(now.getDate())}T${part(now.getHours())}:${part(now.getMinutes())}`;
    });
    assert.equal(defaultSaleDate, currentLocalMinute, `${viewport.name}: sale date and time default to the current local time`);
    invoiceConflictRemaining = 1;
    const editedSaleDate = '2026-02-01T12:34';
    await saleDateInput.fill(editedSaleDate);
    const expectedEditedSaleIso = await merchantPage.evaluate(value => new Date(`${value}:00`).toISOString(), editedSaleDate);
    await merchantPage.locator('#productForm').evaluate(form => { form.requestSubmit(); form.requestSubmit(); });
    await merchantPage.locator('#posReceiptSaved').waitFor({ state: 'visible' });
    assert.equal(await merchantPage.locator('#posReceiptId').innerText(), '003/2026', `${viewport.name}: saved annual invoice number is shown after an earlier cloud-only sale`);
    assert.match(await merchantPage.locator('#posReceiptTotal').innerText(), /240/, `${viewport.name}: saved invoice displays the confirmed total`);
    assert.equal(await merchantPage.locator('#posReceiptMode').innerText(), 'Wholesale sale', `${viewport.name}: receipt identifies the wholesale sale`);
    assert.equal(invoiceBatchRequests.length, 3, `${viewport.name}: a 409 revision conflict is retried once against the latest revision`);
    assert.equal(invoiceBatchRequests[1].invoices[0].invoiceId, invoiceBatchRequests[2].invoices[0].invoiceId, `${viewport.name}: invoice idempotency key remains stable across conflict retry`);
    assert.equal(invoiceBatchRequests[1].invoices[0].customerType, 'wholesale', `${viewport.name}: POS sale type is preserved in the queued invoice payload`);
    assert.equal(invoiceBatchRequests[1].invoices[0].occurredAt, expectedEditedSaleIso, `${viewport.name}: edited sale date and time are saved in the invoice payload`);
    assert.equal(invoiceBatchRequests[1].invoices[0].items[0].quantity, 3, `${viewport.name}: directly entered quantity is preserved in the saved sale`);
    assert.equal(invoiceBatchRequests[1].baseRevision, 100, `${viewport.name}: first invoice attempt uses its captured base revision`);
    assert.equal(invoiceBatchRequests[2].baseRevision, 101, `${viewport.name}: retry rebases onto the conflicting server revision`);

    await merchantPage.locator('#posNewSale').click();
    await merchantPage.locator('#posRetailMode').click();
    await waitForPosCatalog(merchantPage, 'offline sale after resetting the prior receipt');
    await merchantPage.locator('#posProductGrid .pos-add-product').first().click();
    await context.setOffline(true);
    await merchantPage.locator('#posCompleteSale').click();
    await merchantPage.locator('#productForm button[type="submit"]').click();
    await merchantPage.locator('#posReceiptSaved').waitFor({ state: 'visible' });
    assert.equal(await merchantPage.locator('#posReceiptState').innerText(), 'Saved on this device', `${viewport.name}: offline sale is clearly marked local and not yet authoritative`);
    assert.equal(await merchantPage.locator('#posReceiptId').innerText(), 'No cloud invoice number yet', `${viewport.name}: offline receipt explicitly separates its local reference from a cloud invoice number`);
    await merchantPage.locator('#invoiceSyncStatus[data-state="pending"]').waitFor({ state: 'visible' });
    assert.equal(invoiceBatchRequests.length, 3, `${viewport.name}: offline sale is queued locally without a cloud write`);
    assert.equal(demoSales.length, 1, `${viewport.name}: offline sale is not falsely added to cloud sales`);
    await merchantPage.evaluate(() => document.querySelector('.nav-item[data-view="history"]').click());
    await merchantPage.locator('#salesRows tr').filter({ hasText: 'بعد المزامنة' }).waitFor({ state: 'visible' });
    assert.equal(await merchantPage.locator('#salesRows tr').count(), 2, `${viewport.name}: history shows one pending local sale beside one cloud sale exactly once`);

    await context.setOffline(false);
    await merchantPage.waitForFunction(() => document.querySelector('#invoiceSyncStatus')?.dataset.state === 'synced', null, { timeout: 30000 });
    await merchantPage.waitForFunction(() => document.querySelector('#posReceiptState')?.textContent === 'Synced successfully');
    assert.equal(invoiceBatchRequests.length, 4, `${viewport.name}: reconnect sends the queued invoice once`);
    assert.equal(demoSales.length, 2, `${viewport.name}: server confirms exactly one new sale after reconnect`);
    assert.equal(demoProduct.stock_on_hand, 16, `${viewport.name}: local stock estimate reconciles to the confirmed cloud stock`);
    assert.equal(await merchantPage.locator('#posReceiptId').innerText(), '004/2026', `${viewport.name}: pending receipt receives its real invoice number after cloud confirmation`);
    assert.equal(new Set(demoSales.map(sale => sale.sale_id)).size, demoSales.length, `${viewport.name}: local/cloud reconciliation never duplicates the sale`);

    await merchantPage.evaluate(() => document.querySelector('.nav-item[data-view="history"]').click());
    const saleHistoryRow = merchantPage.locator('#salesRows tr').filter({ hasText: '003/2026' }).first();
    await saleHistoryRow.waitFor({ state: 'visible' });
    assert.match(await saleHistoryRow.locator('.operation-items-cell').innerText(), /Coffee.*3/s, `${viewport.name}: sales history shows the product name and quantity`);
    const expectedDeviceTime = await merchantPage.evaluate(() => new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date('2026-02-01T12:34:56.000Z')));
    const saleTimeText = await saleHistoryRow.locator('.operation-time-cell time').innerText();
    assert.ok(saleTimeText.includes(expectedDeviceTime), `${viewport.name}: sales history uses the device time zone`);
    assert.doesNotMatch(saleTimeText, /GMT|Algiers|توقيت الجزائر/iu, `${viewport.name}: sales history omits timezone labels`);
    assert.equal(await merchantPage.locator('#salesRows tr').count(), demoSales.length, `${viewport.name}: sales history contains sales only`);
    assert.match(await merchantPage.locator('#historyView').innerText(), /automatically deducted from inventory/i, `${viewport.name}: sales explain the automatic stock deduction`);
    const salesScreenshot = path.join(screenshotDir, `sayyer-merchant-sales-${viewport.name}.png`);
    await merchantPage.screenshot({ path: salesScreenshot, fullPage: true });
    screenshots.push(salesScreenshot);
    await merchantPage.evaluate(() => document.querySelector('.nav-item[data-view="purchases"]').click());
    await merchantPage.locator('#purchaseFormToggle').click();
    await merchantPage.locator('#posPurchaseMode').waitFor({ state: 'visible' });
    assert.equal(await merchantPage.locator('#purchasesView').isVisible(), true, `${viewport.name}: purchase entry opens within the purchases and inventory page`);
    assert.equal(await merchantPage.locator('#operationType').inputValue(), 'record_purchase', `${viewport.name}: purchase entry is fixed to purchase stock`);
    assert.equal(await merchantPage.locator('.operation-price').first().inputValue(), '50.00', `${viewport.name}: purchase cost is prefilled from the product's saved cost`);
    await merchantPage.locator('.operation-quantity').first().fill('2');
    await merchantPage.locator('#operationForm button[type="submit"]').click();
    await merchantPage.locator('#productDialog').waitFor({ state: 'visible' });
    await merchantPage.locator('#productForm button[type="submit"]').click();
    await merchantPage.locator('#posPurchaseMode').waitFor({ state: 'hidden' });
    assert.equal(demoProduct.stock_on_hand, 18, `${viewport.name}: confirmed purchase quantity is added to stock automatically after wholesale and offline sales`);
    const purchaseHistoryRow = merchantPage.locator('#purchaseRows tr').first();
    await purchaseHistoryRow.waitFor({ state: 'visible' });
    assert.match(await purchaseHistoryRow.locator('.operation-items-cell').innerText(), /Coffee.*2/s, `${viewport.name}: newly registered purchase shows its product name and quantity`);
    assert.match(await merchantPage.locator('#purchaseRows tr').nth(1).locator('.operation-items-cell').innerText(), /Coffee beans.*3/s, `${viewport.name}: existing purchase history shows its product name and quantity`);
    const purchaseTimeText = await merchantPage.locator('#purchaseRows tr').nth(1).locator('.operation-time-cell time').innerText();
    assert.ok(purchaseTimeText.includes(expectedDeviceTime), `${viewport.name}: purchase history uses the device time zone`);
    assert.doesNotMatch(purchaseTimeText, /GMT|Algiers|توقيت الجزائر/iu, `${viewport.name}: purchase history omits timezone labels`);
    assert.equal(await merchantPage.locator('#purchaseRows tr').count(), demoPurchases.length, `${viewport.name}: purchase history contains purchases only`);
    assert.match(await merchantPage.locator('#purchasesView').innerText(), /(?:automatically added to inventory|added to current stock|quantities are added to stock)/i, `${viewport.name}: purchases explain the automatic stock addition`);
    const purchasesScreenshot = path.join(screenshotDir, `sayyer-merchant-purchases-${viewport.name}.png`);
    await merchantPage.screenshot({ path: purchasesScreenshot, fullPage: true });
    screenshots.push(purchasesScreenshot);
    const purchaseStockQuantity = merchantPage.locator('#purchaseStockRows tr').first().locator('.stock-quantity-cell');
    assert.equal(await merchantPage.locator('#purchaseStockRows tr').count(), 50, `${viewport.name}: purchase stock renders only one light page of products at a time`);
    await merchantPage.locator('#stockPager [data-page-direction="next"]').click();
    assert.equal(await merchantPage.locator('#purchaseStockRows tr').count(), 11, `${viewport.name}: purchase stock pagination renders the remaining products on demand`);
    await merchantPage.locator('#stockPager [data-page-direction="previous"]').click();
    assert.equal(await purchaseStockQuantity.locator('.stock-quantity-value').innerText(), String(demoProduct.stock_on_hand), `${viewport.name}: purchases show the available stock as a clear quantity`);
    assert.equal(await purchaseStockQuantity.locator('.stock-quantity-unit').innerText(), 'unit', `${viewport.name}: purchases show a readable unit label instead of the stored unit code`);
    await merchantPage.locator('#dashboardLanguage').selectOption('ar');
    await merchantPage.waitForFunction(() => document.querySelector('#purchaseStockRows .stock-quantity-unit')?.textContent === 'وحدة');
    assert.equal(await purchaseStockQuantity.locator('.stock-quantity-unit').innerText(), 'وحدة', `${viewport.name}: Arabic purchases localize the unit label`);
    await merchantPage.evaluate(() => document.querySelector('.nav-item[data-view="products"]').click());
    const inventoryPageItems = viewport.name === 'desktop' ? merchantPage.locator('#inventoryRows tr') : merchantPage.locator('#inventoryCards .inventory-card');
    assert.equal(await inventoryPageItems.count(), 50, `${viewport.name}: inventory renders only one light page of products at a time`);
    if (viewport.name !== 'desktop') assert.equal(await merchantPage.locator('#inventoryCards').isVisible(), true, `${viewport.name}: phone inventory uses uncluttered product cards`);
    await merchantPage.locator('#inventoryPager [data-page-direction="next"]').click();
    assert.equal(await inventoryPageItems.count(), 11, `${viewport.name}: inventory pagination renders remaining products on demand`);
    await merchantPage.locator('#inventoryPager [data-page-direction="previous"]').click();
    if (viewport.name === 'desktop') {
      const inventoryQuantity = merchantPage.locator('#inventoryRows tr').first().locator('.stock-quantity-cell');
      assert.equal(await inventoryQuantity.locator('.stock-quantity-value').innerText(), String(demoProduct.stock_on_hand), `${viewport.name}: inventory shows the available count as a quantity, not a code`);
      assert.equal(await merchantPage.locator('#inventoryRows tr').first().locator('td').nth(3).innerText(), 'وحدة', `${viewport.name}: inventory shows a readable unit name`);
    } else {
      assert.match(await merchantPage.locator('#inventoryCards .inventory-card').first().innerText(), /Coffee/u, `${viewport.name}: product card names the product clearly`);
      assert.match(await merchantPage.locator('#inventoryCards .inventory-card').first().innerText(), /سعر البيع/u, `${viewport.name}: product card labels the sale price instead of implying a wholesale price`);
      assert.equal(await merchantPage.locator('#inventoryCards .inventory-card-details').first().evaluate(details => details.open), false, `${viewport.name}: cost and profit details are collapsed until requested`);
      await merchantPage.locator('#inventoryCards .inventory-card-details summary').first().click();
      assert.match(await merchantPage.locator('#inventoryCards .inventory-card-details').first().innerText(), /ربح الوحدة المتوقع/u, `${viewport.name}: product card exposes clearly labeled expected unit profit in details`);
    }
    const scrollStart = await merchantPage.evaluate(() => window.scrollY);
    await merchantPage.mouse.wheel(0, Math.max(900, viewport.height));
    await merchantPage.waitForFunction(start => window.scrollY > start + 100, scrollStart, { timeout: 5000 });
    await merchantPage.mouse.wheel(0, -Math.max(1800, viewport.height * 3));
    await merchantPage.waitForFunction(start => window.scrollY <= start + 2, scrollStart, { timeout: 5000 });
    await merchantPage.locator('#dashboardLanguage').selectOption('en');
    await merchantPage.evaluate(() => document.querySelector('.nav-item[data-view="analytics"]').click());
    const salesChart = merchantPage.locator('#merchantSalesChart');
    await salesChart.waitFor({ state: 'visible' });
    assert.match(await merchantPage.locator('#analyticsCurrentTotal').innerText(), /DZD|دج/iu, `${viewport.name}: comparison report displays the current-period sales total`);
    assert.match(await merchantPage.locator('#analyticsPreviousTotal').innerText(), /DZD|دج/iu, `${viewport.name}: comparison report displays the previous-period sales total`);
    assert.match(await merchantPage.locator('#analyticsCurrentProfit').innerText(), /DZD|دج/iu, `${viewport.name}: report displays gross profit for the selected period`);
    assert.match(await merchantPage.locator('#analyticsPreviousProfit').innerText(), /DZD|دج/iu, `${viewport.name}: report compares previous-period gross profit`);
    assert.equal(await merchantPage.locator('.analytics-legend span').count(), 4, `${viewport.name}: chart distinguishes sales and gross profit across both periods`);
    const analyticsScreenshot = path.join(screenshotDir, `sayyer-merchant-analytics-${viewport.name}.png`);
    await merchantPage.screenshot({ path: analyticsScreenshot, fullPage: true });
    screenshots.push(analyticsScreenshot);
    for (const range of ['day', 'week', 'month']) {
      const button = merchantPage.locator(`[data-analytics-range="${range}"]`);
      await button.click();
      await salesChart.waitFor({ state: 'visible' });
      assert.equal(await button.getAttribute('aria-pressed'), 'true', `${viewport.name}: ${range} analytics comparison is selectable`);
    }
    await merchantPage.evaluate(() => document.querySelector('.nav-item[data-view="agent"]').click());
    const producerLogo = merchantPage.locator('.agent-company-mark');
    await producerLogo.scrollIntoViewIfNeeded();
    await producerLogo.evaluate(image => { image.loading = 'eager'; });
    await merchantPage.waitForFunction(() => {
      const image = document.querySelector('.agent-company-mark');
      return Boolean(image?.currentSrc && image.complete);
    }, null, { timeout: 15000 });
    let logoDecodeError = null;
    try { await producerLogo.evaluate(image => image.decode()); }
    catch (error) { logoDecodeError = String(error?.message || error); }
    const logoMetrics = await producerLogo.evaluate(image => ({
      src: image.getAttribute('src'), currentSrc: image.currentSrc, complete: image.complete,
      naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight,
    }));
    if (logoDecodeError || logoMetrics.naturalWidth === 0) {
      let responseDetails = { fetchError: 'unavailable' };
      try {
        const logoResponseUrl = new URL(logoMetrics.currentSrc || logoMetrics.src, previewUrl).href;
        const logoResponse = await merchantPage.request.get(logoResponseUrl, { timeout: 10000 });
        const bytes = await logoResponse.body();
        responseDetails = {
          status: logoResponse.status(), contentType: logoResponse.headers()['content-type'] || 'unknown',
          bytes: bytes.byteLength, magic: bytes.subarray(0, 4).toString('hex'),
          sha256: createHash('sha256').update(bytes).digest('hex'),
        };
      } catch (error) { responseDetails = { fetchError: String(error?.message || error).slice(0, 160) }; }
      assert.fail(`${viewport.name}: company logo image decode failed; image=${JSON.stringify(logoMetrics)} response=${JSON.stringify(responseDetails)} decode=${logoDecodeError || 'zero natural dimensions'}`);
    }
    assert.ok(logoMetrics.naturalWidth > 0, `${viewport.name}: company logo loads alongside the agent heading`);
    assert.equal(await producerLogo.getAttribute('alt'), 'Company logo', `${viewport.name}: company logo has an accessible description without a visible label`);
    const agentScrollMetrics = await merchantPage.evaluate(() => {
      const before = { pageHeight: document.documentElement.scrollHeight, scrollY: window.scrollY };
      for (let index = 0; index < 40; index += 1) addChatMessage(`Synthetic chat entry ${index + 1} with enough text to exercise the conversation viewport instead of growing the entire page.`, index % 2 ? 'assistant' : 'user');
      const panel = document.querySelector('.agent-view .agent-panel');
      const conversation = document.querySelector('#agentConversation');
      return {
        pageHeight: document.documentElement.scrollHeight,
        scrollY: window.scrollY,
        panelHeight: panel.getBoundingClientRect().height,
        conversationHeight: conversation.clientHeight,
        conversationScrollHeight: conversation.scrollHeight,
        tapHighlight: getComputedStyle(document.querySelector('#agentNewConversation')).webkitTapHighlightColor,
      };
    });
    assert.ok(agentScrollMetrics.panelHeight <= 721, `${viewport.name}: long agent conversations stay in a bounded panel`);
    assert.ok(agentScrollMetrics.conversationScrollHeight > agentScrollMetrics.conversationHeight, `${viewport.name}: long agent conversations scroll inside their own pane`);
    assert.equal(agentScrollMetrics.pageHeight, await merchantPage.evaluate(() => document.documentElement.scrollHeight), `${viewport.name}: appending agent messages does not keep extending the page`);
    assert.equal(agentScrollMetrics.scrollY, await merchantPage.evaluate(() => window.scrollY), `${viewport.name}: agent auto-follow does not move the outer page`);
    assert.match(agentScrollMetrics.tapHighlight, /rgba\(0, 0, 0, 0\)|transparent/u, `${viewport.name}: dashboard buttons do not flash blue on tap`);
    if (viewport.name === 'mobile') {
      const agentScreenshot = path.join(screenshotDir, 'sayyer-agent-scroll-mobile.png');
      await merchantPage.screenshot({ path: agentScreenshot, fullPage: true });
      screenshots.push(agentScreenshot);
    }
    await merchantPage.locator('#agentNewConversation').click();
    await merchantPage.locator('#agentWelcome').waitFor({ state: 'visible' });
    const thinkingMessage = await merchantPage.evaluate(() => {
      const message = addThinkingMessage();
      const status = message.querySelector('.agent-thinking');
      const style = getComputedStyle(status);
      return {
        initialStage: status.dataset.stage,
        label: message.querySelector('.agent-thinking-label').textContent,
        childCount: status.children.length,
        background: style.backgroundColor,
        border: style.borderTopStyle,
        shadow: style.boxShadow,
      };
    });
    assert.equal(thinkingMessage.initialStage, '0', `${viewport.name}: agent thinking indicator starts at the understanding stage`);
    assert.ok(thinkingMessage.label.length > 0, `${viewport.name}: thinking status includes a readable stage label`);
    assert.equal(thinkingMessage.childCount, 2, `${viewport.name}: thinking status contains only an icon and text`);
    assert.equal(thinkingMessage.background, 'rgba(0, 0, 0, 0)', `${viewport.name}: thinking status has no card background`);
    assert.equal(thinkingMessage.border, 'none', `${viewport.name}: thinking status has no card border`);
    assert.equal(thinkingMessage.shadow, 'none', `${viewport.name}: thinking status has no card shadow`);
    await merchantPage.waitForTimeout(1600);
    assert.equal(await merchantPage.locator('.agent-pending .agent-thinking').getAttribute('data-stage'), '1', `${viewport.name}: agent thinking indicator advances through its review stage`);
    await merchantPage.evaluate(() => removeThinkingMessage(document.querySelector('.agent-pending')));
    const formattedVoiceDurations = await merchantPage.evaluate(() => [
      formatVoiceDuration(4.66), formatVoiceDuration(61.26), formatVoiceDuration(3661.26),
    ]);
    assert.deepEqual(formattedVoiceDurations, ['00:04.7', '01:01.3', '01:01:01.3'], `${viewport.name}: voice duration preserves tenths across minute and hour boundaries`);
    let audioApiCalls = 0;
    await merchantPage.route('**/api/merchant/agent/audio', async route => {
      audioApiCalls += 1;
      const bytes = route.request().postDataBuffer();
      assert.ok(bytes?.byteLength > 44, `${viewport.name}: voice upload contains recorded audio bytes`);
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        transcript: 'synthetic voice note', message: 'Voice message received.', aiUsage: { used: 3, limit: 250, remaining: 247, resetsAt: new Date(Date.now() + 3600000).toISOString() },
      }) });
    });
    await merchantPage.locator('#voiceButton').click();
    assert.equal(await merchantPage.locator('#voiceButton').evaluate(button => button.classList.contains('recording')), true, `${viewport.name}: voice recording starts`);
    await merchantPage.waitForTimeout(1200);
    await merchantPage.locator('#voiceButton').click();
    const voiceDraft = merchantPage.locator('.agent-audio-message').last();
    await voiceDraft.locator('.voice-draft-actions').waitFor({ state: 'visible' });
    assert.equal(await voiceDraft.locator('audio[controls]').count(), 1, `${viewport.name}: recorded voice can be played back before sending`);
    const previewDuration = await voiceDraft.locator('audio').evaluate(audio => new Promise(resolve => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) return resolve(audio.duration);
      audio.addEventListener('loadedmetadata', () => resolve(audio.duration), { once: true });
      setTimeout(() => resolve(audio.duration), 5000);
    }));
    assert.ok(previewDuration > 0, `${viewport.name}: in-memory audio preview decodes successfully`);
    await voiceDraft.locator('.voice-duration-value').waitFor({ state: 'visible' });
    await merchantPage.waitForFunction(element => /^(?:\d{2}:)?\d{2}:\d{2}\.\d$/.test(element.textContent.trim()), await voiceDraft.locator('.voice-duration-value').elementHandle());
    const durationStability = await voiceDraft.locator('audio').evaluate(audio => {
      const duration = audio.parentElement.querySelector('.voice-message-duration');
      const value = duration.querySelector('.voice-duration-value');
      const recordedSeconds = Number(duration.dataset.seconds);
      const before = value.textContent;
      Object.defineProperty(audio, 'duration', { configurable: true, value: recordedSeconds + 17 });
      audio.dispatchEvent(new Event('durationchange'));
      return { recordedSeconds, source: duration.dataset.source, before, after: value.textContent, expected: formatVoiceDuration(recordedSeconds), fixtureSeconds: window.__auditRecordedAudioDurations[0] };
    });
    assert.ok(Number.isFinite(durationStability.recordedSeconds) && durationStability.recordedSeconds > 0, `${viewport.name}: recording duration is a finite positive value`);
    assert.ok(Math.abs(durationStability.recordedSeconds - durationStability.fixtureSeconds) < 0.01, `${viewport.name}: first recording duration matches its own audio samples`);
    assert.ok(Math.abs(previewDuration - durationStability.recordedSeconds) < 0.01, `${viewport.name}: native player duration matches the measured first recording duration`);
    assert.equal(durationStability.source, 'decoded', `${viewport.name}: duration is measured from decoded audio samples, not wall-clock elapsed time`);
    assert.equal(durationStability.after, durationStability.expected, `${viewport.name}: unreliable media metadata cannot replace decoded recording duration`);
    assert.equal(durationStability.after, durationStability.before, `${viewport.name}: displayed duration remains stable after metadata updates`);
    assert.equal(await audioApiCalls, 0, `${viewport.name}: recording is not uploaded before merchant confirmation`);
    await voiceDraft.locator('.voice-draft-send').click();
    await merchantPage.getByText('Voice message received.').waitFor();
    assert.equal(await voiceDraft.locator('.voice-transcript').count(), 0, `${viewport.name}: recognized text is not displayed under the recorded voice message`);
    assert.equal(audioApiCalls, 1, `${viewport.name}: confirming the draft sends the recording once`);
    assert.equal(await voiceDraft.locator('.voice-draft-actions').count(), 0, `${viewport.name}: sent recording remains in the chat without draft controls`);
    await merchantPage.locator('#voiceButton').click();
    assert.equal(await merchantPage.locator('#voiceButton').evaluate(button => button.classList.contains('recording')), true, `${viewport.name}: a second voice recording starts with fresh timing state`);
    await merchantPage.waitForTimeout(600);
    await merchantPage.locator('#voiceButton').click();
    const secondVoiceDraft = merchantPage.locator('.agent-audio-message').last();
    await secondVoiceDraft.locator('.voice-draft-actions').waitFor({ state: 'visible' });
    const secondDuration = await secondVoiceDraft.locator('.voice-message-duration').evaluate(node => ({
      seconds: Number(node.dataset.seconds), source: node.dataset.source,
      fixtureSeconds: window.__auditRecordedAudioDurations[1],
    }));
    assert.equal(secondDuration.source, 'decoded', `${viewport.name}: second recording duration comes from its own decoded audio samples`);
    assert.ok(Number.isFinite(secondDuration.seconds) && secondDuration.seconds > 0, `${viewport.name}: second recording has a positive duration`);
    assert.ok(Math.abs(secondDuration.seconds - secondDuration.fixtureSeconds) < 0.01, `${viewport.name}: second recording duration matches its own audio samples`);
    const secondPreviewDuration = await secondVoiceDraft.locator('audio').evaluate(audio => new Promise(resolve => {
      if (audio.readyState >= 1) return resolve(audio.duration);
      audio.addEventListener('loadedmetadata', () => resolve(audio.duration), { once: true });
      setTimeout(() => resolve(audio.duration), 5000);
    }));
    assert.ok(Math.abs(secondPreviewDuration - secondDuration.seconds) < 0.01, `${viewport.name}: native player duration matches the measured second recording duration`);
    await secondVoiceDraft.locator('.voice-draft-discard').click();
    assert.equal(await merchantPage.locator('.agent-audio-message').count(), 1, `${viewport.name}: discarding the second draft removes only that recording`);
    assert.equal(audioApiCalls, 1, `${viewport.name}: discarding the second draft never sends it`);

    await merchantPage.locator('#voiceButton').click();
    assert.equal(await merchantPage.locator('#voiceButton').evaluate(button => button.classList.contains('recording')), true, `${viewport.name}: a third voice recording starts with isolated session state`);
    await merchantPage.waitForTimeout(450);
    await merchantPage.locator('#voiceButton').click();
    const thirdVoiceDraft = merchantPage.locator('.agent-audio-message').last();
    await thirdVoiceDraft.locator('.voice-draft-actions').waitFor({ state: 'visible' });
    const thirdDuration = await thirdVoiceDraft.locator('.voice-message-duration').evaluate(node => ({
      seconds: Number(node.dataset.seconds), source: node.dataset.source,
      fixtureSeconds: window.__auditRecordedAudioDurations[2],
    }));
    assert.equal(thirdDuration.source, 'decoded', `${viewport.name}: third recording duration comes from its own decoded audio samples`);
    assert.ok(Number.isFinite(thirdDuration.seconds) && thirdDuration.seconds > 0, `${viewport.name}: third recording has a positive duration`);
    assert.ok(Math.abs(thirdDuration.seconds - thirdDuration.fixtureSeconds) < 0.01, `${viewport.name}: third recording duration matches its own audio samples`);
    const thirdPreviewDuration = await thirdVoiceDraft.locator('audio').evaluate(audio => new Promise(resolve => {
      if (audio.readyState >= 1) return resolve(audio.duration);
      audio.addEventListener('loadedmetadata', () => resolve(audio.duration), { once: true });
      setTimeout(() => resolve(audio.duration), 5000);
    }));
    assert.ok(Math.abs(thirdPreviewDuration - thirdDuration.seconds) < 0.01, `${viewport.name}: native player duration matches the measured third recording duration`);
    await thirdVoiceDraft.locator('.voice-draft-discard').click();
    assert.equal(await merchantPage.locator('.agent-audio-message').count(), 1, `${viewport.name}: discarding the third draft preserves only the sent recording`);
    assert.equal(audioApiCalls, 1, `${viewport.name}: discarding the third draft never sends it`);

    if (viewport.name === 'desktop') {
      await merchantPage.evaluate(() => document.querySelector('.nav-item[data-view="overview"]').click());
      await merchantPage.locator('#newProductButton').waitFor({ state: 'visible' });
      await merchantPage.evaluate(() => document.querySelector('.nav-item[data-view="agent"]').click());
      await merchantPage.locator('#agentNewConversation').click();
      await merchantPage.locator('#agentMessage').fill('سجل دين على QA Assistant بقيمة 50 دج');
      await merchantPage.locator('#agentForm button[type="submit"]').click();
      await merchantPage.locator('.action-card.is-pending button').waitFor({ state: 'visible' });
      assert.equal(agentDebtRequests.length, 0, 'the agent proposal does not create a debt before merchant approval');
      await merchantPage.locator('.action-card.is-pending button').click();
      await merchantPage.locator('#productDialog[open]').waitFor();
      assert.equal(await merchantPage.locator('#actionFields input[name="debtorName"]').inputValue(), 'QA Assistant');
      assert.equal(await merchantPage.locator('#actionFields input[name="amountDzd"]').inputValue(), '50.00');
      await merchantPage.locator('#productForm button[type="submit"]').click();
      await merchantPage.locator('#productDialog[open]').waitFor({ state: 'hidden' });
      assert.equal(agentDebtRequests.length, 1, 'one reviewed proposal reaches the debt endpoint only after confirmation');
      assert.equal(auditDebts[0].debtorName, 'QA Assistant');
      assert.equal(auditDebts[0].remainingMinor, 5000);
      assert.match(await merchantPage.locator('.agent-completion').last().innerText(), /50/u, 'assistant confirms the amount only after server acceptance');
      await merchantPage.evaluate(() => document.querySelector('.nav-item[data-view="debts"]').click());
      await merchantPage.locator('#debtsRows tr').filter({ hasText: 'QA Assistant' }).waitFor({ state: 'visible' });
      await merchantPage.evaluate(() => document.querySelector('.nav-item[data-view="overview"]').click());
      await merchantPage.locator('#newProductButton').waitFor({ state: 'visible' });
      await context.setOffline(true);
      await merchantPage.locator('#newProductButton').click();
      await merchantPage.locator('#actionFields input[name="name"]').fill('Offline product');
      await merchantPage.locator('#actionFields input[name="stock"]').fill('3');
      await merchantPage.locator('#actionFields input[name="retailPrice"]').fill('120');
      await merchantPage.locator('#productForm button[type="submit"]').click();
      await merchantPage.locator('#invoiceSyncStatus[data-state="pending"]').waitFor({ state: 'visible' });
      assert.equal(merchantActionRequests.filter(request => request.type !== 'void_sale').length, 0, 'offline product creation is persisted locally without a network mutation');
      assert.equal(await merchantPage.locator('#productList').innerText().then(text => text.includes('Offline product')), true, 'offline product appears in the local catalog projection');
      assert.equal(await merchantPage.locator('#productList .stock-pill.is-estimated').count() > 0, true, 'offline product projection is visibly labeled as estimated');

      await merchantPage.evaluate(() => document.querySelector('.nav-item[data-view="products"]').click());
      let offlineRow = merchantPage.locator('#inventoryRows tr').filter({ hasText: 'Offline product' });
      await offlineRow.waitFor({ state: 'visible' });
      await offlineRow.locator('button.row-action').nth(0).click();
      await merchantPage.locator('#actionFields input[name="name"]').fill('Offline product edited');
      await merchantPage.locator('#productForm button[type="submit"]').click();
      offlineRow = merchantPage.locator('#inventoryRows tr').filter({ hasText: 'Offline product edited' });
      await offlineRow.waitFor({ state: 'visible' });
      await offlineRow.locator('button.row-action').nth(1).click();
      await merchantPage.locator('#actionFields input[name="delta"]').fill('5');
      await merchantPage.locator('#productForm button[type="submit"]').click();
      offlineRow = merchantPage.locator('#inventoryRows tr').filter({ hasText: 'Offline product edited' });
      await offlineRow.waitFor({ state: 'visible' });
      assert.match(await offlineRow.innerText(), /≈\s*8|تقديري/u, 'offline stock adjustment updates the local estimate');
      await offlineRow.locator('button.row-action').nth(2).click();
      await merchantPage.locator('#productForm button[type="submit"]').click();
      await merchantPage.waitForFunction(() => ![...document.querySelectorAll('#inventoryRows tr')].some(row => row.innerText.includes('Offline product edited')));
      assert.equal(merchantActionRequests.filter(request => request.type !== 'void_sale').length, 0, 'offline product edit, stock adjustment, and archive remain queued locally');
      await context.setOffline(false);
      await merchantPage.waitForFunction(() => document.querySelector('#invoiceSyncStatus')?.dataset.state === 'synced', null, { timeout: 30000 });
      const syncedOfflineActions = merchantActionRequests.filter(request => request.type !== 'void_sale');
      assert.deepEqual(syncedOfflineActions.map(request => request.type), ['create_product', 'update_product', 'adjust_stock', 'archive_product'], 'reconnection syncs queued actions in order');
      assert.equal(new Set(syncedOfflineActions.map(request => request.actionId)).size, 4, 'each queued action sync uses its own stable idempotency key');
      assert.deepEqual(syncedOfflineActions.map(request => request.baseRevision), [demoRevision - 4, demoRevision - 3, demoRevision - 2, demoRevision - 1], 'sequential offline actions rebase against successive server revisions');
      assert.equal(offlineCreatedProducts[0].active, 0, 'server confirms the queued archive only after reconnection');

      if (process.env.OFFLINE_PIN_FALLBACK_AUDIT === 'true') {
        sessionUnavailable = true;
        await merchantPage.locator('#lockOfflineButton').click();
        await merchantPage.locator('#offlineUnlockForm').waitFor({ state: 'visible' });
        await merchantPage.locator('#offlinePassword').fill('IncorrectAuditPassword');
        await merchantPage.locator('#offlineUnlockForm button[type="submit"]').click();
        await merchantPage.locator('#offlineUnlockError:not([hidden])').waitFor({ state: 'visible' });
        assert.equal(await merchantPage.locator('#merchantApp').isVisible(), false, 'wrong password does not decrypt or reveal the cached workspace');
        await merchantPage.locator('#offlinePassword').fill('AuditNewPassword456');
        await merchantPage.locator('#offlineUnlockForm button[type="submit"]').click();
        await merchantPage.locator('#merchantLoginForm').waitFor({ state: 'visible' });
        await merchantPage.locator('#offlineFallbackButton').waitFor({ state: 'visible' });
        assert.equal(await merchantPage.locator('#merchantApp').isVisible(), false, 'a cloud 503 does not silently relabel an online browser as offline');
        assert.match(await merchantPage.locator('#loginError').innerText(), /خادم سير ردّ بخطأ/u, 'session service failures are explained as a server error');
        await merchantPage.locator('#offlineFallbackButton').click();
        await merchantPage.locator('#merchantApp').waitFor({ state: 'visible' });
        await merchantPage.locator('#offlineSessionBanner').waitFor({ state: 'visible' });
        sessionUnavailable = false;
      }
    }
    await merchantPage.close();

    assert.deepEqual(badResponses, [], `${viewport.name}: public resources load successfully`);
    assert.deepEqual(errors, [], `${viewport.name}: no browser errors`);
    await context.close();
  }

  const privateBrowsingContext = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  await privateBrowsingContext.addInitScript(() => {
    const unavailable = () => { throw new DOMException('Storage is unavailable', 'SecurityError'); };
    Storage.prototype.getItem = unavailable;
    Storage.prototype.setItem = unavailable;
  });
  const privateBrowsingPage = await privateBrowsingContext.newPage();
  const privateBrowsingErrors = [];
  privateBrowsingPage.on('pageerror', error => privateBrowsingErrors.push(error.message));
  const privateBrowsingResponse = await privateBrowsingPage.goto(previewUrl, { waitUntil: 'networkidle', timeout: 45000 });
  assert.equal(privateBrowsingResponse?.status(), 200, 'the landing page opens when Safari privacy settings deny storage');
  await privateBrowsingPage.locator('#languageToggle').click();
  assert.equal(await privateBrowsingPage.locator('html').getAttribute('lang'), 'en', 'language switching works when Safari storage is denied');
  assert.deepEqual(privateBrowsingErrors, [], 'storage denial does not stop public page scripts');
  await privateBrowsingContext.close();

  console.log(JSON.stringify({ status: 'passed', previewUrl, viewports: ['1440x1000', '390x844', '320x740'], storageDenied: true, screenshots }, null, 2));
} catch (error) {
  const message = String(error?.message || error).replace(/[\r\n%]/g, ' ');
  console.log(`::error title=Sayyer public site audit failed::${message}`);
  console.error(error?.stack || error);
  throw error;
} finally {
  await browser.close();
}
