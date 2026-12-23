import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { webcrypto } from 'node:crypto';
import { JSDOM } from 'jsdom';
import { IDBDatabase, IDBFactory, indexedDB } from 'fake-indexeddb';
import { validRecordData } from '../src/index.js';

const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
const boot = await readFile(new URL('../public/boot.js', import.meta.url), 'utf8');
const modernBrowserCheck = await readFile(new URL('../public/modern-browser-check.js', import.meta.url), 'utf8');
const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const legacyApp = await readFile(new URL('../public/app.legacy.js', import.meta.url), 'utf8');
const api = await readFile(new URL('../src/index.js', import.meta.url), 'utf8');
const styles = await readFile(new URL('../public/styles.css', import.meta.url), 'utf8');
const printStyles = await readFile(new URL('../public/print.css', import.meta.url), 'utf8');
const headers = await readFile(new URL('../public/_headers', import.meta.url), 'utf8');
const serviceWorker = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
assert.match(api, /state\.products\.length > 1000/, 'full-state response guard allows at most 1,000 products');
assert.match(api, /counts\.product > 1000/, 'incremental sync guard allows at most 1,000 products');
assert.match(api, /return validRecordData\(item\.data, kind\)/, 'incremental writes validate complete type-specific record data server-side');
const validProduct = { id: 'p-1', name: 'مياه', detail: 'قارورة 1.5 لتر', price: 80, wholesalePrice: 65, cost: 48, icon: '◉', image: '' };
const validSale = { id: 's-1', date: '2026-11-29', time: '14:30', customerType: 'retail', items: [{ id: 'p-1', name: 'مياه', qty: 2, price: 80, cost: 48, costSource: 'purchase' }] };
const validPurchase = { id: 'b-1', date: '2026-11-29', name: 'فاتورة المورد', items: [{ productId: 'p-1', name: 'مياه', qty: 10, unitCost: 48 }] };
assert.equal(validRecordData(validProduct, 'product'), true, 'server schema accepts a valid product');
assert.equal(validRecordData({ ...validProduct, price: '80' }, 'product'), false, 'server schema rejects string-encoded product prices');
assert.equal(validRecordData({ ...validProduct, image: 'data:text/html;base64,AAAA' }, 'product'), false, 'server schema rejects unsafe product images');
assert.equal(validRecordData(validSale, 'sale'), true, 'server schema accepts a valid sale');
assert.equal(validRecordData({ ...validSale, date: '2026-02-30' }, 'sale'), false, 'server schema rejects impossible sale dates');
assert.equal(validRecordData({ ...validSale, items: [{ ...validSale.items[0], qty: 1.5 }] }, 'sale'), false, 'server schema rejects fractional sale quantities');
assert.equal(validRecordData({ ...validSale, items: [validSale.items[0], validSale.items[0]] }, 'sale'), false, 'server schema rejects duplicate products in one sale');
assert.equal(validRecordData(validPurchase, 'purchase'), true, 'server schema accepts a valid purchase');
assert.equal(validRecordData({ ...validPurchase, items: [{ ...validPurchase.items[0], unitCost: -1 }] }, 'purchase'), false, 'server schema rejects negative purchase costs');
assert.match(api, /const results = await env\.DB\.batch\(/, 'PIN credential update and rate-limit cleanup are committed atomically');
assert.match(api, /template-api-failure/, 'unexpected API failures receive a safe diagnostic reference without logging secrets');
assert.match(api, /shopId, demoMode: env\.DEMO_MODE/, 'authorized state responses expose tenant identity and explicit preview-only demo mode');
assert.match(api, /demoMode: env\.DEMO_MODE === 'true'/, 'only explicitly configured preview Workers expose demo mode');
assert.match(app, /settings:\{theme:'orange',demoData:true\}/, 'fictional preview records match the requested orange theme');
assert.match(app, /dateDefault=\$\('#purchaseDate'\)\?\.value\|\|todayISO\(\)/, 'new purchase invoices default to today instead of an invisible required date');
assert.match(app, /const fetchWithTimeout=.*window\.AbortController/, 'API timeouts use a broadly supported AbortController fallback');
assert.doesNotMatch(app, /AbortSignal\.timeout|\.flatMap\(|\.at\(|Object\.fromEntries/, 'app avoids newer convenience APIs that fail in older browser engines');
assert.doesNotMatch(legacyApp, /\?\.|\?\?/, 'legacy bundle transpiles optional chaining and nullish coalescing for older Chrome');
assert.match(html, /<html[^>]*data-theme="orange"/, 'the orange identity is active before styles paint to avoid a green startup flash');
assert.match(html, /<script src="\/boot\.js"><\/script>/, 'the CSP-safe external bootstrap starts the app');
assert.equal([...new JSDOM(html).window.document.scripts].filter(script => !script.src).length, 0, 'the document has no inline scripts blocked by the production CSP');
assert.match(headers, /style-src 'self';/, 'style CSP now blocks inline styles');
assert.doesNotMatch(headers, /style-src[^;]*unsafe-inline/, 'production style policy contains no unsafe-inline exception');
assert.doesNotMatch(app, /\sstyle\s*=/, 'application markup has no inline style attributes');
assert.match(app, /href="\/print\.css"/, 'print reports use an external stylesheet');
assert.match(printStyles, /@page[^{]*\{/, 'external print stylesheet retains print-page sizing');
assert.match(boot, /'noModule' in document\.createElement\('script'\)/, 'module support selects a legacy bundle for browsers without ES modules');
assert.match(boot, /modern-browser-check\.js/, 'modern browsers load the external syntax probe');
assert.match(boot, /loadApp\('\/app\.js'\)/, 'modern syntax-capable browsers load the current bundle');
assert.match(boot, /loadApp\('\/app\.legacy\.js'\)/, 'legacy browsers load the transpiled compatibility bundle');
assert.doesNotMatch(boot, /new Function|onclick=/, 'the bootstrap remains compatible with the strict script CSP');
assert.match(modernBrowserCheck, /\?\.[\s\S]*\?\?/, 'the module probe detects optional chaining and nullish coalescing support');
assert.match(html, /id="bootFallback"/, 'users see a useful startup message instead of an empty page while scripts load');
assert.doesNotMatch(styles, /:has\(/, 'modal and responsive styling does not depend on CSS :has support');
assert.match(styles, /:root\[data-theme="orange"\] \.login-card input:focus[\s\S]*border-color: #f26207/, 'orange identity uses only its orange focus accent');
assert.match(styles, /:root\[data-theme="orange"\] \.locked \.content[\s\S]*#fff1e8 0, transparent 50%\), #fff/, 'orange login backdrop explicitly replaces the green tint with warm white');
assert.match(styles, /:root\[data-theme="green"\][\s\S]*--gold: #166b59/, 'green identity replaces gold accents with green');
assert.match(styles, /:root\[data-theme="green"\] \.primary-btn \{[\s\S]*background: #166b59/, 'green identity does not inherit the orange primary button');
assert.match(styles, /:root\[data-theme="green"\] \.sale-warning,[\s\S]*background: #f1f8f4/, 'green identity uses green-tinted warning surfaces instead of orange');
assert.match(styles, /\.theme-swatch \{ display: none; \}/, 'settings selector does not display the alternate identity color swatch');
assert.match(serviceWorker, /Promise\.all\(APP_FILES\.map\(path => cache\.add\(path\)\.catch\(\(\) => null\)\)\)/, 'a slow or failed optional shell fetch cannot block service worker installation');
assert.match(serviceWorker, /request\.mode === 'navigate'[\s\S]*return;/, 'document navigations bypass service-worker interception so warm reloads use the browser network path');
assert.match(serviceWorker, /event\.waitUntil\(refreshPromise\.then\(/, 'background asset refresh extends the fetch event synchronously before cache awaits');
assert.match(serviceWorker, /if \(cached\) return cached/, 'cached application assets render immediately while refreshing in the background');
assert.match(serviceWorker, /status: 503/, 'failed uncached static assets return a controlled fallback response');
assert.doesNotMatch(serviceWorker, /Response\.error\(\)/, 'service-worker failures never turn requests into ERR_FAILED');
assert.match(serviceWorker, /customer-shop-template-shell-v10/, 'the CSP-compliant report stylesheet receives a fresh service-worker cache version');
assert.doesNotMatch(serviceWorker, /APP_FILES = \[[^\]]*fonts\//, 'font downloads are deferred instead of blocking the offline shell cache');
assert.match(serviceWorker, /APP_FILES = \['\/index\.html', '\/boot\.js', '\/modern-browser-check\.js', '\/app\.js', '\/app\.legacy\.js', '\/styles\.css', '\/print\.css'\]/, 'the CSP-safe app and external report stylesheet are cached for offline use');
assert.doesNotMatch(app, /if\(!appReady&&localStorage\.getItem\(OFFLINE_KEY\)==='1'\)await renderCachedApp\(\)/, 'cached data is not rendered while online session authorization is still pending');
assert.match(app, /IDLE_LOCK_MS=10\*60\*1000/, 'the app locks its UI after ten minutes without activity');
assert.match(app, /PBKDF2.*OFFLINE_PIN_ITERATIONS/, 'offline unlock relies on a local PIN verifier rather than the plaintext PIN');
assert.match(api, /const PIN_ITERATIONS = 100_000/, 'PIN derivation stays within the Cloudflare Workers Web Crypto limit');
assert.match(api, /iterations > PIN_ITERATIONS/, 'saved PIN hashes above the runtime-supported limit are rejected safely');
assert.match(api, /env\.APP_PIN/, 'a Worker Secret is used only as the initial bootstrap PIN');
assert.match(app, /const safeLogo=s=>typeof s==='string'&&s\.length<=1500000/, 'stored shop logos are constrained to bounded JPEG data URLs');
assert.match(api, /!credential && !env\.APP_PIN/, 'the initial bootstrap is used only before a PIN hash exists');
const window = new JSDOM(html, {
  runScripts: 'outside-only',
  url: 'https://template.test/',
  pretendToBeVisual: true
}).window;
window.scrollTo = () => {};
window.AbortSignal = AbortSignal;
window.TextEncoder = TextEncoder;
window.AbortController = undefined; // Exercise the no-AbortController browser fallback.
window.indexedDB = indexedDB;
window.HTMLCanvasElement.prototype.getContext = () => ({
  scale() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
  stroke() {}, fill() {}, closePath() {}, arc() {}, fillText() {},
  createLinearGradient: () => ({ addColorStop() {} })
});
let changePayload, changePinFailure = false, revision = 0;
let serverState = { shop: { name: 'اسم المتجر', owner: 'المالك', logo: '" onerror="alert(1)' }, settings: { theme: 'orange' }, products: [], sales: [], purchases: [] };
const readCache = async key => {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('customer-shop-template-offline-v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('snapshots');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return new Promise((resolve, reject) => {
    const request = db.transaction('snapshots', 'readonly').objectStore('snapshots').get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};
window.fetch = async (url, options = {}) => {
  if (url === '/api/change-pin') {
    changePayload = JSON.parse(options.body);
    if (changePinFailure) return { ok: false, status: 500, json: async () => ({ error: 'تعذر الحفظ', reference: 'test-reference-123' }) };
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  }
  if (options.method === 'PATCH') {
    const patch = JSON.parse(options.body);
    assert.ok(Object.hasOwn(patch, 'baseRevision'));
    assert.ok(Array.isArray(patch.upserts) && Array.isArray(patch.deletes));
    assert.ok(!Object.hasOwn(patch, 'sales'), 'routine sync sends deltas, not a full sales snapshot');
    if (patch.profile) { serverState.shop = patch.profile.shop; serverState.settings = patch.profile.settings; }
    const arrays = { product: 'products', sale: 'sales', purchase: 'purchases' };
    for (const item of patch.deletes) serverState[arrays[item.type]] = serverState[arrays[item.type]].filter(record => String(record.id) !== item.id);
    for (const item of patch.upserts) {
      const key = arrays[item.type], at = serverState[key].findIndex(record => String(record.id) === item.id);
      if (at < 0) serverState[key].push(item.data); else serverState[key][at] = item.data;
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, revision: ++revision }) };
  }
  return { ok: true, status: 200, json: async () => ({ state: serverState, revision, shopId: 'test-shop-tenant' }) };
};
window.eval(legacyApp);
await new Promise(resolve => setTimeout(resolve, 50));

const state = JSON.parse(await readCache('customer-shop-template-v1'));
assert.deepEqual(state.products, [], 'template has no seeded products');
assert.deepEqual(state.sales, [], 'template has no seeded sales');
assert.deepEqual(state.purchases, [], 'template has no seeded purchases');
assert.equal(window.document.documentElement.dataset.theme, 'orange', 'orange is the default theme');
assert.equal(window.document.querySelector('#brandShopName').textContent, 'اسم المتجر');
assert.equal(window.localStorage.getItem('customer-shop-template-active-shop-id-v1'), 'test-shop-tenant', 'tenant identity is persisted for offline, tenant-bound backups');
assert.equal(window.document.querySelector('#shopAvatar img'), null, 'untrusted logo data cannot inject an image attribute');
const mobileMenu = window.document.querySelector('#mobileMenu');
mobileMenu.click();
assert.equal(mobileMenu.getAttribute('aria-expanded'), 'true', 'mobile navigation exposes its expanded state');
window.document.querySelector('[data-page="products"]').click();
assert.equal(mobileMenu.getAttribute('aria-expanded'), 'false', 'mobile navigation closes after selecting a page');

const profileButton = window.document.querySelector('#profileButton');
profileButton.focus();
profileButton.click();
const modal = window.document.querySelector('#modal');
assert.equal(window.document.activeElement, modal.querySelector('#closeModal'), 'opening a dialog moves keyboard focus into it');
assert.match(modal.textContent, /تغيير رمز الدخول من هنا/);
assert.equal(modal.querySelector('#pinInput'), null, 'settings do not expose a login-page PIN field');
for (const id of ['currentPinInput', 'newPinInput', 'confirmPinInput']) {
  const input = modal.querySelector(`#${id}`);
  assert.equal(input.type, 'password', `${id} is masked by default`);
  const toggle = modal.querySelector(`[data-secret-toggle="${id}"]`);
  assert.ok(toggle, `${id} has a visibility control`);
  toggle.click();
  assert.equal(input.type, 'text', `${id} can be revealed while typing`);
  assert.equal(toggle.getAttribute('aria-pressed'), 'true');
  toggle.click();
  assert.equal(input.type, 'password', `${id} can be hidden again`);
  assert.equal(toggle.getAttribute('aria-pressed'), 'false');
}
modal.querySelector('[data-theme-choice="green"]').click();
assert.equal(window.document.documentElement.dataset.theme, 'green');
modal.querySelector('[data-theme-choice="orange"]').click();
assert.equal(window.document.documentElement.dataset.theme, 'orange');

modal.querySelector('#currentPinInput').value = 'initial-bootstrap-passphrase';
modal.querySelector('#newPinInput').value = 'new-strong-passphrase-2026';
modal.querySelector('#confirmPinInput').value = 'does-not-match';
modal.querySelector('#changePinForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
await new Promise(resolve => setTimeout(resolve, 10));
assert.equal(changePayload, undefined, 'confirmation mismatch never reaches the server');
assert.match(modal.querySelector('#pinChangeStatus').textContent, /غير مطابق/, 'invalid PIN feedback remains visible in settings');
modal.querySelector('#confirmPinInput').value = 'new-strong-passphrase-2026';
modal.querySelector('#changePinForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
await new Promise(resolve => setTimeout(resolve, 20));
assert.deepEqual(changePayload, { currentPin: 'initial-bootstrap-passphrase', newPin: 'new-strong-passphrase-2026' });
assert.match(modal.querySelector('#pinChangeStatus').textContent, /تم تغيير رمز الدخول بنجاح/, 'successful PIN change gets persistent visible confirmation');
assert.ok(!String(await readCache('customer-shop-template-v1')).includes('new-strong-passphrase-2026'), 'new PIN never enters app data storage');
assert.equal(modal.querySelector('#confirmPinInput').value, '', 'form secrets clear after success');
modal.querySelector('#closeModal').click();
assert.equal(window.document.activeElement, profileButton, 'closing a dialog restores focus to its opener');
profileButton.click();
modal.querySelector('#currentPinInput').value = 'new-strong-passphrase-2026';
modal.querySelector('#newPinInput').value = 'another-strong-passphrase';
modal.querySelector('#confirmPinInput').value = 'another-strong-passphrase';
changePinFailure = true;
modal.querySelector('#changePinForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
await new Promise(resolve => setTimeout(resolve, 10));
assert.match(modal.querySelector('#pinChangeStatus').textContent, /test-reference-123/, 'database failure shows a non-secret diagnostic reference');
changePinFailure = false;

modal.querySelector('#shopNameInput').value = 'متجر تجريبي';
modal.querySelector('#saveShop').click();
assert.equal(window.document.querySelector('#brandShopName').textContent, 'متجر تجريبي');
assert.equal(window.document.title, 'متجر تجريبي | إدارة المتجر');
await new Promise(resolve => setTimeout(resolve, 100));
assert.equal(serverState.shop.name, 'متجر تجريبي', 'profile updates synchronize as a small patch');

window.document.querySelector('[data-page="products"]').click();
window.document.querySelector('#addProduct').click();
window.document.querySelector('#newProductName').value = 'ماء تجريبي';
window.document.querySelector('#newProductDetail').value = 'قنينة';
window.document.querySelector('#newProductRetail').value = '100';
window.document.querySelector('#newProductWholesale').value = '80';
window.document.querySelector('#newProductForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
await new Promise(resolve => setTimeout(resolve, 100));
assert.equal(serverState.products.length, 1, 'new products synchronize as individual records');
window.document.querySelector('[data-page="products"]').click();
assert.ok(window.document.querySelector('[data-delete-product]'), 'each product card offers a delete action');
window.document.querySelector('[data-delete-product]').click();
assert.ok(modal.querySelector('#confirmProductDelete'), 'product deletion requires explicit confirmation');
modal.querySelector('#confirmProductDelete').click();
await new Promise(resolve => setTimeout(resolve, 100));
assert.equal(serverState.products.length, 0, 'confirmed deletion synchronizes the product removal');

window.document.querySelector('[data-page="purchases"]').click();
assert.ok(!window.document.querySelector('#purchaseHodna'));
assert.ok(!window.document.querySelector('#purchaseArwa'));
assert.ok(window.document.querySelector('#addPurchase'), 'general purchase entry remains available');
assert.match(window.document.querySelector('#content').textContent, /لا توجد فواتير شراء بعد/);
let downloadedBlob;
window.URL.createObjectURL = blob => { downloadedBlob = blob; return 'blob:test-backup'; };
window.URL.revokeObjectURL = () => {};
window.HTMLAnchorElement.prototype.click = function () {};
const nativeSetTimeout = window.setTimeout.bind(window);
window.setTimeout = (callback, delay, ...args) => nativeSetTimeout(callback, delay === 60000 ? 0 : delay, ...args);
window.document.querySelector('#backupBtn').click();
const exportedBackupText = await new Promise((resolve, reject) => { const reader = new window.FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error); reader.readAsText(downloadedBlob); });
const exportedBackup = JSON.parse(exportedBackupText);
assert.equal(exportedBackup.backupVersion, 1, 'exported backups have a versioned format');
assert.equal(exportedBackup.shopId, 'test-shop-tenant', 'exported backups are bound to the active tenant');
profileButton.click();
async function selectBackup(backup) {
  const input = modal.querySelector('#restoreBackupFile');
  const text = JSON.stringify(backup);
  Object.defineProperty(input, 'files', { configurable: true, value: [{ size: text.length, text: async () => text }] });
  input.dispatchEvent(new window.Event('change', { bubbles: true }));
  await new Promise(resolve => setTimeout(resolve, 10));
}
await selectBackup({ backupVersion: 99, shop: { name: 'غير صالح', owner: 'مالك', logo: '' }, settings: { theme: 'orange' }, products: [], sales: [], purchases: [] });
assert.equal(modal.querySelector('#confirmBackupRestore'), null, 'unsupported backup versions are rejected before confirmation');
await selectBackup({ backupVersion: 1, shopId: 'other-shop-tenant', shop: { name: 'متجر آخر', owner: 'مالك', logo: '' }, settings: { theme: 'orange' }, products: [], sales: [], purchases: [] });
assert.equal(modal.querySelector('#confirmBackupRestore'), null, 'a backup tagged for another tenant is rejected');
await selectBackup({ backupVersion: 1, shopId: 'test-shop-tenant', shop: { name: 'غير آمن', owner: 'مالك', logo: 'javascript:alert(1)' }, settings: { theme: 'orange' }, products: [], sales: [], purchases: [] });
assert.equal(modal.querySelector('#confirmBackupRestore'), null, 'unsafe logo URLs are rejected in uploaded backups');
const restoreBackup = { backupVersion: 1, shopId: 'test-shop-tenant', shop: { name: 'نسخة مستعادة', owner: 'مالك النسخة', logo: '' }, settings: { theme: 'green' }, products: [], sales: [], purchases: [] };
await selectBackup(restoreBackup);
assert.ok(modal.querySelector('#confirmBackupRestore'), 'a valid backup requires explicit confirmation');
modal.querySelector('#cancelBackupRestore').click();
assert.equal(serverState.shop.name, 'متجر تجريبي', 'canceling restore leaves the live tenant untouched');
profileButton.click();
await selectBackup(restoreBackup);
modal.querySelector('#confirmBackupRestore').click();
await new Promise(resolve => setTimeout(resolve, 250));
assert.equal(serverState.shop.name, 'نسخة مستعادة', 'restore synchronizes the selected backup profile');
assert.equal(serverState.products.length, 0, 'restore deletes tenant records missing from the backup');
assert.equal(window.document.documentElement.dataset.theme, 'green', 'restore applies the backup theme');
// Preview-only fixture: production templates remain empty unless their Worker opts in.
const demoWindow = new JSDOM(html, { runScripts: 'outside-only', url: 'https://demo-template.test/', pretendToBeVisual: true }).window;
demoWindow.scrollTo = () => {};
demoWindow.AbortSignal = AbortSignal;
demoWindow.TextEncoder = TextEncoder;
demoWindow.indexedDB = indexedDB;
demoWindow.HTMLCanvasElement.prototype.getContext = window.HTMLCanvasElement.prototype.getContext;
let demoRevision = 0;
let demoServerState = { shop: { name: 'اسم المتجر', owner: 'المالك', logo: '' }, settings: { theme: 'orange' }, products: [], sales: [], purchases: [] };
demoWindow.fetch = async (_url, options = {}) => {
  if (options.method === 'PATCH') {
    const patch = JSON.parse(options.body);
    if (patch.profile) { demoServerState.shop = patch.profile.shop; demoServerState.settings = patch.profile.settings; }
    const arrays = { product: 'products', sale: 'sales', purchase: 'purchases' };
    for (const item of patch.deletes) demoServerState[arrays[item.type]] = demoServerState[arrays[item.type]].filter(row => String(row.id) !== item.id);
    for (const item of patch.upserts) {
      const rows = demoServerState[arrays[item.type]], index = rows.findIndex(row => String(row.id) === item.id);
      if (index < 0) rows.push(item.data); else rows[index] = item.data;
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, revision: ++demoRevision }) };
  }
  return { ok: true, status: 200, json: async () => ({ state: demoServerState, revision: demoRevision, shopId: 'demo-preview-tenant', demoMode: true }) };
};
demoWindow.eval(app);
await new Promise(resolve => setTimeout(resolve, 180));
assert.equal(demoServerState.products.length, 8, 'preview opt-in seeds a fictional product catalogue');
assert.ok(demoServerState.sales.length >= 5 && demoServerState.purchases.length >= 3, 'preview fixture includes fictional history');
assert.equal(demoServerState.settings.demoData, true, 'preview fixture is marked clearly as demo data');
assert.equal(demoServerState.settings.theme, 'orange', 'older green demo settings are migrated back to orange');
assert.equal(demoWindow.document.documentElement.dataset.theme, 'orange', 'preview applies the orange theme in the browser');
const legacyDemoWindow = new JSDOM(html, { runScripts: 'outside-only', url: 'https://legacy-demo-template.test/', pretendToBeVisual: true }).window;
legacyDemoWindow.scrollTo = () => {};
legacyDemoWindow.AbortSignal = AbortSignal;
legacyDemoWindow.TextEncoder = TextEncoder;
legacyDemoWindow.indexedDB = indexedDB;
legacyDemoWindow.HTMLCanvasElement.prototype.getContext = window.HTMLCanvasElement.prototype.getContext;
legacyDemoWindow.fetch = async () => ({ ok: true, status: 200, json: async () => ({ state: { ...structuredClone(demoServerState), settings: { ...demoServerState.settings, theme: 'green' } }, revision: demoRevision, demoMode: true }) });
legacyDemoWindow.eval(app);
await new Promise(resolve => setTimeout(resolve, 120));
assert.equal(legacyDemoWindow.document.documentElement.dataset.theme, 'orange', 'cached legacy demo theme is migrated from green to orange');
legacyDemoWindow.close();
demoWindow.document.querySelector('[data-page="purchases"]').click();
demoWindow.document.querySelector('#addPurchase').click();
assert.ok(demoWindow.document.querySelector('#purchaseDate').value, 'new purchase invoice has a valid date by default');
demoWindow.document.querySelector('#purchaseName').value = 'فاتورة اختبار ناجحة';
demoWindow.document.querySelector('[data-purchase-qty="demo-product-safia-15"]').value = '2';
demoWindow.document.querySelector('[data-purchase-qty="demo-product-safia-15"]').dispatchEvent(new demoWindow.Event('input', { bubbles: true }));
demoWindow.document.querySelector('[data-purchase-cost="demo-product-safia-15"]').value = '50';
demoWindow.document.querySelector('[data-purchase-cost="demo-product-safia-15"]').dispatchEvent(new demoWindow.Event('input', { bubbles: true }));
demoWindow.document.querySelector('#newPurchaseForm').dispatchEvent(new demoWindow.Event('submit', { bubbles: true, cancelable: true }));
await new Promise(resolve => setTimeout(resolve, 240));
assert.ok(demoServerState.purchases.some(purchase => purchase.name === 'فاتورة اختبار ناجحة'), 'a purchase invoice saves locally and syncs to the isolated preview API');
assert.equal(demoWindow.document.querySelector('#modalBackdrop').hidden, true, 'successful invoice save closes the form');
demoWindow.document.querySelector('#addPurchase').click();
demoWindow.document.querySelector('#purchaseName').value = 'فاتورة اختبار فاشلة';
demoWindow.document.querySelector('[data-purchase-qty="demo-product-safia-15"]').value = '1';
demoWindow.document.querySelector('[data-purchase-qty="demo-product-safia-15"]').dispatchEvent(new demoWindow.Event('input', { bubbles: true }));
demoWindow.document.querySelector('[data-purchase-cost="demo-product-safia-15"]').value = '50';
demoWindow.document.querySelector('[data-purchase-cost="demo-product-safia-15"]').dispatchEvent(new demoWindow.Event('input', { bubbles: true }));
const originalTransaction = IDBDatabase.prototype.transaction;
Object.defineProperty(IDBDatabase.prototype, 'transaction', { configurable: true, value: () => { throw new Error('simulated IndexedDB write failure'); } });
demoWindow.document.querySelector('#newPurchaseForm').dispatchEvent(new demoWindow.Event('submit', { bubbles: true, cancelable: true }));
await new Promise(resolve => setTimeout(resolve, 50));
Object.defineProperty(IDBDatabase.prototype, 'transaction', { configurable: true, value: originalTransaction });
assert.ok(demoWindow.document.querySelector('#newPurchaseForm'), 'failed invoice persistence leaves the form open for retry');
assert.equal(demoWindow.document.querySelector('#savePurchaseSubmit').disabled, false, 'save button is available for retry after a local storage failure');
assert.equal(demoWindow.document.querySelector('[data-purchase-qty="demo-product-safia-15"]').value, '1', 'failed save preserves the entered invoice details');
assert.equal(demoServerState.purchases.some(purchase => purchase.name === 'فاتورة اختبار فاشلة'), false, 'failed local persistence does not report or sync the invoice');
demoWindow.document.querySelector('[data-page="products"]').click();
assert.ok(demoWindow.document.querySelector('.demo-data-banner'), 'demo warning is visible before starting a real store');
const linkedProduct = demoWindow.document.querySelector('[data-delete-product="demo-product-safia-15"]');
assert.ok(linkedProduct, 'fictional catalogue product can be selected for deletion');
linkedProduct.click();
assert.match(demoWindow.document.querySelector('#modal').textContent, /عملية بيع/);
assert.match(demoWindow.document.querySelector('#modal').textContent, /فاتورة شراء/);
demoWindow.document.querySelector('#confirmProductDelete').click();
await new Promise(resolve => setTimeout(resolve, 120));
assert.equal(demoServerState.products.some(item => item.id === 'demo-product-safia-15'), false, 'confirmed product deletion removes only the catalogue record');
assert.ok(demoServerState.sales.some(sale => sale.items.some(item => item.id === 'demo-product-safia-15')), 'sales history remains intact after deleting a product');
assert.ok(demoServerState.purchases.some(purchase => purchase.items.some(item => item.productId === 'demo-product-safia-15')), 'purchase history remains intact after deleting a product');
demoWindow.document.querySelector('[data-clear-demo]').click();
demoWindow.document.querySelector('#confirmDemoClear').click();
await new Promise(resolve => setTimeout(resolve, 150));
assert.equal(demoServerState.products.length, 0, 'removing demo data clears sample catalogue entries');
assert.equal(demoServerState.sales.length, 0, 'removing demo data clears sample sales');
assert.deepEqual(demoServerState.purchases.map(purchase => purchase.name), ['فاتورة اختبار ناجحة'], 'removing demo data preserves the newly recorded non-demo invoice');
assert.equal(demoServerState.settings.demoData, false, 'clearing demo data removes the demo banner flag');
demoWindow.close();

// Load a fully populated 1,000-product shop to exercise pagination and search end-to-end.
const largeWindow = new JSDOM(html, { runScripts: 'outside-only', url: 'https://large-template.test/', pretendToBeVisual: true }).window;
largeWindow.scrollTo = () => {};
largeWindow.AbortSignal = AbortSignal;
largeWindow.TextEncoder = TextEncoder;
largeWindow.indexedDB = indexedDB;
largeWindow.HTMLCanvasElement.prototype.getContext = window.HTMLCanvasElement.prototype.getContext;
const largeProducts = Array.from({ length: 1000 }, (_, i) => ({ id: `p-${i+1}`, name: `منتج ${i+1}`, detail: 'حزمة', price: 100, wholesalePrice: 80, cost: null }));
const largeState = { shop: { name: 'متجر كبير', owner: 'مالك', logo: '' }, settings: { theme: 'orange' }, products: largeProducts, sales: [], purchases: [] };
largeWindow.fetch = async () => ({ ok: true, status: 200, json: async () => ({ state: largeState, revision: 0 }) });
largeWindow.eval(app);
await new Promise(resolve => setTimeout(resolve, 100));
largeWindow.document.querySelector('[data-page="products"]').click();
assert.equal(largeWindow.document.querySelectorAll('[data-product-card]').length, 50, 'product management renders 50 cards per page');
assert.match(largeWindow.document.querySelector('.record-pager').textContent, /صفحة 1 من 20/);
assert.equal(largeWindow.document.querySelector('#addProduct').disabled, true, 'adding is disabled at the 1,000-product limit');
const adminSearch = largeWindow.document.querySelector('#productAdminSearch');
adminSearch.value = 'منتج 1000'; adminSearch.dispatchEvent(new largeWindow.Event('input', { bubbles: true }));
assert.equal(largeWindow.document.querySelectorAll('[data-product-card]').length, 1, 'admin search finds products beyond the first page');
assert.match(largeWindow.document.querySelector('[data-product-card]').textContent, /منتج 1000/);
largeWindow.document.querySelector('[data-page="sales"]').click();
assert.equal(largeWindow.document.querySelectorAll('.sale-product').length, 50, 'sales picker renders 50 products per page');
const saleSearch = largeWindow.document.querySelector('#salesProductSearch');
saleSearch.value = 'منتج 1000'; saleSearch.dispatchEvent(new largeWindow.Event('input', { bubbles: true }));
assert.equal(largeWindow.document.querySelectorAll('.sale-product').length, 1, 'sales search finds products beyond the first page');
largeWindow.document.querySelector('[data-page="purchases"]').click();
assert.equal(largeWindow.document.querySelectorAll('.inventory-panel tbody tr').length, 50, 'inventory list is paginated too');
largeWindow.document.querySelector('#addPurchase').click();
assert.equal(largeWindow.document.querySelectorAll('#newPurchaseForm tbody tr').length, 50, 'purchase entry shows a manageable page');
const purchaseSearch = largeWindow.document.querySelector('#purchaseProductSearch');
purchaseSearch.value = 'منتج 1000'; purchaseSearch.dispatchEvent(new largeWindow.Event('input', { bubbles: true }));
assert.equal(largeWindow.document.querySelectorAll('#newPurchaseForm tbody tr').length, 1, 'purchase search reaches products on the last page');
purchaseSearch.value = ''; purchaseSearch.dispatchEvent(new largeWindow.Event('input', { bubbles: true }));
largeWindow.document.querySelector('[data-purchase-page="2"]').click();
largeWindow.document.querySelector('[data-purchase-qty="p-51"]').value = '2';
largeWindow.document.querySelector('[data-purchase-qty="p-51"]').dispatchEvent(new largeWindow.Event('input', { bubbles: true }));
largeWindow.document.querySelector('[data-purchase-cost="p-51"]').value = '25';
largeWindow.document.querySelector('[data-purchase-cost="p-51"]').dispatchEvent(new largeWindow.Event('input', { bubbles: true }));
largeWindow.document.querySelector('[data-purchase-page="1"]').click();
largeWindow.document.querySelector('[data-purchase-qty="p-1"]').value = '3';
largeWindow.document.querySelector('[data-purchase-qty="p-1"]').dispatchEvent(new largeWindow.Event('input', { bubbles: true }));
largeWindow.document.querySelector('[data-purchase-cost="p-1"]').value = '10';
largeWindow.document.querySelector('[data-purchase-cost="p-1"]').dispatchEvent(new largeWindow.Event('input', { bubbles: true }));
assert.equal(largeWindow.document.querySelector('#purchaseModalTotal').textContent, '80 دج', 'purchase draft and calculated total persist across product pages');
largeWindow.close();

// An expired local session requests the PIN before exposing cached data, even while offline.
const offlineWindow = new JSDOM(html, { runScripts: 'outside-only', url: 'https://offline-template.test/', pretendToBeVisual: true }).window;
offlineWindow.scrollTo = () => {};
offlineWindow.AbortSignal = AbortSignal;
offlineWindow.TextEncoder = TextEncoder;
offlineWindow.indexedDB = new IDBFactory();
Object.defineProperty(offlineWindow.crypto, 'subtle', { value: webcrypto.subtle });
Object.defineProperty(offlineWindow.navigator, 'onLine', { configurable: true, value: false });
offlineWindow.HTMLCanvasElement.prototype.getContext = window.HTMLCanvasElement.prototype.getContext;
offlineWindow.fetch = async () => { throw new TypeError('offline'); };
const offlineShopId = 'offline-shop-0001', offlinePin = 'correct offline test phrase';
offlineWindow.localStorage.setItem('customer-shop-template-active-shop-id-v1', offlineShopId);
offlineWindow.localStorage.setItem('customer-shop-template-offline-access-v1', '1');
offlineWindow.localStorage.setItem('customer-shop-template-last-active-v1', String(Date.now() - 11 * 60 * 1000));
const offlineDb = await new Promise((resolve, reject) => {
  const request = offlineWindow.indexedDB.open('customer-shop-template-offline-v1', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('snapshots');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
const offlineSalt = Uint8Array.from({ length: 16 }, (_, i) => i + 1);
const offlineKey = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(offlinePin), 'PBKDF2', false, ['deriveBits']);
const offlineHash = await webcrypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: offlineSalt, iterations: 120000 }, offlineKey, 256);
const b64url = bytes => Buffer.from(bytes).toString('base64url');
const offlineSnapshot = { shop: { name: 'متجر دون اتصال', owner: 'المالك', logo: '' }, settings: { theme: 'orange' }, products: [], sales: [], purchases: [] };
await new Promise((resolve, reject) => {
  const tx = offlineDb.transaction('snapshots', 'readwrite');
  tx.objectStore('snapshots').put(JSON.stringify(offlineSnapshot), 'customer-shop-template-v1');
  tx.objectStore('snapshots').put(JSON.stringify({ shopId: offlineShopId, iterations: 120000, salt: b64url(offlineSalt), hash: b64url(offlineHash) }), 'customer-shop-template-offline-pin-verifier-v1');
  tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
});
offlineDb.close();
offlineWindow.eval(legacyApp);
await new Promise(resolve => setTimeout(resolve, 50));
assert.ok(offlineWindow.document.querySelector('#loginForm'), 'expired offline session shows a PIN form instead of cached store data');
assert.doesNotMatch(offlineWindow.document.body.textContent, /متجر دون اتصال/, 'cached store details remain hidden before offline reauthentication');
offlineWindow.document.querySelector('#pinInput').value = 'wrong offline phrase';
offlineWindow.document.querySelector('#loginForm').dispatchEvent(new offlineWindow.Event('submit', { bubbles: true, cancelable: true }));
await new Promise(resolve => setTimeout(resolve, 150));
assert.ok(offlineWindow.document.querySelector('#loginForm'), 'an incorrect offline PIN does not unlock the cached store');
offlineWindow.document.querySelector('#pinInput').value = offlinePin;
offlineWindow.document.querySelector('#loginForm').dispatchEvent(new offlineWindow.Event('submit', { bubbles: true, cancelable: true }));
for (let i = 0; i < 30 && offlineWindow.document.body.classList.contains('locked'); i++) await new Promise(resolve => setTimeout(resolve, 50));
assert.ok(!offlineWindow.document.body.classList.contains('locked'), 'the correct locally verified PIN unlocks the cached store offline');
assert.match(offlineWindow.document.body.textContent, /متجر دون اتصال/);
offlineWindow.close();
window.close();

console.log('Template browser smoke tests passed.');
