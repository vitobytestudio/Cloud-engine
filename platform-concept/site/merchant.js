const $ = selector => document.querySelector(selector);
const pageSlug = decodeURIComponent(location.pathname.split('/').filter(Boolean)[1] || '').toLowerCase();
let csrfToken = '';
let accessTimer = 0;
let storeInfo = null;
let pendingAction = null;
let pendingActionCard = null;
let actionSubmitInProgress = false;
let agentBusy = false;
let mediaRecorder = null;
let stopVoiceRecording = null;
let pendingAudioDraft = null;
let currentView = 'overview';
let merchantDebts = [];
let workspaceProducts = [];
let offlineMode = false;
let explicitLoginPending = false;
let explicitOfflineUnlock = false;
let workspaceServerProducts = [];
let workspaceServerSales = [];
let workspaceServerPurchases = [];
let workspaceProductBaseLoaded = false;
let workspaceProductsFromCache = false;
let workspaceProductCacheAt = null;
let workspaceServerStats = null;
let workspaceRevision = null;
let workspaceBaseRevision = null;
let invoiceOutboxDbPromise;
let invoiceOutboxSyncPromise;
let invoiceOutboxWritePromise = Promise.resolve();
let offlineDataKey = null;
const invoiceBatchSize = 20;
const invoiceOutboxDbName = 'sayyer-merchant-invoice-outbox-v1';
const tablePageSize = 50;
const tablePages = { inventory: 0, sales: 0, purchases: 0, stock: 0 };
const tableRecords = { inventory: [], sales: [], purchases: [], stock: [] };
let posSaleMode = 'retail';
let posPendingReceipt = null;
const posCart = new Map();
const voiceObjectUrls = new Set();
let agentHistory = [];

async function request(path, { method = 'GET', body, headers = {} } = {}) {
  const requestHeaders = new Headers(headers);
  if (body !== undefined && !(body instanceof Blob)) requestHeaders.set('Content-Type', 'application/json');
  if (csrfToken && method !== 'GET') requestHeaders.set('X-CSRF-Token', csrfToken);
  return fetch(path, { method, headers: requestHeaders, body: body instanceof Blob ? body : body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin', cache: 'no-store' });
}
function localDateTimeToIso(value) { return new Date(value).toISOString(); }
function localDateInputValue(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const part = key => parts.find(value => value.type === key)?.value || '00';
  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
}
function dashboardLocale() { return window.MerchantI18n?.tag() || 'ar-DZ-u-nu-latn'; }
function defaultSupplierName() {
  const locale = window.MerchantI18n?.locale || 'ar';
  return locale === 'en' ? 'Unspecified supplier' : locale === 'fr' ? 'Fournisseur non précisé' : 'مورد غير محدد';
}
function toast(message, error = false) {
  const node = $('#toast');
  node.textContent = message;
  node.classList.toggle('error', error);
  node.classList.add('shown');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.remove('shown'), 3200);
}
function showLogin(message = '') {
  clearTimeout(accessTimer);
  $('#paymentGate').hidden = true;
  $('#authScreen').hidden = false;
  $('#merchantApp').hidden = true;
  $('#offlineUnlockForm').hidden = true; $('#merchantLoginForm').hidden = false;
  $('#offlineFallbackButton').hidden = true;
  explicitOfflineUnlock = false;
  if (message) { $('#loginError').hidden = false; $('#loginError').textContent = message; }
}
async function showCloudUnavailable(message) {
  showLogin(message);
  const { auth } = await readOfflineRecord(pageSlug).catch(() => ({ auth: null }));
  if (!auth || auth.disabled) return;
  const button = $('#offlineFallbackButton');
  button.hidden = false;
  button.onclick = async () => {
    button.disabled = true;
    explicitOfflineUnlock = true;
    try {
      if (!await hydrateOfflineWorkspace()) {
        explicitOfflineUnlock = false;
        showLogin('لا توجد نسخة محلية صالحة أو انتهت مهلة فتحها؛ أعد محاولة تسجيل الدخول عبر الإنترنت.');
      }
    } catch {
      explicitOfflineUnlock = false;
      showLogin('تعذر فتح النسخة المحلية؛ بياناتها بقيت محفوظة. أعد محاولة تسجيل الدخول عبر الإنترنت.');
    } finally { button.disabled = false; }
  };
}
function setStore(data) {
  storeInfo = data;
  void updateInvoiceOutboxStatus();
  document.documentElement.dataset.theme = 'orange';
  const first = [...(data.displayName || 'س')][0];
  $('#storeName').textContent = data.displayName;
  $('#storeAvatar').textContent = first;
  $('#topAvatar').textContent = first;
  $('#crumbStore').textContent = data.displayName;
  $('#welcomeName').textContent = data.displayName;
  $('#trialBadge').textContent = data.promotionActive ? 'عرض نهاية السنة حتى 10 يناير 2027'
    : data.status === 'trial' ? `تجربة حتى ${new Intl.DateTimeFormat(dashboardLocale(), { dateStyle: 'medium' }).format(new Date(data.trialEndsAt))}` : 'مساحة التاجر';
  $('#brandLink').href = `/s/${encodeURIComponent(data.slug)}`;
}
const outboxCopy = {
  ar: { idle: 'كل العمليات متزامنة', pending: (count, actions) => `بانتظار المزامنة: ${count} فاتورة و${actions} إجراء`, offline: (count, actions) => `دون اتصال · محفوظ محلياً: ${count} فاتورة و${actions} إجراء`, blocked: error => `عملية محلية تحتاج مراجعة: ${error}`, unavailable: 'التخزين المحلي غير متاح؛ لم تُحفظ العملية.', sync: 'مزامنة العمليات', remove: 'إزالة المتعارضة', removed: 'أُزيلت الفواتير المتعارضة من قائمة الإرسال. أعد مراجعتها قبل تسجيلها.', queued: 'حُفظت الفاتورة على هذا الجهاز؛ المخزون لن يتغير حتى تأكيد المزامنة.', queuedAction: 'حُفظ الإجراء محلياً كتقدير؛ لن يصبح معتمداً حتى تأكيد D1.', blockedError: 'حُفظت الفاتورة محلياً لكنها تحتاج مراجعة قبل الإرسال.', estimate: count => `تنبيه: رصيد المنتجات تقديري ويشمل ${count} فاتورة معلّقة. لا يُعتمد نهائياً إلا بعد قبول الخادم.`, cache: date => `تعذّر الاتصال. هذه المنتجات من آخر نسخة محلية محفوظة${date ? ` في ${date}` : ''}؛ بقية بيانات اللوحة قديمة أو غير متاحة.`, exportJson: 'تصدير JSON', exportCsv: 'تصدير CSV', exportDone: 'تم تنزيل نسخة العمليات المحلية المعلّقة.' },
  en: { idle: 'All operations are synced', pending: (count, actions) => `Waiting to sync: ${count} invoice(s), ${actions} action(s)`, offline: (count, actions) => `Offline · saved locally: ${count} invoice(s), ${actions} action(s)`, blocked: error => `An operation needs review: ${error}`, unavailable: 'Local storage is unavailable; the operation was not saved.', sync: 'Sync operations', remove: 'Remove conflicted', removed: 'Conflicted invoices were removed from the queue. Review them before recording again.', queued: 'Invoice saved on this device; stock will not change until the server confirms it.', queuedAction: 'Action saved locally as an estimate; it is not authoritative until D1 confirms it.', blockedError: 'Invoice is saved locally but needs review before sending.', estimate: count => `Estimate only: stock includes ${count} pending invoice(s). The server remains authoritative.`, cache: date => `Connection unavailable. Products are from the last local cache${date ? ` saved ${date}` : ''}; other dashboard data may be stale or unavailable.`, exportJson: 'Export JSON', exportCsv: 'Export CSV', exportDone: 'Pending local operations backup downloaded.' },
  fr: { idle: 'Toutes les opérations sont synchronisées', pending: (count, actions) => `En attente de synchronisation : ${count} facture(s), ${actions} action(s)`, offline: (count, actions) => `Hors ligne · enregistrées localement : ${count} facture(s), ${actions} action(s)`, blocked: error => `Une opération doit être vérifiée : ${error}`, unavailable: 'Stockage local indisponible ; l’opération n’a pas été enregistrée.', sync: 'Synchroniser les opérations', remove: 'Retirer les conflits', removed: 'Les factures en conflit ont été retirées. Vérifiez-les avant de les enregistrer à nouveau.', queued: 'Facture enregistrée sur cet appareil ; le stock ne changera qu’après confirmation du serveur.', queuedAction: 'Action enregistrée localement comme estimation ; elle ne sera définitive qu’après confirmation de D1.', blockedError: 'Facture enregistrée localement, mais à vérifier avant l’envoi.', estimate: count => `Estimation uniquement : le stock inclut ${count} facture(s) en attente. Le serveur reste la référence.`, cache: date => `Connexion indisponible. Produits issus du dernier cache local${date ? ` enregistré le ${date}` : ''} ; les autres données peuvent être anciennes ou indisponibles.`, exportJson: 'Exporter JSON', exportCsv: 'Exporter CSV', exportDone: 'Sauvegarde des opérations locales en attente téléchargée.' },
};
function outboxLocale() { return outboxCopy[window.MerchantI18n?.locale] ? window.MerchantI18n.locale : 'ar'; }
function openInvoiceOutbox() {
  if (invoiceOutboxDbPromise) return invoiceOutboxDbPromise;
  invoiceOutboxDbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('indexeddb_unavailable'));
    const request = indexedDB.open(invoiceOutboxDbName, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('stores')) request.result.createObjectStore('stores', { keyPath: 'storeSlug' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('indexeddb_open_failed'));
    request.onblocked = () => reject(new Error('indexeddb_upgrade_blocked'));
  });
  return invoiceOutboxDbPromise;
}
const OUTBOX_CRYPTO_VERSION = 1;
const OUTBOX_AAD = 'sayyer-merchant-outbox-v1';
function defaultOutbox(storeSlug) { return { storeSlug, invoices: [], pendingActions: [], activeBatch: null, nextOperationSeq: 0 }; }
function hasSensitiveOutboxData(row) {
  return Boolean(row.cachedWorkspace || row.cachedProducts || row.cachedProductStats || row.invoices?.length
    || row.pendingActions?.length || row.activeBatch || Number(row.nextOperationSeq) > 0);
}
function outboxPayload(row) {
  const { storeSlug, offlineAuth, encryptedPayload, cryptoVersion, ...payload } = row;
  return payload;
}
async function encryptOutboxPayload(storeSlug, payload, key = offlineDataKey) {
  if (!key) throw new Error('local_encryption_locked');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const additionalData = new TextEncoder().encode(`${OUTBOX_AAD}:${storeSlug}:${OUTBOX_CRYPTO_VERSION}`);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, plaintext);
  return { version: OUTBOX_CRYPTO_VERSION, iv: encodeBytes(iv), ciphertext: encodeBytes(new Uint8Array(ciphertext)) };
}
async function decryptOutboxPayload(storeSlug, envelope, key = offlineDataKey) {
  if (!key || envelope?.version !== OUTBOX_CRYPTO_VERSION) throw new Error('local_encryption_locked');
  const additionalData = new TextEncoder().encode(`${OUTBOX_AAD}:${storeSlug}:${OUTBOX_CRYPTO_VERSION}`);
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Uint8Array.from(atob(envelope.iv), c => c.charCodeAt(0)), additionalData }, key,
    Uint8Array.from(atob(envelope.ciphertext), c => c.charCodeAt(0)));
  return JSON.parse(new TextDecoder().decode(plaintext));
}
function readRawOutbox(storeSlug) {
  return openInvoiceOutbox().then(db => new Promise((resolve, reject) => {
    const transaction = db.transaction('stores', 'readonly');
    const request = transaction.objectStore('stores').get(storeSlug);
    request.onsuccess = () => resolve(request.result || defaultOutbox(storeSlug));
    request.onerror = () => reject(request.error || new Error('indexeddb_read_failed'));
    transaction.onerror = () => reject(transaction.error || new Error('indexeddb_transaction_failed'));
  }));
}
async function unpackOutbox(raw) {
  if (!raw.encryptedPayload) {
    if (!offlineDataKey && hasSensitiveOutboxData(raw)) throw new Error('local_encryption_migration_required');
    return raw;
  }
  return { ...raw, ...await decryptOutboxPayload(raw.storeSlug, raw.encryptedPayload) };
}
function packOutbox(row) {
  if (!offlineDataKey) {
    if (hasSensitiveOutboxData(row) || row.offlineAuth?.scheme === 'pbkdf2-aes-gcm-v1') throw new Error('local_encryption_locked');
    return row;
  }
  const metadata = { storeSlug: row.storeSlug, offlineAuth: row.offlineAuth };
  return encryptOutboxPayload(row.storeSlug, outboxPayload(row)).then(encryptedPayload => ({
    ...metadata, cryptoVersion: OUTBOX_CRYPTO_VERSION, encryptedPayload,
  }));
}
async function readInvoiceOutbox(storeSlug = storeInfo?.slug) {
  if (!storeSlug) return defaultOutbox('');
  return unpackOutbox(await readRawOutbox(storeSlug));
}
function updateInvoiceOutbox(mutator, storeSlug = storeInfo?.slug) {
  if (!storeSlug) return Promise.reject(new Error('merchant_store_unavailable'));
  const write = async () => {
    const db = await openInvoiceOutbox();
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const raw = await readRawOutbox(storeSlug);
      const expectedRaw = structuredClone(raw);
      const row = await unpackOutbox(raw);
      const result = mutator(row);
      if (result?.save === false) return result?.value;
      const stored = await packOutbox(row);
      try {
        await new Promise((resolve, reject) => {
          const transaction = db.transaction('stores', 'readwrite');
          const objectStore = transaction.objectStore('stores');
          const currentRequest = objectStore.get(storeSlug);
          currentRequest.onsuccess = () => {
            const current = currentRequest.result || defaultOutbox(storeSlug);
            if (JSON.stringify(current) !== JSON.stringify(expectedRaw)) {
              const conflict = new Error('outbox_write_conflict');
              conflict.code = 'outbox_write_conflict';
              transaction.abort();
              reject(conflict);
              return;
            }
            objectStore.put(stored);
          };
          currentRequest.onerror = () => { transaction.abort(); reject(currentRequest.error || new Error('indexeddb_read_failed')); };
          transaction.oncomplete = resolve;
          transaction.onerror = () => reject(transaction.error || new Error('indexeddb_transaction_failed'));
          transaction.onabort = () => reject(transaction.error || new Error('indexeddb_transaction_aborted'));
        });
        return result?.value;
      } catch (error) {
        if (error.code !== 'outbox_write_conflict' || attempt === 3) throw error;
      }
    }
    throw new Error('outbox_write_conflict');
  };
  const operation = invoiceOutboxWritePromise.then(() => navigator.locks?.request
    ? navigator.locks.request(`sayyer-outbox:${storeSlug}`, write) : write());
  invoiceOutboxWritePromise = operation.catch(() => {});
  return operation;
}
function sanitizeCachedProducts(products) {
  if (!Array.isArray(products)) return [];
  return products.filter(product => product && typeof product.product_id === 'string' && typeof product.name === 'string')
    .map(product => ({ product_id: product.product_id, sku: product.sku || null, name: product.name,
      description: product.description || '', unit_code: product.unit_code || 'unit', currency: product.currency || 'DZD',
      retail_price_minor: Number(product.retail_price_minor || 0),
      wholesale_price_minor: product.wholesale_price_minor == null ? null : Number(product.wholesale_price_minor),
      cost_price_minor: product.cost_price_minor == null ? null : Number(product.cost_price_minor),
      stock_on_hand: Number(product.stock_on_hand || 0), active: Number(product.active ?? 1), updated_at: product.updated_at || '' }));
}
async function cacheWorkspaceProducts(products, stats = null) {
  const cachedProducts = sanitizeCachedProducts(products);
  const cachedStats = stats ? { product_count: Number(stats.product_count || 0),
    total_stock: Number(stats.total_stock || 0), low_stock_count: Number(stats.low_stock_count || 0) } : null;
  await updateInvoiceOutbox(row => {
    row.cachedProducts = cachedProducts;
    row.cachedProductStats = cachedStats;
    row.cachedProductsAt = new Date().toISOString();
    return { value: true };
  });
}
async function readCachedWorkspaceProducts(storeSlug = storeInfo?.slug) {
  if (!storeSlug) return null;
  const row = await readInvoiceOutbox(storeSlug);
  if (!Array.isArray(row.cachedProducts)) return null;
  return { products: sanitizeCachedProducts(row.cachedProducts), stats: row.cachedProductStats || null,
    savedAt: row.cachedProductsAt || null };
}
const OFFLINE_ACCESS_MS = 72 * 60 * 60 * 1000;
const PASSWORD_PBKDF2_ITERATIONS = 600000;
function encodeBytes(bytes) { return btoa(String.fromCharCode(...bytes)); }
async function deriveOfflinePasswordVerifier(password, salt) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PASSWORD_PBKDF2_ITERATIONS }, material, 256);
  return encodeBytes(new Uint8Array(bits));
}
async function deriveOfflineDataKey(password, salt) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PASSWORD_PBKDF2_ITERATIONS }, material,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function readOfflineRecord(storeSlug = pageSlug) {
  const raw = await readRawOutbox(storeSlug);
  const auth = raw.offlineAuth || null;
  if (raw.encryptedPayload && !offlineDataKey) return { row: raw, auth, snapshot: null };
  if (!raw.encryptedPayload && !offlineDataKey) return { row: raw, auth, snapshot: raw.cachedWorkspace || null };
  const row = await unpackOutbox(raw);
  return { row, auth, snapshot: row.cachedWorkspace || null };
}
async function createEncryptedOutbox(raw, storeSlug, password, previousPassword = '') {
  let payload = outboxPayload(raw);
  let salt; let key;
  if (raw.encryptedPayload && raw.offlineAuth?.salt) {
    let existingPayload = null;
    if (offlineDataKey) {
      try { existingPayload = await decryptOutboxPayload(storeSlug, raw.encryptedPayload, offlineDataKey); } catch { /* try password-derived key */ }
    }
    salt = Uint8Array.from(atob(raw.offlineAuth.salt), c => c.charCodeAt(0));
    if (existingPayload) {
      payload = existingPayload;
      key = await deriveOfflineDataKey(password, salt);
      try { await decryptOutboxPayload(storeSlug, raw.encryptedPayload, key); }
      catch {
        salt = crypto.getRandomValues(new Uint8Array(16));
        key = await deriveOfflineDataKey(password, salt);
      }
    } else {
      key = await deriveOfflineDataKey(password, salt);
      try { payload = await decryptOutboxPayload(storeSlug, raw.encryptedPayload, key); }
      catch (passwordError) {
        if (!previousPassword) throw passwordError;
        const previousKey = await deriveOfflineDataKey(previousPassword, salt);
        payload = await decryptOutboxPayload(storeSlug, raw.encryptedPayload, previousKey);
        salt = crypto.getRandomValues(new Uint8Array(16));
        key = await deriveOfflineDataKey(password, salt);
      }
    }
  } else {
    salt = crypto.getRandomValues(new Uint8Array(16));
    key = await deriveOfflineDataKey(password, salt);
  }
  const auth = { storeSlug, salt: encodeBytes(salt), scheme: 'pbkdf2-aes-gcm-v1',
    lastVerifiedAt: new Date().toISOString(), locked: false, disabled: false };
  const encryptedPayload = await encryptOutboxPayload(storeSlug, payload, key);
  return { key, auth, record: { storeSlug, offlineAuth: auth, cryptoVersion: OUTBOX_CRYPTO_VERSION, encryptedPayload } };
}
async function initializeOfflineEncryption(storeSlug, password, previousPassword = '') {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const raw = await readRawOutbox(storeSlug);
    const encrypted = await createEncryptedOutbox(raw, storeSlug, password, previousPassword);
    try {
      await writeRawOutbox(encrypted.record, raw);
      offlineDataKey = encrypted.key;
      return encrypted.auth;
    } catch (error) {
      if (error.code !== 'outbox_write_conflict' || attempt === 3) throw error;
    }
  }
  throw new Error('outbox_write_conflict');
}
async function writeRawOutbox(row, expected = null) {
  const db = await openInvoiceOutbox();
  await new Promise((resolve, reject) => {
    const transaction = db.transaction('stores', 'readwrite');
    const objectStore = transaction.objectStore('stores');
    if (expected) {
      const request = objectStore.get(row.storeSlug);
      request.onsuccess = () => {
        const current = request.result || defaultOutbox(row.storeSlug);
        if (JSON.stringify(current) !== JSON.stringify(expected)) {
          const conflict = new Error('outbox_write_conflict');
          conflict.code = 'outbox_write_conflict';
          transaction.abort(); reject(conflict); return;
        }
        objectStore.put(row);
      };
      request.onerror = () => { transaction.abort(); reject(request.error || new Error('indexeddb_read_failed')); };
    } else objectStore.put(row);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error('indexeddb_transaction_failed'));
    transaction.onabort = () => reject(transaction.error || new Error('indexeddb_transaction_aborted'));
  });
}
async function updateRawOfflineAuth(storeSlug, update) {
  const db = await openInvoiceOutbox();
  await new Promise((resolve, reject) => {
    const transaction = db.transaction('stores', 'readwrite');
    const objectStore = transaction.objectStore('stores');
    const request = objectStore.get(storeSlug);
    request.onsuccess = () => {
      const row = request.result || defaultOutbox(storeSlug);
      row.offlineAuth = update(row.offlineAuth || {});
      objectStore.put(row);
    };
    request.onerror = () => { transaction.abort(); reject(request.error || new Error('indexeddb_read_failed')); };
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error('indexeddb_transaction_failed'));
    transaction.onabort = () => reject(transaction.error || new Error('indexeddb_transaction_aborted'));
  });
}
async function setOfflineLocked(locked = true) {
  await updateInvoiceOutbox(row => {
    if (row.offlineAuth) row.offlineAuth.locked = locked;
    return { value: true };
  }, storeInfo?.slug || pageSlug);
  if (locked) offlineDataKey = null;
}
async function clearOfflineAuthorization() {
  const slug = storeInfo?.slug || pageSlug;
  await updateRawOfflineAuth(slug, auth => ({ ...auth, storeSlug: slug, disabled: true, loggedOutAt: new Date().toISOString() }));
  offlineDataKey = null;
}
async function cacheWorkspaceSnapshot(data) {
  await updateInvoiceOutbox(row => {
    row.cachedWorkspace = {
      store: data.store, products: sanitizeCachedProducts(data.products || []),
      stats: { product_count: Number(data.stats?.product_count || 0), total_stock: Number(data.stats?.total_stock || 0),
        low_stock_count: Number(data.stats?.low_stock_count || 0) },
      summary: data.summary || {}, sales: Array.isArray(data.sales) ? data.sales : [],
      purchases: Array.isArray(data.purchases) ? data.purchases : [], revision: data.revision ?? null,
      savedAt: new Date().toISOString(), analytics: row.cachedWorkspace?.analytics || {},
    };
    return { value: true };
  });
}
async function saveOfflineAuth(store, cloudPassword = '', previousPassword = '') {
  if (!cloudPassword) return false;
  const auth = await initializeOfflineEncryption(store.slug, cloudPassword, previousPassword);
  const row = await readInvoiceOutbox(store.slug);
  return Boolean(auth && row.cachedWorkspace?.store);
}
async function hydrateOfflineWorkspace() {
  const { auth, snapshot } = await readOfflineRecord(pageSlug);
  if (!auth || auth.storeSlug !== pageSlug || auth.disabled) return false;
  const expires = Date.parse(auth.lastVerifiedAt || '') + OFFLINE_ACCESS_MS;
  if (!Number.isFinite(expires) || expires <= Date.now()) return false;
  const requiresUnlock = auth.locked || !offlineDataKey;
  if (requiresUnlock) {
    $('#merchantLoginForm').hidden = true; $('#offlineUnlockForm').hidden = false;
    $('#offlineLoginNotice').hidden = false; $('#authDescription').textContent = 'أدخل كلمة مرور حسابك لفتح بيانات هذا الجهاز. يلزم الاتصال لتجديد التحقق بعد انتهاء المهلة.';
    $('#offlinePassword').dir = 'ltr';
    $('#offlineUnlockForm').onsubmit = async event => {
      event.preventDefault(); $('#offlineUnlockError').hidden = true;
      try {
        const password = $('#offlinePassword').value;
        const salt = Uint8Array.from(atob(auth.salt), character => character.charCodeAt(0));
        if (auth.scheme === 'pbkdf2-aes-gcm-v1') {
          offlineDataKey = await deriveOfflineDataKey(password, salt);
          const raw = await readRawOutbox(pageSlug);
          await decryptOutboxPayload(pageSlug, raw.encryptedPayload, offlineDataKey);
        } else {
          const verifier = await deriveOfflinePasswordVerifier(password, salt);
          if (verifier !== auth.verifier) throw new Error('wrong_password');
          await initializeOfflineEncryption(pageSlug, password);
        }
        const unlocked = await readOfflineRecord(pageSlug);
        $('#offlinePassword').value = '';
        await setOfflineLocked(false);
        if (navigator.onLine && !explicitOfflineUnlock) { await restoreSession(); return; }
        if (!unlocked.snapshot?.store) throw new Error('offline_snapshot_missing');
        explicitOfflineUnlock = false;
        await enterOfflineWorkspace(unlocked.snapshot);
      } catch { offlineDataKey = null; $('#offlineUnlockError').hidden = false; $('#offlineUnlockError').textContent = 'كلمة المرور غير صحيحة أو تعذّر فتح التخزين المحلي.'; }
    };
    return true;
  }
  if (!snapshot?.store) return false;
  await enterOfflineWorkspace(snapshot);
  return true;
}
async function enterOfflineWorkspace(snapshot) {
  offlineMode = true; csrfToken = '';
  const localAuth = (await readOfflineRecord(pageSlug).catch(() => ({ auth: null }))).auth;
  const remaining = Date.parse(localAuth?.lastVerifiedAt || '') + OFFLINE_ACCESS_MS - Date.now();
  clearTimeout(accessTimer);
  if (remaining > 0) accessTimer = setTimeout(() => {
    offlineMode = false; $('#merchantApp').hidden = true; $('#authScreen').hidden = false;
    $('#offlineUnlockForm').hidden = true; $('#merchantLoginForm').hidden = false;
    $('#offlineLoginNotice').hidden = false;
    $('#authDescription').textContent = 'انتهت مهلة الوصول المحلي. اتصل بالإنترنت لتجديد التحقق؛ ستبقى بياناتك والفواتير المعلقة محفوظة على هذا الجهاز.';
    void setOfflineLocked(true);
  }, Math.min(remaining, 2_147_000_000));
  $('#paymentGate').hidden = true;
  $('#offlineSessionBanner').hidden = false;
  $('#offlineSessionMessage').textContent = 'وضع محلي محدود حتى 72 ساعة من آخر تحقق سحابي. بيانات مساحة النشاط والعمليات المحلية مشفرة في التخزين باستخدام كلمة مرور الحساب؛ لا يحمي ذلك من برمجية خبيثة أو XSS أثناء فتح الجلسة. حالة الاشتراك قديمة، والمساعد والدفع غير متاحين.';
  showApp(snapshot.store);
  workspaceServerStats = snapshot.stats || null;
  workspaceTodaySummary = snapshot.summary || {};
  setTodaySummary(workspaceTodaySummary);
  workspaceServerProducts = sanitizeCachedProducts(snapshot.products || []);
  workspaceProductBaseLoaded = true; workspaceProductsFromCache = true;
  workspaceProductCacheAt = snapshot.savedAt || null;
  workspaceRevision = snapshot.revision; workspaceBaseRevision = snapshot.revision;
  workspaceSales = snapshot.sales || [];
  workspaceServerSales = snapshot.sales || []; workspaceServerPurchases = snapshot.purchases || [];
  tableRecords.sales = [...(snapshot.sales || [])].sort((a, b) => String(b.occurred_at).localeCompare(String(a.occurred_at)));
  tableRecords.purchases = snapshot.purchases || [];
  $('#salesEmpty').hidden = tableRecords.sales.length > 0; $('#purchaseEmpty').hidden = tableRecords.purchases.length > 0;
  renderTablePage('sales'); renderTablePage('purchases');
  await mergePendingInvoiceRecords();
  await refreshWorkspaceProductProjection();
  await updateInvoiceOutboxStatus();
}
async function registerMerchantServiceWorker() {
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    try { await navigator.serviceWorker.register(`/merchant-sw.js?workspace=${encodeURIComponent(pageSlug)}`, { scope: '/s/' }); } catch { /* offline app shell is a progressive enhancement */ }
  }
}
async function mergePendingInvoiceRecords() {
  const row = await readInvoiceOutbox();
  const baseSales = tableRecords.sales.filter(record => !record.localPending && !record.localPendingVoid);
  const basePurchases = tableRecords.purchases.filter(record => !record.localPending && !record.localPendingVoid);
  const pendingSales = []; const pendingPurchases = [];
  for (const entry of row.invoices || []) {
    const acceptedRevision = Number(row.activeBatch?.acceptedRevision);
    if (row.activeBatch?.invoiceIds?.includes(entry.invoiceId) && Number.isFinite(acceptedRevision) && acceptedRevision <= Number(workspaceBaseRevision)) continue;
    const invoice = entry.invoice || {};
    const isSale = invoice.type === 'sale';
    if (isSale ? baseSales.some(record => record.sale_id === entry.invoiceId) : basePurchases.some(record => record.purchase_id === entry.invoiceId)) continue;
    if (!isSale && invoice.type !== 'purchase') continue;
    const items = (invoice.items || []).map(item => {
      const product = workspaceServerProducts.find(value => value.product_id === item.productId);
      return { product_id: item.productId, name: product?.name || 'منتج محلي', quantity: Number(item.quantity || 0),
        unit_price_minor: Number(item.unitPriceMinor || 0), unit_cost_minor: product?.cost_price_minor ?? null };
    });
    const record = { ...(isSale ? { sale_id: entry.invoiceId, status: 'pending' }
      : { purchase_id: entry.invoiceId, status: 'pending', supplier_name: invoice.supplierName || '—' }),
      localPending: true, occurred_at: invoice.occurredAt, items,
      total_minor: items.reduce((sum, item) => sum + item.quantity * item.unit_price_minor, 0), currency: 'DZD' };
    (isSale ? pendingSales : pendingPurchases).push(record);
  }
  for (const entry of row.pendingActions || []) {
    if (entry.state === 'accepted' && Number(entry.acceptedRevision) <= Number(workspaceBaseRevision)) continue;
    const action = entry.action || {};
    if (action.type === 'void_sale') {
      const source = baseSales.find(record => record.sale_id === action.recordId);
      if (source) { pendingSales.push({ ...source, status: 'voided', localPendingVoid: true }); }
    } else if (action.type === 'void_purchase') {
      const source = basePurchases.find(record => record.purchase_id === action.recordId);
      if (source) pendingPurchases.push({ ...source, status: 'voided', localPendingVoid: true });
    }
  }
  tableRecords.sales = [...baseSales.filter(record => !pendingSales.some(pending => pending.localPendingVoid && pending.sale_id === record.sale_id)), ...pendingSales]
    .sort((a, b) => String(b.occurred_at).localeCompare(String(a.occurred_at)));
  tableRecords.purchases = [...basePurchases.filter(record => !pendingPurchases.some(pending => pending.localPendingVoid && pending.purchase_id === record.purchase_id)), ...pendingPurchases]
    .sort((a, b) => String(b.occurred_at).localeCompare(String(a.occurred_at)));
  $('#salesEmpty').hidden = tableRecords.sales.length > 0; $('#purchaseEmpty').hidden = tableRecords.purchases.length > 0;
  const todayNewSales = pendingSales.filter(record => record.localPending && isTodayInOran(record.occurred_at));
  const todayVoidedSales = pendingSales.filter(record => record.localPendingVoid && isTodayInOran(record.occurred_at));
  const salesDelta = records => records.reduce((sum, record) => sum + Number(record.total_minor || 0), 0);
  const profitDelta = records => records.reduce((sum, record) => sum + (record.items || []).reduce((profit, item) => {
    const cost = item.unit_cost_minor ?? item.unitCostMinor;
    return cost == null ? profit : profit + Number(item.quantity || 0) * (Number(item.unit_price_minor ?? item.unitPriceMinor ?? 0) - Number(cost));
  }, 0), 0);
  const allTimeNewSales = pendingSales.filter(record => record.localPending);
  const allTimeVoidedSales = pendingSales.filter(record => record.localPendingVoid);
  const hasAllTimeChanges = allTimeNewSales.length + allTimeVoidedSales.length > 0;
  const summaryDelta = hasAllTimeChanges ? {
    completed_sales: allTimeNewSales.length - allTimeVoidedSales.length,
    sales_total_minor: salesDelta(allTimeNewSales) - salesDelta(allTimeVoidedSales),
    allTimeApproximate: true,
  } : {};
  const hasTodayChanges = todayNewSales.length + todayVoidedSales.length > 0;
  if (hasTodayChanges) Object.assign(summaryDelta, {
    today_sales_count: todayNewSales.length - todayVoidedSales.length,
    today_sales_total_minor: salesDelta(todayNewSales) - salesDelta(todayVoidedSales),
    today_gross_profit_minor: profitDelta(todayNewSales) - profitDelta(todayVoidedSales),
    approximate: true,
  });
  setTodaySummary(workspaceTodaySummary, summaryDelta);
  renderTablePage('sales'); renderTablePage('purchases');
}
function ensureOutboxSequence(row) {
  row.invoices ||= []; row.pendingActions ||= [];
  const all = [...row.invoices, ...row.pendingActions].sort((a, b) =>
    (Date.parse(a.createdAt || '') || 0) - (Date.parse(b.createdAt || '') || 0)
    || (Number(a.operationSeq) || 0) - (Number(b.operationSeq) || 0));
  all.forEach((entry, index) => { entry.operationSeq = index + 1; });
  row.nextOperationSeq = all.length;
}
function orderedOutboxOperations(outboxRow) {
  return [
    ...(outboxRow?.invoices || []).map(entry => ({ ...entry, kind: 'invoice', order: Number(entry.operationSeq) || Date.parse(entry.createdAt || '') || 0 })),
    ...(outboxRow?.pendingActions || []).map(entry => ({ ...entry, kind: 'action', order: Number(entry.operationSeq) || Date.parse(entry.createdAt || '') || 0 })),
  ].sort((a, b) => a.order - b.order);
}
function assignOutboxExpectedRevisions(row) {
  const initialRevision = Number.isSafeInteger(workspaceBaseRevision) ? workspaceBaseRevision : Number(workspaceRevision) || 0;
  let cursor = initialRevision;
  const operations = orderedOutboxOperations(row);
  for (let index = 0; index < operations.length;) {
    const current = operations[index];
    if (current.kind === 'action') {
      const target = (row.pendingActions || []).find(entry => entry.actionId === current.actionId);
      if (target && !Number.isSafeInteger(target.expectedRevision)) target.expectedRevision = cursor;
      const expected = Number.isSafeInteger(target?.expectedRevision) ? target.expectedRevision : cursor;
      cursor = Math.max(cursor, expected) + 1;
      if (target?.state === 'accepted' && Number.isSafeInteger(target.acceptedRevision)) cursor = Math.max(cursor, target.acceptedRevision);
      index += 1; continue;
    }
    const batch = row.activeBatch;
    const firstExpected = batch?.invoiceIds?.includes(current.invoiceId) && Number.isSafeInteger(batch.body?.baseRevision)
      ? batch.body.baseRevision : (Number.isSafeInteger(current.expectedRevision) ? current.expectedRevision : cursor);
    let count = 0;
    while (index < operations.length && operations[index].kind === 'invoice' && count < invoiceBatchSize) {
      const item = operations[index++];
      const target = (row.invoices || []).find(entry => entry.invoiceId === item.invoiceId);
      if (target && !Number.isSafeInteger(target.expectedRevision)) target.expectedRevision = firstExpected;
      count += 1;
    }
    cursor = Math.max(cursor, firstExpected) + 1;
    if (batch?.acceptedRevision != null) cursor = Math.max(cursor, Number(batch.acceptedRevision) || cursor);
  }
  row.nextExpectedRevision = cursor;
}
function projectPendingInventory(products, outboxRow) {
  const base = new Map(products.map(product => [product.product_id, { ...product, stock_on_hand: Number(product.stock_on_hand || 0) }]));
  const projected = new Map([...base].map(([id, product]) => [id, { ...product }]));
  const touched = new Set();
  const applyDelta = (id, delta) => {
    if (!Number.isFinite(delta) || !delta) return;
    const product = projected.get(id); if (!product) return;
    product.stock_on_hand = Number(product.stock_on_hand || 0) + delta; touched.add(id);
  };
  const getRecord = (action, isSale) => (isSale ? workspaceServerSales : workspaceServerPurchases)
    .find(record => (isSale ? record.sale_id : record.purchase_id) === action.recordId);
  for (const operation of orderedOutboxOperations(outboxRow)) {
    if (operation.kind === 'invoice') {
      const batch = outboxRow?.activeBatch;
      if (batch?.acceptedRevision != null && Number(batch.acceptedRevision) <= Number(workspaceBaseRevision)
        && batch.invoiceIds?.includes(operation.invoiceId)) continue;
    } else if (operation.state === 'accepted' && Number(operation.acceptedRevision) <= Number(workspaceBaseRevision)) continue;
    if (operation.kind === 'invoice') {
      const invoice = operation.invoice || {}, sign = invoice.type === 'sale' ? -1 : invoice.type === 'purchase' ? 1 : 0;
      for (const item of invoice.items || []) applyDelta(item.productId, sign * Number(item.quantity || 0));
      continue;
    }
    const action = operation.action || {};
    if (action.type === 'create_product' || action.type === 'create_product_and_purchase') {
      const productId = action.productId;
      if (!productId || projected.has(productId)) continue;
      const isPurchase = action.type === 'create_product_and_purchase';
      projected.set(productId, { product_id: productId, sku: action.sku || null, name: action.name,
        description: action.description || '', unit_code: action.unitCode || 'unit', currency: 'DZD', active: 1,
        retail_price_minor: Number(isPurchase ? action.retailPriceMinor : action.retailPriceMinor || 0),
        wholesale_price_minor: action.wholesalePriceMinor == null ? null : Number(action.wholesalePriceMinor),
        cost_price_minor: action.costPriceMinor == null ? (isPurchase ? Number(action.unitCostMinor || 0) : null) : Number(action.costPriceMinor),
        stock_on_hand: Number(isPurchase ? action.quantity || 0 : action.stock || 0), stock_estimated: true });
      touched.add(productId); continue;
    }
    if (action.type === 'update_product') {
      const product = projected.get(action.productId); if (!product) continue;
      if (action.name !== undefined) product.name = action.name;
      if (action.sku !== undefined) product.sku = action.sku || null;
      if (action.description !== undefined) product.description = action.description;
      if (action.unitCode !== undefined) product.unit_code = action.unitCode;
      if (action.retailPriceMinor !== undefined) product.retail_price_minor = Number(action.retailPriceMinor);
      if (action.wholesalePriceMinor !== undefined) product.wholesale_price_minor = action.wholesalePriceMinor == null ? null : Number(action.wholesalePriceMinor);
      if (action.costPriceMinor !== undefined) product.cost_price_minor = action.costPriceMinor == null ? null : Number(action.costPriceMinor);
      product.pending_edit = true; continue;
    }
    if (action.type === 'archive_product') {
      const product = projected.get(action.productId); if (product) { product.active = 0; product.pending_archive = true; }
      continue;
    }
    if (action.type === 'adjust_stock') { applyDelta(action.productId, Number(action.delta)); continue; }
    if (action.type === 'void_sale' || action.type === 'void_purchase') {
      const isSale = action.type === 'void_sale'; const record = getRecord(action, isSale);
      for (const item of record?.items || []) applyDelta(item.productId || item.product_id, (isSale ? 1 : -1) * Number(item.quantity || 0));
    }
  }
  return [...projected.values()].filter(product => Number(product.active ?? 1) === 1).map(product => {
    const before = base.get(product.product_id)?.stock_on_hand;
    const estimateDelta = touched.has(product.product_id) ? Number(product.stock_on_hand || 0) - Number(before || 0) : 0;
    return { ...product, stock_estimated: touched.has(product.product_id), stock_estimate_delta: estimateDelta };
  });
}
function renderEstimatedInventoryStats(outboxRow) {
  if (!workspaceServerStats) return;
  const projected = projectPendingInventory(workspaceServerProducts, outboxRow);
  const beforeProducts = new Map(workspaceServerProducts.map(product => [product.product_id, product]));
  const afterProducts = new Map(projected.map(product => [product.product_id, product]));
  let lowStockDelta = 0;
  const ids = new Set([...beforeProducts.keys(), ...afterProducts.keys()]);
  for (const id of ids) {
    const before = beforeProducts.get(id), after = afterProducts.get(id);
    const beforeActive = Boolean(before && Number(before.active ?? 1) === 1), afterActive = Boolean(after);
    if (beforeActive !== afterActive || (beforeActive && afterActive && Number(before.stock_on_hand || 0) !== Number(after.stock_on_hand || 0))) {
      lowStockDelta += (afterActive && Number(after.stock_on_hand || 0) <= 5 ? 1 : 0) - (beforeActive && Number(before.stock_on_hand || 0) <= 5 ? 1 : 0);
    }
  }
  $('#metricLowStock').textContent = `${lowStockDelta ? '≈ ' : ''}${Math.max(0, Number(workspaceServerStats.low_stock_count || 0) + lowStockDelta)}`;
}
function invoicePayload(action, invoiceId) {
  const type = action.type === 'record_sale' ? 'sale' : 'purchase';
  return { invoiceId, type, occurredAt: action.occurredAt,
    customerType: type === 'sale' ? (action.customerType || 'retail') : undefined, supplierName: type === 'purchase' ? action.supplierName : undefined,
    items: action.items.map(item => ({ productId: item.productId, quantity: item.quantity, unitPriceMinor: item.unitPriceMinor })) };
}
function invoiceCloudRejectionMessage(code) {
  if (code === 'stock_conflict') return 'الكمية لم تعد متاحة في المخزون الحالي. حدّث الصفحة وراجع الكمية قبل إعادة البيع.';
  if (code === 'product_not_found') return 'أحد منتجات السلة لم يعد متاحاً في المتجر. حدّث الصفحة واختر المنتجات من جديد.';
  if (code === 'subscription_required') return 'تعذّر تسجيل البيع لأن اشتراك المتجر غير نشط. لم تُحفظ المبيعة.';
  if (code === 'invalid_invoice_batch_record' || code === 'invalid_invoice_batch_line') return 'تعذّر التحقق من تفاصيل المبيعة. أعد فتح عملية بيع جديدة وراجع الكمية والسعر.';
  if (code === 'invoice_id_conflict' || code === 'idempotency_key_reused' || code === 'batch_id_reused') return 'تعذّر تأكيد ما إذا كانت المبيعة سُجلت. تحقّق من سجل المبيعات قبل إعادة المحاولة لتجنب التكرار.';
  return `لم يقبل الخادم المبيعة (${code}). لم تُحفظ محلياً؛ حدّث الصفحة وحاول مرة واحدة مجدداً.`;
}
async function submitInvoiceToCloud(action, invoiceId, operation) {
  let baseRevision = Number.isSafeInteger(workspaceRevision) ? workspaceRevision : await refreshWorkspaceRevision();
  const invoice = invoicePayload(action, invoiceId);
  const requestBodyKey = JSON.stringify({ invoices: [invoice] });
  if (operation.cloudRequestBodyKey !== requestBodyKey) {
    operation.cloudRequestBodyKey = requestBodyKey;
    operation.cloudBatchId = null;
    operation.cloudRequestId = null;
  }
  for (let attempt = 0; attempt < 3; attempt += 1) {
    operation.cloudBatchId ||= crypto.randomUUID();
    operation.cloudRequestId ||= crypto.randomUUID();
    let response, result;
    try {
      response = await request('/api/merchant/invoices/batch', { method: 'POST', body: {
        batchId: operation.cloudBatchId, requestId: operation.cloudRequestId, baseRevision, invoices: [invoice],
      } });
      result = await response.json();
    } catch {
      throw new Error('invoice_cloud_status_unknown');
    }
    if (response.status === 401 || response.status === 403) throw new Error('invoice_cloud_session_expired');
    if (response.ok) {
      workspaceRevision = Number.isSafeInteger(Number(result.revision)) ? Number(result.revision) : baseRevision + 1;
      return result;
    }
    if (response.status === 409 && result.error === 'revision_conflict') {
      if (attempt === 2) throw new Error('invoice_revision_conflict');
      baseRevision = Number.isSafeInteger(Number(result.revision))
        ? Number(result.revision) : await refreshWorkspaceRevision();
      workspaceRevision = baseRevision;
      operation.cloudBatchId = null;
      operation.cloudRequestId = null;
      continue;
    }
    throw new Error(response.status >= 500 ? 'invoice_cloud_status_unknown' : `invoice_cloud_rejected:${result.error || response.status}`);
  }
  throw new Error('invoice_revision_conflict');
}
async function enqueueInvoiceForSync(action, invoiceId) {
  const invoice = invoicePayload(action, invoiceId);
  return updateInvoiceOutbox(row => {
    ensureOutboxSequence(row); assignOutboxExpectedRevisions(row);
    const existing = row.invoices.find(item => item.invoiceId === invoiceId);
    if (existing) {
      if (JSON.stringify(existing.invoice) !== JSON.stringify(invoice)) throw new Error('outbox_invoice_id_conflict');
      return { value: existing };
    }
    row.nextOperationSeq = Number(row.nextOperationSeq || 0) + 1;
    row.invoices.push({ invoiceId, invoice, createdAt: new Date().toISOString(), operationSeq: row.nextOperationSeq, state: 'queued' });
    assignOutboxExpectedRevisions(row);
    return { value: invoiceId };
  });
}
async function enqueueMerchantAction(action, actionId) {
  return updateInvoiceOutbox(row => {
    ensureOutboxSequence(row); assignOutboxExpectedRevisions(row);
    const existing = row.pendingActions.find(item => item.actionId === actionId);
    if (existing) {
      if (JSON.stringify(existing.action) !== JSON.stringify(action)) throw new Error('outbox_action_id_conflict');
      return { value: existing };
    }
    row.nextOperationSeq = Number(row.nextOperationSeq || 0) + 1;
    const entry = { actionId, action, createdAt: new Date().toISOString(), operationSeq: row.nextOperationSeq, state: 'queued', blocked: null };
    row.pendingActions.push(entry);
    assignOutboxExpectedRevisions(row);
    return { value: entry };
  });
}
function renderWorkspaceProductCatalog(products) {
  workspaceProducts = [...products].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), dashboardLocale()));
  for (const productId of posCart.keys()) if (!workspaceProducts.some(product => product.product_id === productId)) posCart.delete(productId);
  const hasProducts = workspaceProducts.length > 0;
  $('#operationEditor').hidden = !hasProducts;
  $('#operationEmpty').hidden = hasProducts;
  $('#posSaleMode').hidden = !hasProducts;
  $('#posModebar').hidden = !hasProducts;
  $('#purchaseFormToggle').disabled = !hasProducts;
  renderPosProductGrid();
  renderPosCart();
  $('#purchaseStockEmpty').hidden = hasProducts;
  document.querySelectorAll('.operation-product').forEach(fillOperationProductSelect);
  $('#productList').replaceChildren();
  if (!hasProducts) {
    $('#productList').innerHTML = workspaceProductsFromCache
      ? '<div class="empty-dashboard">لا توجد منتجات في آخر نسخة محلية محفوظة.</div>'
      : '<div class="empty-dashboard">لا توجد منتجات بعد. اطلب من وكيل سير إضافة أول منتج.</div>';
    $('#inventoryEmpty').hidden = false;
  } else {
    $('#inventoryEmpty').hidden = true;
    for (const product of workspaceProducts.slice(0, 6)) $('#productList').append(productRow(product));
  }
  tableRecords.inventory = workspaceProducts;
  tableRecords.stock = workspaceProducts;
  renderTablePage('inventory');
  renderTablePage('stock');
}
async function refreshWorkspaceProductProjection(outboxRow = null) {
  if (!workspaceProductBaseLoaded) return;
  let row = outboxRow;
  if (!row) {
    try { row = await readInvoiceOutbox(); } catch { row = { invoices: [] }; }
  }
  const projected = projectPendingInventory(workspaceServerProducts, row);
  workspaceProducts = [...projected].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), dashboardLocale()));
  renderEstimatedInventoryStats(row);
  renderWorkspaceProductCatalog(workspaceProducts);
}
function downloadLocalBackup(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function csvBackupCell(value) {
  let text = String(value ?? '');
  if (/^[\s\u0000-\u001f]*[=+@-]/u.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}
async function exportPendingInvoiceBackup(format) {
  try {
    const row = await readInvoiceOutbox();
    const copy = outboxCopy[outboxLocale()];
    const invoices = (row.invoices || []).map(item => ({
      invoiceId: item.invoiceId, state: item.state || 'queued', createdAt: item.createdAt || null,
      invoice: item.invoice,
    }));
    const actions = (row.pendingActions || []).map(item => ({
      actionId: item.actionId, state: item.state || 'queued', blocked: item.blocked || null,
      createdAt: item.createdAt || null, action: item.action,
    }));
    if (!invoices.length && !actions.length) { toast(copy.idle); return; }
    if (format === 'csv' && !invoices.length) { toast('تصدير CSV متاح للفواتير فقط؛ استخدم JSON لحفظ طابور العمليات.'); return; }
    const date = new Date().toISOString().slice(0, 10);
    const slug = String(storeInfo?.slug || 'store').replace(/[^a-z0-9-]/giu, '-').slice(0, 48) || 'store';
    if (format === 'json') {
      const backup = { format: 'sayyer-local-outbox', version: 2, storeSlug: storeInfo?.slug || '',
        exportedAt: new Date().toISOString(), note: 'Local pending operations only; not a full store backup or import file.', invoices, actions,
        activeBatch: row.activeBatch || null };
      downloadLocalBackup(`sayyer-${slug}-pending-operations-${date}.json`, JSON.stringify(backup, null, 2), 'application/json;charset=utf-8');
    } else {
      const records = [['invoice_id', 'type', 'occurred_at', 'customer_type', 'supplier_name', 'product_id', 'quantity', 'unit_price_minor', 'state']];
      for (const entry of invoices) {
        const invoice = entry.invoice || {};
        for (const item of invoice.items || []) records.push([entry.invoiceId, invoice.type, invoice.occurredAt,
          invoice.customerType || '', invoice.supplierName || '', item.productId, item.quantity, item.unitPriceMinor, entry.state]);
      }
      const csv = `\uFEFF${records.map(record => record.map(csvBackupCell).join(',')).join('\r\n')}`;
      downloadLocalBackup(`sayyer-${slug}-pending-invoices-${date}.csv`, csv, 'text/csv;charset=utf-8');
    }
    toast(copy.exportDone);
  } catch { toast(outboxCopy[outboxLocale()].unavailable, true); }
}
async function refreshWorkspaceRevision() {
  const response = await request('/api/merchant/overview');
  if (!response.ok) throw new Error('workspace_refresh_failed');
  const data = await response.json();
  if (data.revision == null || !Number.isSafeInteger(Number(data.revision))) throw new Error('workspace_revision_missing');
  workspaceRevision = Number(data.revision);
  return workspaceRevision;
}
async function submitMerchantActionToCloud(action, operation) {
  let baseRevision = Number.isSafeInteger(workspaceRevision) ? workspaceRevision : await refreshWorkspaceRevision();
  operation.cloudActionId ||= crypto.randomUUID();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let response, result;
    try {
      response = await request('/api/merchant/agent/action', { method: 'POST', body: {
        actionId: operation.cloudActionId, baseRevision, action,
      } });
      result = await response.json();
    } catch {
      throw new Error('merchant_action_cloud_status_unknown');
    }
    if (response.status === 401 || response.status === 403) throw new Error('merchant_action_cloud_session_expired');
    if (response.ok) {
      workspaceRevision = Number.isSafeInteger(Number(result.revision)) ? Number(result.revision) : baseRevision + 1;
      return result;
    }
    if (response.status === 409 && result.error === 'revision_conflict') {
      if (attempt === 2) throw new Error('merchant_action_revision_conflict');
      baseRevision = await refreshWorkspaceRevision();
      continue;
    }
    throw new Error(response.status >= 500 ? 'merchant_action_cloud_status_unknown'
      : `merchant_action_cloud_rejected:${result.error || response.status}`);
  }
  throw new Error('merchant_action_revision_conflict');
}
async function createOrReadOutboxBatch() {
  return updateInvoiceOutbox(row => {
    if (row.activeBatch) return { save: false, value: row.activeBatch };
    const ordered = orderedOutboxOperations(row);
    if (ordered[0]?.kind !== 'invoice') return { save: false, value: null };
    const invoices = [];
    for (const operation of ordered) {
      if (operation.kind !== 'invoice' || operation.state !== 'queued' || invoices.length >= invoiceBatchSize) break;
      invoices.push(operation);
    }
    if (!invoices.length) return { save: false, value: null };
    const body = { batchId: crypto.randomUUID(), requestId: crypto.randomUUID(), baseRevision: invoices[0].expectedRevision ?? workspaceRevision,
      invoices: invoices.map(item => item.invoice) };
    row.activeBatch = { body, invoiceIds: invoices.map(item => item.invoiceId), blocked: null };
    for (const item of invoices) item.state = 'sending';
    return { value: row.activeBatch };
  });
}
async function finishOutboxBatch(batch, { blocked = null, requeue = false, acceptedRevision = null, rebaseRevision = null } = {}) {
  return updateInvoiceOutbox(row => {
    if (!row.activeBatch || row.activeBatch.body.requestId !== batch.body.requestId) return { save: false };
    if (blocked) { row.activeBatch.blocked = blocked; return { value: row.activeBatch }; }
    if (requeue) {
      for (const item of row.invoices) if (row.activeBatch.invoiceIds.includes(item.invoiceId)) {
        item.state = 'queued'; if (Number.isSafeInteger(rebaseRevision)) item.expectedRevision = rebaseRevision;
      }
      row.activeBatch = null;
      return { value: null };
    }
    if (acceptedRevision != null) { row.activeBatch.acceptedRevision = acceptedRevision; return { value: true }; }
    const committed = new Set(row.activeBatch.invoiceIds);
    row.invoices = row.invoices.filter(item => !committed.has(item.invoiceId));
    row.activeBatch = null;
    return { value: [...committed] };
  });
}
async function discardBlockedInvoiceBatch() {
  const row = await readInvoiceOutbox();
  if (!row.activeBatch?.blocked) return;
  const text = outboxCopy[outboxLocale()].removed;
  if (!window.confirm(text)) return;
  await updateInvoiceOutbox(current => {
    if (!current.activeBatch?.blocked) return { save: false };
    const blocked = new Set(current.activeBatch.invoiceIds);
    current.invoices = current.invoices.filter(item => !blocked.has(item.invoiceId));
    current.activeBatch = null;
    return { value: true };
  });
  await updateInvoiceOutboxStatus();
  await mergePendingInvoiceRecords();
  await refreshWorkspaceProductProjection();
  toast(outboxCopy[outboxLocale()].removed);
}
async function updateInvoiceOutboxStatus() {
  const statusNode = $('#invoiceSyncStatus');
  const estimateNode = $('#invoiceSyncEstimate');
  const offlineNotice = $('#offlineReadNotice');
  const syncButton = $('#invoiceSyncNow');
  const discardButton = $('#invoiceSyncDiscard');
  const actionDiscardButton = $('#actionOutboxDiscard');
  const localDataUnlockButton = $('#localDataUnlockButton');
  const exportJsonButton = $('#invoiceExportJson');
  const exportCsvButton = $('#invoiceExportCsv');
  const panel = $('#invoiceSyncPanel');
  if (!statusNode || !syncButton || !discardButton || !panel) return;
  if (!storeInfo?.slug) {
    panel.hidden = true; statusNode.textContent = ''; syncButton.hidden = true; discardButton.hidden = true; if (actionDiscardButton) actionDiscardButton.hidden = true;
    if (localDataUnlockButton) localDataUnlockButton.hidden = true;
    if (estimateNode) estimateNode.hidden = true;
    if (offlineNotice) offlineNotice.hidden = true;
    if (exportJsonButton) exportJsonButton.hidden = true;
    if (exportCsvButton) exportCsvButton.hidden = true;
    return;
  }
  try {
    const row = await readInvoiceOutbox();
    if (localDataUnlockButton) localDataUnlockButton.hidden = true;
    const copy = outboxCopy[outboxLocale()];
    const count = row.invoices.length;
    const actionCount = (row.pendingActions || []).length;
    const totalCount = count + actionCount;
    const blockedAction = (row.pendingActions || []).find(entry => entry.state === 'blocked');
    const blocked = row.activeBatch?.blocked || blockedAction?.blocked;
    panel.hidden = totalCount === 0 && !workspaceProductsFromCache;
    syncButton.hidden = totalCount === 0;
    discardButton.hidden = !row.activeBatch?.blocked;
    if (actionDiscardButton) actionDiscardButton.hidden = !blockedAction;
    syncButton.disabled = !navigator.onLine || Boolean(blocked);
    syncButton.textContent = copy.sync;
    discardButton.textContent = copy.remove;
    if (exportJsonButton) { exportJsonButton.hidden = totalCount === 0; exportJsonButton.textContent = copy.exportJson; }
    if (exportCsvButton) { exportCsvButton.hidden = count === 0; exportCsvButton.textContent = copy.exportCsv; }
    statusNode.textContent = row.activeBatch?.blocked ? copy.blocked(row.activeBatch.blocked)
      : blockedAction ? copy.blocked(blockedAction.blocked)
        : totalCount ? (navigator.onLine ? copy.pending(count, actionCount) : copy.offline(count, actionCount)) : copy.idle;
    statusNode.dataset.state = blocked ? 'blocked' : totalCount ? 'pending' : 'synced';
    if (estimateNode) {
      estimateNode.hidden = totalCount === 0;
      estimateNode.textContent = [count ? copy.estimate(count) : '', actionCount ? `التغييرات المحلية تقديرية وتشمل ${actionCount} إجراء بانتظار تأكيد D1.` : ''].filter(Boolean).join(' ');
    }
    if (offlineNotice) {
      offlineNotice.hidden = !workspaceProductsFromCache;
      const timestamp = workspaceProductCacheAt ? new Date(workspaceProductCacheAt) : null;
      const date = timestamp && Number.isFinite(timestamp.getTime())
        ? new Intl.DateTimeFormat(dashboardLocale(), { dateStyle: 'short', timeStyle: 'short' }).format(timestamp) : '';
      offlineNotice.textContent = workspaceProductsFromCache ? copy.cache(date) : '';
    }
    await refreshWorkspaceProductProjection(row);
  } catch {
    let encryptedDataLocked = false;
    if (!offlineDataKey) {
      try { encryptedDataLocked = Boolean((await readRawOutbox(storeInfo.slug)).encryptedPayload); } catch { /* report storage failure below */ }
    }
    panel.hidden = false;
    statusNode.textContent = encryptedDataLocked
      ? 'الجلسة السحابية نشطة؛ العمليات المحلية المشفّرة مقفلة على هذا الجهاز ولم تُحذف.'
      : outboxCopy[outboxLocale()].unavailable;
    statusNode.dataset.state = encryptedDataLocked ? 'locked' : 'unavailable';
    if (localDataUnlockButton) localDataUnlockButton.hidden = !encryptedDataLocked;
    syncButton.hidden = true; discardButton.hidden = true; if (actionDiscardButton) actionDiscardButton.hidden = true;
    if (exportJsonButton) exportJsonButton.hidden = true;
    if (exportCsvButton) exportCsvButton.hidden = true;
    if (estimateNode) estimateNode.hidden = true;
  }
}
async function markQueuedActionAccepted(actionId, acceptedRevision) {
  await updateInvoiceOutbox(row => {
    const entry = (row.pendingActions || []).find(item => item.actionId === actionId);
    if (entry) { entry.state = 'accepted'; entry.acceptedRevision = acceptedRevision; entry.blocked = null; }
    return { value: true };
  });
}
async function finishQueuedAction(actionId) {
  await updateInvoiceOutbox(row => { row.pendingActions = (row.pendingActions || []).filter(entry => entry.actionId !== actionId); return { value: true }; });
}
async function blockQueuedAction(actionId, error) {
  await updateInvoiceOutbox(row => {
    const entry = (row.pendingActions || []).find(item => item.actionId === actionId);
    if (entry) { entry.state = 'blocked'; entry.blocked = error; }
    return { value: true };
  });
}
async function discardBlockedMerchantActions() {
  const row = await readInvoiceOutbox();
  const blocked = (row.pendingActions || []).filter(entry => entry.state === 'blocked');
  if (!blocked.length || !window.confirm(`توجد ${blocked.length} عملية محلية متعارضة. إزالة المتعارض وحجز العمليات اللاحقة للمراجعة؟ ستبقى بيانات الطابور محفوظة حتى تؤكد الإزالة.`)) return;
  const ordered = orderedOutboxOperations(row);
  const firstBlockedOrder = Math.min(...ordered.filter(item => item.kind === 'action' && item.state === 'blocked').map(item => item.order));
  await updateInvoiceOutbox(current => {
    current.pendingActions = (current.pendingActions || []).filter(entry => entry.state !== 'blocked');
    for (const entry of current.pendingActions) {
      const operation = ordered.find(item => item.kind === 'action' && item.actionId === entry.actionId);
      if (operation && operation.order > firstBlockedOrder) { entry.state = 'blocked'; entry.blocked = 'depends_on_removed_action_review_required'; }
    }
    return { value: true };
  });
  await loadOverview(); await mergePendingInvoiceRecords(); await updateInvoiceOutboxStatus();
}
async function syncInvoiceOutbox() {
  if (invoiceOutboxSyncPromise) return invoiceOutboxSyncPromise;
  invoiceOutboxSyncPromise = (async () => {
    if (!storeInfo?.slug || !csrfToken || !navigator.onLine) return { state: 'waiting' };
    let conflicts = 0;
    const committed = [];
    while (navigator.onLine) {
      const queued = await readInvoiceOutbox();
      const ordered = orderedOutboxOperations(queued);
      if (queued.activeBatch?.acceptedRevision != null) {
        if (!await loadOverview()) return { state: 'waiting', committed };
        const removed = await finishOutboxBatch(queued.activeBatch);
        committed.push(...(removed || []));
        if (posPendingReceipt && removed?.includes(posPendingReceipt.invoiceId)) markPosReceiptSynced(posPendingReceipt.invoiceId);
        continue;
      }
      if (!queued.activeBatch && !ordered.length) break;
      if (!queued.activeBatch && ordered[0]?.kind === 'action') {
        const entry = ordered[0];
        if (entry.state === 'blocked') return { state: 'blocked', error: entry.blocked, committed };
        if (entry.state === 'accepted') {
          if (!await loadOverview()) return { state: 'waiting', committed };
          await finishQueuedAction(entry.actionId); committed.push(entry.actionId); continue;
        }
        if (!Number.isSafeInteger(workspaceRevision)) await refreshWorkspaceRevision();
        let response, result;
        try {
          response = await request('/api/merchant/agent/action', { method: 'POST', body: {
            actionId: entry.actionId, baseRevision: entry.expectedRevision ?? workspaceRevision, action: entry.action,
          } });
          result = await response.json();
        } catch { return { state: 'waiting', committed }; }
        if (response.status === 401) { showLogin('انتهت الجلسة. سجّل الدخول لمزامنة العمليات المحفوظة على هذا الجهاز.'); return { state: 'needs_auth', committed }; }
        if (response.ok) {
          workspaceRevision = Number.isSafeInteger(Number(result.revision)) ? Number(result.revision) : workspaceRevision + 1;
          await markQueuedActionAccepted(entry.actionId, workspaceRevision);
          continue;
        }
        if (response.status === 503 || response.status >= 500) return { state: 'waiting', error: result.error || 'server_unavailable', committed };
        if (result.error === 'revision_conflict') {
          try { await refreshWorkspaceRevision(); } catch { /* keep cached revision and mark this entry for review */ }
        }
        const blockedError = result.error || `http_${response.status}`;
        await blockQueuedAction(entry.actionId, blockedError);
        await updateInvoiceOutboxStatus();
        return { state: 'blocked', error: blockedError, committed };
      }
      if (!queued.activeBatch && !Number.isSafeInteger(workspaceRevision)) await refreshWorkspaceRevision();
      const batch = await createOrReadOutboxBatch();
      if (!batch) break;
      if (batch.blocked) return { state: 'blocked', error: batch.blocked, committed };
      let response, result;
      try {
        response = await request('/api/merchant/invoices/batch', { method: 'POST', body: batch.body });
        result = await response.json();
      } catch { return { state: 'waiting', committed }; }
      if (response.status === 401) { showLogin('انتهت الجلسة. سجّل الدخول لمزامنة الفواتير المحفوظة على هذا الجهاز.'); return { state: 'needs_auth', committed }; }
      if (response.ok) {
        workspaceRevision = result.revision != null && Number.isSafeInteger(Number(result.revision))
          ? Number(result.revision) : await refreshWorkspaceRevision();
        await finishOutboxBatch(batch, { acceptedRevision: workspaceRevision });
        continue;
      }
      if (response.status === 409 && result.error === 'revision_conflict') {
        workspaceRevision = result.revision != null && Number.isSafeInteger(Number(result.revision))
          ? Number(result.revision) : await refreshWorkspaceRevision();
        await finishOutboxBatch(batch, { requeue: true, rebaseRevision: workspaceRevision });
        conflicts += 1;
        if (conflicts >= 3) return { state: 'waiting', committed };
        continue;
      }
      if (response.status === 503 || response.status >= 500) return { state: 'waiting', error: result.error || 'server_unavailable', committed };
      const blockedError = result.error || `http_${response.status}`;
      await finishOutboxBatch(batch, { blocked: blockedError });
      if (posPendingReceipt && batch.invoiceIds.includes(posPendingReceipt.invoiceId)) setPosReceiptSyncState(true, true);
      return { state: 'blocked', error: blockedError, committed };
    }
    return { state: 'synced', committed };
  })().catch(() => ({ state: 'waiting', error: 'local_or_network_error' })).finally(() => {
    invoiceOutboxSyncPromise = null;
    void updateInvoiceOutboxStatus();
  });
  return invoiceOutboxSyncPromise;
}
function setAgentUsage(usage) {
  if (!usage || !Number.isFinite(usage.used) || !Number.isFinite(usage.limit)) return;
  const used = Math.max(0, Math.min(usage.limit, usage.used));
  const remaining = Number.isFinite(usage.remaining) ? Math.max(0, usage.remaining) : Math.max(0, usage.limit - used);
  const percent = usage.limit > 0 ? Math.round((used / usage.limit) * 100) : 0;
  const resetTime = usage.resetsAt
    ? new Intl.DateTimeFormat(dashboardLocale(), { hour: '2-digit', minute: '2-digit' }).format(new Date(usage.resetsAt))
    : 'منتصف الليل';
  $('#agentQuota').textContent = `${used} من ${usage.limit} رسالة اليوم · يتجدد ${resetTime}`;
  $('#agentQuotaCount').textContent = `${remaining} متبقية`;
  const meter = $('.agent-quota-track');
  const bar = $('#agentQuotaBar');
  meter.setAttribute('aria-valuemax', String(usage.limit));
  meter.setAttribute('aria-valuenow', String(used));
  bar.style.width = `${percent}%`;
  bar.classList.toggle('is-warning', percent >= 70 && percent < 90);
  bar.classList.toggle('is-high', percent >= 90);
  meter.classList.toggle('exhausted', remaining === 0);
}
function dailyLimitMessage(usage) {
  setAgentUsage(usage);
  return `بلغت الحد اليومي للمساعد (${usage?.limit || 250} رسالة). يمكنك المحاولة بعد التجديد اليومي.`;
}
function conversationSnapshot() {
  return agentHistory.slice(-6).map(({ role, content }) => ({ role, content: [...content].slice(-350).join('') }));
}
function encodeConversationHeader() {
  const bytes = new TextEncoder().encode(JSON.stringify(conversationSnapshot()));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}
function rememberTurn(userText, assistantText) {
  if (userText) agentHistory.push({ role: 'user', content: userText });
  if (assistantText) agentHistory.push({ role: 'assistant', content: assistantText });
  agentHistory = agentHistory.slice(-6);
}
function showApp(data) {
  setStore(data);
  $('#localUnlockCancelButton').hidden = true;
  $('#authScreen').hidden = true;
  $('#merchantApp').hidden = false;
  $('#footerYear').textContent = String(new Date().getFullYear());
}
function showPaymentGate(payload) {
  clearTimeout(accessTimer);
  storeInfo = payload.store;
  $('#authScreen').hidden = true;
  $('#merchantApp').hidden = true;
  $('#paymentGate').hidden = false;
  const pending = payload.store.status === 'payment_pending';
  $('#paymentGateCopy').textContent = pending
    ? 'تم تسجيل إشعار الدفع. ستبقى لوحة نشاطك وكل بياناتها مقفلة حتى نتحقق من وصول الدفع ونفعّل الاشتراك يدوياً.'
    : 'انتهت فترة الوصول. تم قفل لوحة نشاطك وبياناتها بالكامل حتى نتأكد من الدفع ونفعّل الاشتراك يدوياً.';
  $('#paymentPendingStatus').hidden = !pending;
  $('#paymentSentButton').hidden = pending;
  const end = payload.access.endsAt ? new Date(payload.access.endsAt) : null;
  $('#accessEndedAt').textContent = end ? `انتهى الوصول في ${new Intl.DateTimeFormat(dashboardLocale(), { dateStyle: 'medium' }).format(end)}` : '';
  const message = `مرحباً، أريد دفع/تجديد اشتراك سير لمدة 30 يوماً. النشاط: ${payload.store.displayName}، الرابط: ${payload.store.slug}.`;
  $('#whatsappPaymentLink').href = `https://wa.me/213777845635?text=${encodeURIComponent(message)}`;
}
function scheduleAccessCheck(endsAt) {
  clearTimeout(accessTimer);
  const delay = Date.parse(endsAt || '') - Date.now() + 500;
  if (!Number.isFinite(delay)) return;
  accessTimer = setTimeout(() => { void restoreSession(); }, Math.max(0, Math.min(delay, 2_147_000_000)));
}
async function restoreSession(cloudPassword = '') {
  const passwordLogin = Boolean(cloudPassword);
  if (!pageSlug || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u.test(pageSlug)) return showLogin('رابط مساحة النشاط غير صالح.');
  try {
    const storedAuth = (await readOfflineRecord(pageSlug).catch(() => ({ auth: null }))).auth;
    if (storedAuth?.disabled && !explicitLoginPending) return showLogin('تم تسجيل الخروج على هذا الجهاز. سجّل الدخول بكلمة المرور للمتابعة؛ ستبقى بياناتك المحلية محفوظة.');
  } catch { /* continue to cloud session verification */ }
  try {
    const response = await request('/api/merchant/session');
    const payload = await response.json();
    if (response.status >= 500) throw new Error('session_service_unavailable');
    if (response.status === 401 || response.status === 403) return showLogin('يلزم اتصال سحابي صالح لتأكيد الجلسة؛ لا يمكن تجاوز رفض الخادم.');
    if (!response.ok || payload.authenticated !== true) return showLogin();
    if (payload.store.slug !== pageSlug) return showLogin('هذه الجلسة تخص مساحة نشاط أخرى. سجّل الدخول من رابطها الخاص.');
    csrfToken = payload.csrfToken;
    setAgentUsage(payload.aiUsage);
    if (!payload.access?.allowed) return showPaymentGate(payload);
    $('#paymentGate').hidden = true;
    explicitLoginPending = false;
    const localAuth = (await readOfflineRecord(pageSlug).catch(() => ({ auth: null }))).auth;
    // A valid cloud cookie is sufficient to restore the online workspace. Never
    // send a returning merchant back through login just because the device-local
    // encryption key is intentionally not persisted across page loads.
    if (passwordLogin) {
      try { await initializeOfflineEncryption(payload.store.slug, cloudPassword); }
      catch { offlineDataKey = null; }
    }
    const localDataLocked = Boolean(localAuth?.salt && !offlineDataKey);
    if (localAuth?.locked && passwordLogin && offlineDataKey) await setOfflineLocked(false);
    offlineMode = false; $('#offlineSessionBanner').hidden = true;
    showApp(payload.store);
    scheduleAccessCheck(payload.access.endsAt);
    const overviewLoaded = await loadOverview();
    if (!overviewLoaded && passwordLogin && !offlineDataKey) toast('تعذّر فتح التخزين المحلي المشفر؛ يمكنك المتابعة عبر الإنترنت.', true);
    if (localDataLocked) {
      toast('تم استئناف الجلسة السحابية. العمليات المحلية المشفّرة بقيت مقفلة على هذا الجهاز.', true);
      return;
    }
    await syncInvoiceOutbox();
  } catch (error) {
    if (navigator.onLine) {
      const message = error?.message === 'session_service_unavailable'
        ? 'خادم سير ردّ بخطأ أثناء تأكيد الجلسة. أعد المحاولة أو سجّل الدخول بكلمة مرور الحساب؛ لم نعتبر اتصال جهازك منقطعاً.'
        : 'تعذّر الوصول إلى خادم سير رغم أن جهازك يظهر متصلاً. أعد المحاولة أو سجّل الدخول عبر الإنترنت؛ لم نعتبر اتصال جهازك منقطعاً.';
      await showCloudUnavailable(message);
      return;
    }
    try {
      if (await hydrateOfflineWorkspace()) {
        if (offlineMode) toast('تعذّر التحقق السحابي؛ فُتحت النسخة المحلية المحدودة.');
        return;
      }
    } catch { /* show regular login state */ }
    showLogin('لا يوجد اتصال بالخادم ولا توجد نسخة محلية صالحة؛ اتصل بالإنترنت لتسجيل الدخول أو تجديد التحقق.');
  }
}
function formatQuantity(value) {
  return new Intl.NumberFormat(dashboardLocale(), { maximumFractionDigits: 0 }).format(Number(value) || 0);
}
function productUnitLabel(value) {
  const code = String(value || '').trim();
  const key = code.toLowerCase();
  const aliases = {
    unit: 'unit', units: 'unit', each: 'piece', piece: 'piece', pieces: 'piece', pc: 'piece', pcs: 'piece', pce: 'piece',
    kg: 'kg', kilogram: 'kg', kilograms: 'kg', g: 'g', gram: 'g', grams: 'g',
    l: 'liter', liter: 'liter', litre: 'liter', ml: 'milliliter', milliliter: 'milliliter', millilitre: 'milliliter',
    m: 'meter', meter: 'meter', metre: 'meter', cm: 'centimeter', centimeter: 'centimeter', centimetre: 'centimeter',
    box: 'box', boxes: 'box', carton: 'carton', pack: 'pack', package: 'pack', pair: 'pair', dozen: 'dozen',
  };
  const labels = {
    unit: ['وحدة', 'unit', 'unité'], piece: ['قطعة', 'piece', 'pièce'], kg: ['كغ', 'kg', 'kg'], g: ['غ', 'g', 'g'],
    liter: ['لتر', 'L', 'L'], milliliter: ['مل', 'ml', 'ml'], meter: ['متر', 'm', 'm'], centimeter: ['سم', 'cm', 'cm'],
    box: ['صندوق', 'box', 'boîte'], carton: ['كرتون', 'carton', 'carton'], pack: ['عبوة', 'pack', 'lot'], pair: ['زوج', 'pair', 'paire'], dozen: ['دزينة', 'dozen', 'douzaine'],
  };
  const locale = window.MerchantI18n?.locale || 'ar';
  const label = labels[aliases[key]];
  if (label) return label[{ ar: 0, en: 1, fr: 2 }[locale] ?? 0];
  if (!code) return locale === 'en' ? 'unit' : locale === 'fr' ? 'unité' : 'وحدة';
  return /\p{Script=Arabic}/u.test(code) ? code : locale === 'en' ? 'unit' : locale === 'fr' ? 'unité' : 'وحدة';
}
function stockQuantityCell(product, showUnit = true) {
  const cell = document.createElement('td'); cell.className = 'stock-quantity-cell';
  const amount = document.createElement('strong'); amount.className = 'stock-quantity-value';
  amount.textContent = `${product.stock_estimated ? '≈ ' : ''}${formatQuantity(product.stock_on_hand)}`;
  if (product.stock_estimated) cell.title = 'رصيد تقديري يشمل فواتير محلية بانتظار المزامنة';
  cell.append(amount);
  if (product.stock_estimated) {
    const estimate = document.createElement('small'); estimate.className = 'stock-estimate-tag';
    estimate.textContent = 'تقديري'; cell.append(estimate);
  }
  if (showUnit) {
    const unit = document.createElement('small'); unit.className = 'stock-quantity-unit';
    unit.textContent = productUnitLabel(product.unit_code);
    cell.append(unit);
  }
  return cell;
}
function productRow(product) {
  const row = document.createElement('div');
  row.className = 'product-row';
  const identity = document.createElement('span'); identity.className = 'product-name';
  const name = document.createElement('b'); name.textContent = product.name;
  const sku = document.createElement('small'); sku.textContent = product.sku || 'بدون معرّف';
  identity.append(name, sku);
  if (product.pending_edit) { const pending = document.createElement('small'); pending.className = 'stock-estimate-tag'; pending.textContent = 'تعديل محلي · بانتظار المزامنة'; identity.append(pending); }
  const stock = document.createElement('span'); stock.className = `stock-pill${product.stock_on_hand <= 5 ? ' low' : ''}${product.stock_estimated ? ' is-estimated' : ''}`; stock.textContent = `${product.stock_estimated ? '≈ ' : ''}${formatQuantity(product.stock_on_hand)} ${productUnitLabel(product.unit_code)}${product.stock_estimated ? ' · تقديري' : ''}`;
  const price = document.createElement('span'); price.className = 'product-price';
  const priceLabel = document.createElement('small'); priceLabel.textContent = 'سعر البيع';
  const priceValue = document.createElement('b'); priceValue.textContent = money(product.retail_price_minor, product.currency);
  price.append(priceLabel, priceValue);
  row.append(identity, stock, price);
  return row;
}
function money(minor, currency = 'DZD') {
  return new Intl.NumberFormat(dashboardLocale(), { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 2 }).format((Number(minor) || 0) / 100);
}
function operationItemsCell(record) {
  const cell = document.createElement('td'); cell.className = 'operation-items-cell';
  const list = document.createElement('ul'); list.className = 'operation-item-list';
  const items = Array.isArray(record.items) ? record.items : [];
  for (const item of items) {
    const line = document.createElement('li'); line.className = 'operation-item-line';
    const name = document.createElement('span'); name.className = 'operation-item-name'; name.textContent = item.name || 'منتج';
    const quantity = document.createElement('b'); quantity.className = 'operation-item-quantity';
    quantity.textContent = `× ${new Intl.NumberFormat(dashboardLocale()).format(Number(item.quantity) || 0)}`;
    line.append(name, quantity); list.append(line);
  }
  if (!items.length) { const empty = document.createElement('span'); empty.textContent = '—'; list.append(empty); }
  cell.append(list);
  return cell;
}
function operationTimeCell(value) {
  const cell = document.createElement('td'); cell.className = 'operation-time-cell';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) { cell.textContent = '—'; return cell; }
  const time = document.createElement('time'); time.dateTime = date.toISOString();
  time.textContent = new Intl.DateTimeFormat(dashboardLocale(), {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).format(date);
  cell.append(time);
  return cell;
}
function createInventoryActionButtons(record) {
  const edit = document.createElement('button'); edit.className = 'row-action'; edit.type = 'button'; edit.textContent = 'تعديل';
  edit.addEventListener('click', () => openActionDialog({ type: 'update_product', productId: record.product_id,
    name: record.name, description: record.description || '', sku: record.sku || '', unitCode: record.unit_code || 'unit',
    retailPriceMinor: record.retail_price_minor, wholesalePriceMinor: record.wholesale_price_minor,
    costPriceMinor: record.cost_price_minor }));
  const adjust = document.createElement('button'); adjust.className = 'row-action'; adjust.type = 'button'; adjust.textContent = 'تعديل المخزون';
  adjust.addEventListener('click', () => openActionDialog({ type: 'adjust_stock', productId: record.product_id, delta: 0, note: '' }));
  const archive = document.createElement('button'); archive.className = 'row-action'; archive.type = 'button'; archive.textContent = 'أرشفة';
  archive.addEventListener('click', () => openActionDialog({ type: 'archive_product', productId: record.product_id }));
  return [edit, adjust, archive];
}
function createInventoryCard(record) {
  const card = document.createElement('article'); card.className = 'inventory-card';
  const head = document.createElement('div'); head.className = 'inventory-card-head';
  const identity = document.createElement('div'); identity.className = 'inventory-card-name';
  const name = document.createElement('strong'); name.textContent = record.name;
  const sku = document.createElement('small'); sku.textContent = record.sku ? `المعرّف: ${record.sku}` : 'بدون معرّف';
  identity.append(name, sku);
  const stock = document.createElement('span'); stock.className = `stock-pill${Number(record.stock_on_hand) <= 5 ? ' low' : ''}${record.stock_estimated ? ' is-estimated' : ''}`;
  stock.textContent = `${record.stock_estimated ? '≈ ' : ''}${formatQuantity(record.stock_on_hand)} ${productUnitLabel(record.unit_code)}${record.stock_estimated ? ' · تقديري' : ''}`;
  head.append(identity, stock);
  const price = document.createElement('div'); price.className = 'inventory-card-price';
  const priceLabel = document.createElement('span'); priceLabel.textContent = 'سعر البيع';
  const priceValue = document.createElement('strong'); priceValue.textContent = money(record.retail_price_minor, record.currency);
  price.append(priceLabel, priceValue);
  const details = document.createElement('details'); details.className = 'inventory-card-details';
  const summary = document.createElement('summary'); summary.textContent = 'التكلفة والربح والتفاصيل';
  const facts = document.createElement('div'); facts.className = 'inventory-card-facts';
  const addFact = (label, value) => {
    const fact = document.createElement('div'); fact.className = 'inventory-card-fact';
    const key = document.createElement('small'); key.textContent = label;
    const content = document.createElement('b'); content.textContent = value;
    fact.append(key, content); facts.append(fact);
  };
  const unitCost = record.cost_price_minor == null ? null : Number(record.cost_price_minor);
  addFact('تكلفة الشراء', unitCost == null ? 'غير مسجلة' : money(unitCost, record.currency));
  addFact('ربح الوحدة المتوقع', unitCost == null ? 'سجّل التكلفة أولًا' : money(Number(record.retail_price_minor || 0) - unitCost, record.currency));
  addFact('سعر الجملة', record.wholesale_price_minor == null ? 'غير محدد' : money(record.wholesale_price_minor, record.currency));
  addFact('الوحدة', productUnitLabel(record.unit_code));
  if (record.description) addFact('الوصف', record.description);
  details.append(summary, facts);
  const actions = document.createElement('div'); actions.className = 'inventory-card-actions';
  actions.append(...createInventoryActionButtons(record));
  card.append(head, price, details, actions);
  return card;
}
function createTableRow(table, record) {
  const row = document.createElement('tr');
  const addTextCell = value => { const cell = document.createElement('td'); cell.textContent = value; row.append(cell); };
  if (table === 'inventory') {
    for (const value of [record.name, record.description || '—', record.sku || '—', productUnitLabel(record.unit_code)]) addTextCell(value);
    row.append(stockQuantityCell(record));
    for (const value of [money(record.retail_price_minor, record.currency), money(record.wholesale_price_minor, record.currency),
      record.cost_price_minor == null ? '—' : money(record.cost_price_minor, record.currency)]) addTextCell(value);
    const status = document.createElement('td'); status.innerHTML = record.pending_edit ? '<span class="status-dot">تعديل محلي · بانتظار المزامنة</span>' : '<span class="status-dot">نشط</span>'; row.append(status);
    const actions = document.createElement('td');
    actions.append(...createInventoryActionButtons(record)); row.append(actions);
  } else if (table === 'sales') {
    addTextCell(record.localPending ? 'بعد المزامنة' : record.invoice_number || '—');
    row.append(operationItemsCell(record));
    addTextCell(record.localPending ? 'محفوظة محلياً · تنتظر المزامنة' : record.localPendingVoid ? 'الإلغاء محفوظ محلياً · ينتظر المزامنة' : record.status === 'completed' ? 'مكتملة' : 'ملغاة');
    addTextCell(money(record.total_minor, record.currency));
    row.append(operationTimeCell(record.occurred_at));
    const actionCell = document.createElement('td');
    if (record.status === 'completed') {
      const cancel = document.createElement('button'); cancel.className = 'row-action'; cancel.type = 'button'; cancel.textContent = 'إلغاء';
      cancel.addEventListener('click', () => openActionDialog({ type: 'void_sale', recordId: record.sale_id }));
      actionCell.append(cancel);
    } else actionCell.textContent = '—';
    row.append(actionCell);
  } else if (table === 'purchases') {
    addTextCell(record.localPending ? 'بعد المزامنة' : record.invoice_number || '—'); addTextCell(record.supplier_name || '—');
    row.append(operationItemsCell(record));
    addTextCell(record.localPending ? 'محفوظة محلياً · تنتظر المزامنة' : record.localPendingVoid ? 'الإلغاء محفوظ محلياً · ينتظر المزامنة' : record.status === 'received' ? 'مستلمة' : 'ملغاة');
    addTextCell(money(record.total_minor, record.currency));
    row.append(operationTimeCell(record.occurred_at));
    const action = document.createElement('td');
    if (record.status === 'received') {
      const cancel = document.createElement('button'); cancel.className = 'row-action'; cancel.type = 'button'; cancel.textContent = 'إلغاء';
      cancel.addEventListener('click', () => openActionDialog({ type: 'void_purchase', recordId: record.purchase_id })); action.append(cancel);
    } else action.textContent = '—';
    row.append(action);
  } else {
    addTextCell(record.name); row.append(stockQuantityCell(record));
    addTextCell(money(record.cost_price_minor ?? 0, record.currency));
    addTextCell(record.stock_on_hand <= 5 ? 'منخفض' : 'متوفر');
  }
  return row;
}
function renderTablePage(table) {
  const records = tableRecords[table];
  const pages = Math.max(1, Math.ceil(records.length / tablePageSize));
  tablePages[table] = Math.min(tablePages[table], pages - 1);
  const start = tablePages[table] * tablePageSize;
  const bodyIds = { inventory: 'inventoryRows', sales: 'salesRows', purchases: 'purchaseRows', stock: 'purchaseStockRows' };
  const tableBody = document.getElementById(bodyIds[table]);
  const pageRecords = records.slice(start, start + tablePageSize);
  tableBody.replaceChildren(...pageRecords.map(record => createTableRow(table, record)));
  if (table === 'inventory') {
    const cards = document.getElementById('inventoryCards');
    cards?.replaceChildren(...pageRecords.map(createInventoryCard));
  }
  const pager = document.getElementById(`${table}Pager`);
  pager.hidden = pages <= 1;
  const locale = window.MerchantI18n?.locale || 'ar';
  const labels = locale === 'en'
    ? [`Page ${tablePages[table] + 1} of ${pages} · ${records.length} records`, 'Previous', 'Next']
    : locale === 'fr'
      ? [`Page ${tablePages[table] + 1} sur ${pages} · ${records.length} opérations`, 'Précédent', 'Suivant']
      : [`صفحة ${tablePages[table] + 1} من ${pages} · ${records.length} سجل`, 'السابق', 'التالي'];
  pager.querySelector('.record-page-status').textContent = labels[0];
  pager.querySelector('[data-page-direction="previous"]').textContent = labels[1];
  pager.querySelector('[data-page-direction="next"]').textContent = labels[2];
  pager.querySelector('[data-page-direction="previous"]').disabled = tablePages[table] === 0;
  pager.querySelector('[data-page-direction="next"]').disabled = tablePages[table] >= pages - 1;
}
let selectedAnalyticsRange = 'week';
let analyticsReport = null;
let analyticsRequestSequence = 0;
function localDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const part = key => parts.find(value => value.type === key)?.value || '00';
  return `${part('year')}-${part('month')}-${part('day')}`;
}
function shiftDateKey(key, amount) {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + amount)).toISOString().slice(0, 10);
}
function analyticsBuckets(range, pointMap) {
  const todayKey = localDateKey();
  const todayParts = todayKey.split('-').map(Number);
  let currentKeys = [], previousKeys = [], labels = [], tickIndices = [];
  if (range === 'day') {
    const yesterday = shiftDateKey(todayKey, -1);
    const timeParts = new Intl.DateTimeFormat('en-CA', { hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
    const lastHour = Number(timeParts.find(value => value.type === 'hour')?.value || 0);
    const hoursElapsed = lastHour + 1;
    currentKeys = Array.from({ length: hoursElapsed }, (_, hour) => `${todayKey} ${String(hour).padStart(2, '0')}`);
    previousKeys = Array.from({ length: hoursElapsed }, (_, hour) => `${yesterday} ${String(hour).padStart(2, '0')}`);
    labels = Array.from({ length: hoursElapsed }, (_, hour) => String(hour).padStart(2, '0'));
    const step = Math.max(1, Math.ceil(hoursElapsed / 6));
    tickIndices = Array.from(new Set([0, ...Array.from({ length: Math.ceil(hoursElapsed / step) }, (_, index) => index * step), hoursElapsed - 1]));
  } else if (range === 'week') {
    currentKeys = Array.from({ length: 7 }, (_, index) => shiftDateKey(todayKey, index - 6));
    previousKeys = Array.from({ length: 7 }, (_, index) => shiftDateKey(todayKey, index - 13));
    labels = currentKeys.map(key => {
      const date = new Date(`${key}T12:00:00Z`);
      return new Intl.DateTimeFormat(dashboardLocale(), { weekday: 'short', day: 'numeric', timeZone: 'UTC' }).format(date);
    });
    tickIndices = [0, 1, 2, 3, 4, 5, 6];
  } else if (range === 'month') {
    const currentYear = todayParts[0], currentMonth = todayParts[1];
    const previousStart = new Date(Date.UTC(currentYear, currentMonth - 2, 1));
    const previousYear = previousStart.getUTCFullYear(), previousMonth = previousStart.getUTCMonth() + 1;
    const daysPreviousMonth = new Date(Date.UTC(previousYear, previousMonth, 0)).getUTCDate();
    const daysElapsed = todayParts[2];
    currentKeys = Array.from({ length: daysElapsed }, (_, index) => `${currentYear}-${String(currentMonth).padStart(2, '0')}-${String(index + 1).padStart(2, '0')}`);
    previousKeys = Array.from({ length: daysElapsed }, (_, index) => index + 1 <= daysPreviousMonth
      ? `${previousYear}-${String(previousMonth).padStart(2, '0')}-${String(index + 1).padStart(2, '0')}` : null);
    labels = Array.from({ length: daysElapsed }, (_, index) => String(index + 1));
    tickIndices = Array.from(new Set([0, 4, 9, 14, 19, 24, 29].filter(index => index < daysElapsed)));
  } else {
    const currentYear = todayParts[0], previousYear = currentYear - 1;
    const current = Array(12).fill(0), previous = Array(12).fill(0);
    const currentProfit = Array(12).fill(0), previousProfit = Array(12).fill(0);
    const today = Date.UTC(todayParts[0], todayParts[1] - 1, todayParts[2]);
    const firstDay = Date.UTC(currentYear, 0, 1);
    const daysElapsed = Math.floor((today - firstDay) / 86400000) + 1;
    for (let offset = 0; offset < daysElapsed; offset += 1) {
      const currentDate = new Date(firstDay + offset * 86400000);
      const month = currentDate.getUTCMonth();
      const currentKey = currentDate.toISOString().slice(0, 10);
      current[month] += Number(pointMap.get(currentKey)?.total_minor || 0);
      currentProfit[month] += Number(pointMap.get(currentKey)?.profit_minor || 0);
      const previousDate = new Date(Date.UTC(previousYear, month, currentDate.getUTCDate()));
      if (previousDate.getUTCMonth() === month && previousDate.getUTCDate() === currentDate.getUTCDate()) {
        const previousKey = previousDate.toISOString().slice(0, 10);
        previous[month] += Number(pointMap.get(previousKey)?.total_minor || 0);
        previousProfit[month] += Number(pointMap.get(previousKey)?.profit_minor || 0);
      }
    }
    labels = Array.from({ length: 12 }, (_, index) => new Intl.DateTimeFormat(dashboardLocale(), { month: 'short', timeZone: 'UTC' })
      .format(new Date(Date.UTC(currentYear, index, 15))));
    tickIndices = [0, 2, 4, 6, 8, 10];
    return { current, previous, currentProfit, previousProfit, labels, tickIndices };
  }
  const values = (keys, field) => keys.map(key => Number(pointMap.get(key)?.[field] || 0));
  return {
    current: values(currentKeys, 'total_minor'), previous: values(previousKeys, 'total_minor'),
    currentProfit: values(currentKeys, 'profit_minor'), previousProfit: values(previousKeys, 'profit_minor'),
    labels, tickIndices,
  };
}
function drawMerchantChart(report = analyticsReport) {
  const canvas = $('#merchantSalesChart');
  if (!canvas || !report) return;
  const points = new Map((report.points || []).map(point => [point.period_key, point]));
  const series = analyticsBuckets(report.range || selectedAnalyticsRange, points);
  const currentTotal = series.current.reduce((sum, value) => sum + value, 0);
  const previousTotal = series.previous.reduce((sum, value) => sum + value, 0);
  const currentProfit = series.currentProfit.reduce((sum, value) => sum + value, 0);
  const previousProfit = series.previousProfit.reduce((sum, value) => sum + value, 0);
  $('#analyticsCurrentTotal').textContent = money(currentTotal);
  $('#analyticsPreviousTotal').textContent = money(previousTotal);
  $('#analyticsCurrentProfit').textContent = money(currentProfit);
  $('#analyticsPreviousProfit').textContent = money(previousProfit);
  const difference = previousTotal ? ((currentTotal - previousTotal) / previousTotal) * 100 : null;
  $('#analyticsDelta').textContent = difference == null ? (currentTotal ? '—' : '0%')
    : `${difference > 0 ? '+' : ''}${new Intl.NumberFormat(dashboardLocale(), { maximumFractionDigits: 1 }).format(difference)}%`;
  const hasData = currentTotal > 0 || previousTotal > 0;
  $('#analyticsChartEmpty').hidden = hasData;
  canvas.hidden = false;
  if (!series.labels.length) return;
  const bounds = canvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(bounds.width * ratio));
  canvas.height = Math.max(1, Math.round(bounds.height * ratio));
  const context = canvas.getContext('2d');
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  const width = bounds.width, height = bounds.height;
  const left = 54, right = 14, top = 18, bottom = 34;
  const plotWidth = Math.max(1, width - left - right), plotHeight = Math.max(1, height - top - bottom);
  const maxValue = Math.max(1, ...series.current, ...series.previous, ...series.currentProfit, ...series.previousProfit);
  context.clearRect(0, 0, width, height);
  context.font = '10px IBMPlexLatin, IBMPlexArabic, sans-serif';
  context.textBaseline = 'middle';
  for (let index = 0; index <= 4; index += 1) {
    const value = maxValue * (4 - index) / 4;
    const y = top + plotHeight * index / 4;
    context.beginPath(); context.moveTo(left, y); context.lineTo(width - right, y);
    context.strokeStyle = '#ece8e3'; context.lineWidth = 1; context.stroke();
    context.fillStyle = '#928980'; context.textAlign = 'right';
    context.fillText(new Intl.NumberFormat(dashboardLocale(), { notation: 'compact', maximumFractionDigits: 1 }).format(value / 100), left - 8, y);
  }
  const xAt = index => left + plotWidth * index / Math.max(1, series.labels.length - 1);
  const yAt = value => top + plotHeight * (1 - value / maxValue);
  const drawLine = (values, color, dashed = false) => {
    const coords = values.map((value, index) => ({ x: xAt(index), y: yAt(value) }));
    if (!coords.length) return;
    context.beginPath(); context.moveTo(coords[0].x, coords[0].y);
    for (let index = 1; index < coords.length; index += 1) {
      const previous = coords[index - 1], current = coords[index];
      const middleX = (previous.x + current.x) / 2;
      context.quadraticCurveTo(previous.x, previous.y, middleX, (previous.y + current.y) / 2);
      if (index === coords.length - 1) context.lineTo(current.x, current.y);
    }
    context.strokeStyle = color; context.lineWidth = dashed ? 1.8 : 2.6; context.lineJoin = 'round'; context.lineCap = 'round';
    context.setLineDash(dashed ? [5, 4] : []); context.stroke(); context.setLineDash([]);
    for (const point of coords) {
      context.beginPath(); context.arc(point.x, point.y, 3.2, 0, Math.PI * 2);
      context.fillStyle = '#fff'; context.fill(); context.lineWidth = 2; context.strokeStyle = color; context.stroke();
    }
  };
  drawLine(series.previous, '#71a99b', true);
  drawLine(series.previousProfit, '#e9a77f', true);
  drawLine(series.currentProfit, '#d7652f');
  drawLine(series.current, '#16745d');
  context.fillStyle = '#817970'; context.textAlign = 'center'; context.textBaseline = 'alphabetic';
  for (const index of series.tickIndices) {
    const label = series.labels[index];
    if (label != null) context.fillText(label, xAt(index), height - 8);
  }
}
async function loadAnalyticsRange(range = selectedAnalyticsRange) {
  selectedAnalyticsRange = range;
  const sequence = ++analyticsRequestSequence;
  for (const button of document.querySelectorAll('[data-analytics-range]')) {
    const selected = button.dataset.analyticsRange === range;
    button.setAttribute('aria-pressed', String(selected));
    button.classList.toggle('active', selected);
  }
  $('#analyticsChartLoading').hidden = false;
  $('#analyticsChartEmpty').hidden = true;
  $('#merchantSalesChart').hidden = true;
  try {
    const response = await request(`/api/merchant/analytics?range=${encodeURIComponent(range)}`);
    if (!response.ok) throw new Error('analytics');
    const report = await response.json();
    if (sequence !== analyticsRequestSequence) return;
    analyticsReport = report;
    try { await updateInvoiceOutbox(row => { const workspace = row.cachedWorkspace || {}; workspace.analytics = workspace.analytics || {}; workspace.analytics[range] = report; row.cachedWorkspace = workspace; return { value: true }; }); } catch { /* report remains available for this view */ }
    $('#analyticsChartLoading').hidden = true;
    drawMerchantChart(report);
  } catch {
    if (sequence !== analyticsRequestSequence) return;
    try {
      const { snapshot } = await readOfflineRecord(pageSlug);
      const cached = snapshot?.analytics?.[range];
      if (cached) { analyticsReport = cached; $('#analyticsChartLoading').hidden = true; drawMerchantChart(cached); return; }
    } catch { /* show unavailable state below */ }
    $('#analyticsChartLoading').hidden = true;
    $('#analyticsChartEmpty').textContent = offlineMode ? 'لا توجد نسخة محلية محفوظة لهذه الفترة؛ التقارير تحتاج اتصالاً لتحديثها.' : (window.MerchantI18n?.t('تعذّر تحميل بيانات هذه الفترة.') || 'تعذّر تحميل بيانات هذه الفترة.');
    $('#analyticsChartEmpty').hidden = false;
    $('#merchantSalesChart').hidden = true;
  }
}
function posProductPrice(product, mode = posSaleMode) {
  if (!product) return null;
  const value = mode === 'wholesale' ? product.wholesale_price_minor : product.retail_price_minor;
  return value == null || !Number.isFinite(Number(value)) ? null : Number(value);
}
function formatPosDate(date = new Date()) {
  return new Intl.DateTimeFormat(dashboardLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
function renderPosProductGrid() {
  const grid = $('#posProductGrid');
  if (!grid) return;
  grid.replaceChildren();
  $('#posCatalogCount').textContent = `${workspaceProducts.length} منتج`;
  for (const product of workspaceProducts) {
    const stock = Number(product.stock_on_hand || 0);
    const price = posProductPrice(product);
    const card = document.createElement('article');
    card.className = 'pos-product-card';
    const top = document.createElement('div'); top.className = 'pos-product-card-top';
    const icon = document.createElement('span'); icon.className = 'pos-product-icon'; icon.textContent = (product.name || '؟').trim().slice(0, 1);
    const stockBadge = document.createElement('span'); stockBadge.className = `pos-stock-badge${stock <= 0 ? ' is-empty' : stock <= 5 ? ' is-low' : ''}`;
    stockBadge.classList.toggle('is-estimated', Boolean(product.stock_estimated));
    stockBadge.textContent = `${product.stock_estimated ? '≈ ' : ''}${stock <= 0 ? 'نفد المخزون' : `متوفر ${formatQuantity(stock)} ${productUnitLabel(product.unit_code)}`}${product.stock_estimated ? ' · تقديري' : ''}`;
    top.append(icon, stockBadge);
    const name = document.createElement('b'); name.className = 'pos-product-name'; name.textContent = product.name;
    const detail = document.createElement('span'); detail.className = 'pos-product-detail'; detail.textContent = product.sku ? `رمز ${product.sku}` : productUnitLabel(product.unit_code);
    const footer = document.createElement('div'); footer.className = 'pos-product-card-bottom';
    const priceText = document.createElement('strong'); priceText.className = 'pos-product-price';
    priceText.textContent = price == null ? (posSaleMode === 'wholesale' ? 'سعر الجملة غير محدد' : 'سعر البيع غير محدد') : money(price, product.currency);
    const selectedQuantity = posCart.get(product.product_id)?.quantity || 0;
    if (selectedQuantity > 0) {
      const controls = document.createElement('div'); controls.className = 'pos-qty-controls pos-card-qty-controls';
      const decrement = document.createElement('button'); decrement.type = 'button'; decrement.className = 'pos-qty-button'; decrement.textContent = '−';
      decrement.setAttribute('aria-label', `إنقاص كمية ${product.name}`);
      decrement.addEventListener('click', () => changePosQuantity(product.product_id, -1));
      const quantity = document.createElement('b'); quantity.className = 'pos-qty-value'; quantity.textContent = String(selectedQuantity);
      const increment = document.createElement('button'); increment.type = 'button'; increment.className = 'pos-qty-button'; increment.textContent = '+';
      increment.disabled = selectedQuantity >= stock; increment.setAttribute('aria-label', `زيادة كمية ${product.name}`);
      increment.addEventListener('click', () => changePosQuantity(product.product_id, 1));
      controls.append(decrement, quantity, increment);
      footer.append(priceText, controls);
    } else {
      const add = document.createElement('button'); add.className = 'pos-add-product'; add.type = 'button';
      if (price == null) {
        add.textContent = 'حدّد السعر أولاً'; add.disabled = true; add.title = 'أضف السعر من صفحة المنتجات';
      } else if (stock <= 0) {
        add.textContent = 'غير متوفر'; add.disabled = true;
      } else {
        add.innerHTML = '<span aria-hidden="true">＋</span> أضف';
        add.addEventListener('click', () => addPosProduct(product.product_id));
      }
      footer.append(priceText, add);
    }
    card.append(top, name, detail, footer);
    grid.append(card);
  }
}
function addPosProduct(productId) {
  const product = workspaceProducts.find(item => item.product_id === productId);
  if (!product) return;
  const stock = Number(product.stock_on_hand || 0);
  const existing = posCart.get(productId)?.quantity || 0;
  if (existing >= stock) return toast(`المتوفر من «${product.name}» هو ${stock} فقط.`, true);
  if (posProductPrice(product) == null) return toast('سعر البيع غير محدد لهذا المنتج.', true);
  posCart.set(productId, { quantity: existing + 1 });
  renderPosCart();
}
function changePosQuantity(productId, delta) {
  const product = workspaceProducts.find(item => item.product_id === productId);
  const line = posCart.get(productId);
  if (!product || !line) return;
  const next = line.quantity + delta;
  if (next < 1) { posCart.delete(productId); renderPosCart(); return; }
  if (next > Number(product.stock_on_hand || 0)) return toast(`المتوفر من «${product.name}» هو ${product.stock_on_hand} فقط.`, true);
  posCart.set(productId, { quantity: next });
  renderPosCart();
}
function setPosQuantity(productId, value, input) {
  const product = workspaceProducts.find(item => item.product_id === productId);
  const previous = posCart.get(productId)?.quantity || 1;
  const quantity = Number(value);
  const available = Number(product?.stock_on_hand || 0);
  if (!product || !Number.isSafeInteger(quantity) || quantity < 1) {
    input.value = String(previous);
    return toast('أدخل كمية صحيحة تبدأ من 1.', true);
  }
  if (quantity > available) {
    input.value = String(previous);
    return toast(`المتوفر من «${product.name}» هو ${formatQuantity(available)} فقط.`, true);
  }
  posCart.set(productId, { quantity });
  renderPosCart();
}
function renderPosCart() {
  const lines = $('#posCartItems');
  if (!lines) return;
  lines.replaceChildren();
  let count = 0; let totalMinor = 0;
  if (!posCart.size) {
    const empty = document.createElement('div'); empty.className = 'pos-cart-empty';
    empty.innerHTML = '<span>＋</span><b>الفاتورة فارغة</b><small>اضغط على منتج لإضافته</small>';
    lines.append(empty);
  }
  for (const [productId, cartLine] of posCart) {
    const product = workspaceProducts.find(item => item.product_id === productId);
    if (!product) continue;
    const price = posProductPrice(product);
    if (price == null) continue;
    const qty = cartLine.quantity;
    const lineTotal = price * qty;
    count += qty; totalMinor += lineTotal;
    const row = document.createElement('article'); row.className = 'pos-cart-row';
    const info = document.createElement('div'); info.className = 'pos-cart-info';
    const name = document.createElement('b'); name.textContent = product.name;
    const priceLabel = document.createElement('small'); priceLabel.textContent = `${money(price, product.currency)} × ${qty} = ${money(lineTotal, product.currency)}`;
    info.append(name, priceLabel);
    const controls = document.createElement('div'); controls.className = 'pos-qty-controls';
    const decrement = document.createElement('button'); decrement.type = 'button'; decrement.className = 'pos-qty-button'; decrement.textContent = '−'; decrement.setAttribute('aria-label', `إنقاص كمية ${product.name}`);
    decrement.addEventListener('click', () => changePosQuantity(productId, -1));
    const quantity = document.createElement('input'); quantity.className = 'pos-qty-input'; quantity.type = 'number';
    quantity.inputMode = 'numeric'; quantity.min = '1'; quantity.max = String(Number(product.stock_on_hand || 0)); quantity.step = '1'; quantity.value = String(qty);
    quantity.setAttribute('aria-label', `الكمية المطلوبة من ${product.name}`);
    quantity.addEventListener('change', () => setPosQuantity(productId, quantity.value, quantity));
    quantity.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); quantity.blur(); } });
    const increment = document.createElement('button'); increment.type = 'button'; increment.className = 'pos-qty-button'; increment.textContent = '+'; increment.setAttribute('aria-label', `زيادة كمية ${product.name}`);
    increment.disabled = qty >= Number(product.stock_on_hand || 0);
    increment.addEventListener('click', () => changePosQuantity(productId, 1));
    controls.append(decrement, quantity, increment);
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'pos-remove-line'; remove.textContent = '×'; remove.setAttribute('aria-label', `حذف ${product.name} من الفاتورة`);
    remove.addEventListener('click', () => { posCart.delete(productId); renderPosCart(); });
    row.append(info, controls, remove); lines.append(row);
  }
  $('#posInvoiceMode').textContent = posSaleMode === 'retail' ? 'بيع بالتجزئة' : 'بيع بالجملة';
  $('#posInvoiceDate').textContent = formatPosDate();
  $('#posCartCount').textContent = String(count);
  $('#posCartTotal').textContent = money(totalMinor);
  $('#posCompleteSale').disabled = count === 0;
  renderPosProductGrid();
}
function setPosSaleMode(mode) {
  if (mode === posSaleMode) return;
  if (mode === 'wholesale') {
    const missing = [...posCart.keys()].some(id => posProductPrice(workspaceProducts.find(product => product.product_id === id), mode) == null);
    if (missing) return toast('بعض المنتجات في الفاتورة لا تملك سعر جملة. أزلها أو حدّد سعر الجملة من صفحة المنتجات.', true);
  }
  posSaleMode = mode;
  $('#posRetailMode').classList.toggle('active', mode === 'retail');
  $('#posWholesaleMode').classList.toggle('active', mode === 'wholesale');
  $('#posRetailMode').setAttribute('aria-pressed', String(mode === 'retail'));
  $('#posWholesaleMode').setAttribute('aria-pressed', String(mode === 'wholesale'));
  renderPosProductGrid();
  renderPosCart();
}
function setPosReceiptSyncState(pending, blocked = false) {
  const locale = outboxLocale();
  $('#posReceiptState').textContent = blocked
    ? (locale === 'en' ? 'Needs review' : locale === 'fr' ? 'À vérifier' : 'تحتاج مراجعة')
    : pending ? (locale === 'en' ? 'Saved on this device' : locale === 'fr' ? 'Enregistrée sur cet appareil' : 'حُفظت على هذا الجهاز')
      : (locale === 'en' ? 'Synced successfully' : locale === 'fr' ? 'Synchronisée' : 'تمت المزامنة');
  $('#posReceiptHeadline').textContent = blocked
    ? (locale === 'en' ? 'Review this invoice' : locale === 'fr' ? 'Vérifiez cette facture' : 'راجع هذه الفاتورة')
    : pending ? (locale === 'en' ? 'Waiting to sync' : locale === 'fr' ? 'En attente de synchronisation' : 'بانتظار المزامنة')
      : (locale === 'en' ? 'Invoice recorded' : locale === 'fr' ? 'Facture enregistrée' : 'الفاتورة سُجّلت');
  $('#posReceiptStock').textContent = pending
    ? (locale === 'en' ? 'Stock changes only after server confirmation.' : locale === 'fr' ? 'Le stock changera après confirmation du serveur.' : 'لن يتغير المخزون حتى يؤكد الخادم التسجيل.')
    : (locale === 'en' ? 'Inventory was updated after the server confirmed the invoice.' : locale === 'fr' ? 'Le stock a été mis à jour après confirmation du serveur.' : 'تم تحديث المخزون بعد تأكيد التسجيل.');
}
function markPosReceiptSynced(invoiceId) {
  if (!posPendingReceipt || posPendingReceipt.invoiceId !== invoiceId) return;
  const savedSale = (tableRecords.sales || []).find(record => record.sale_id === invoiceId);
  $('#posReceiptId').textContent = savedSale?.invoice_number || String(invoiceId).slice(0, 8);
  setPosReceiptSyncState(false);
  posPendingReceipt = null;
}
function pendingCloudInvoiceLabel() {
  const locale = outboxLocale();
  return locale === 'en' ? 'No cloud invoice number yet'
    : locale === 'fr' ? 'Aucun numéro de facture cloud pour le moment'
      : 'لم يصدر رقم فاتورة سحابي بعد';
}
function renderPosSavedReceipt(action, result, pending = Boolean(result.queued)) {
  const savedSale = (tableRecords.sales || []).find(record => record.sale_id === result.recordId);
  $('#posReceiptId').textContent = pending ? pendingCloudInvoiceLabel() : savedSale?.invoice_number || '—';
  setPosReceiptSyncState(pending, result.blocked);
  posPendingReceipt = pending ? { invoiceId: result.recordId, action } : null;
  $('#posReceiptDate').textContent = formatPosDate(new Date(action.occurredAt));
  $('#posReceiptMode').textContent = action.customerType === 'wholesale' ? 'بيع بالجملة' : 'بيع بالتجزئة';
  $('#posReceiptTotal').textContent = money(action.items.reduce((sum, item) => sum + Number(item.quantity) * Number(item.unitPriceMinor), 0));
  const lines = $('#posReceiptLines'); lines.replaceChildren();
  for (const item of action.items) {
    const product = workspaceProducts.find(value => value.product_id === item.productId);
    const row = document.createElement('div'); row.className = 'pos-receipt-line';
    const name = document.createElement('span'); name.textContent = `${product?.name || 'منتج'} × ${item.quantity}`;
    const amount = document.createElement('b'); amount.textContent = money(Number(item.quantity) * Number(item.unitPriceMinor));
    row.append(name, amount); lines.append(row);
  }
  $('#posReceiptSaved').hidden = false;
  $('#posInvoiceDraft').hidden = true;
  $('#posModebar').hidden = true;
  $('.pos-catalog').hidden = true;
}
function fillOperationProductSelect(product) {
  const selected = product.value;
  product.replaceChildren();
  for (const item of workspaceProducts) { const option = document.createElement('option'); option.value = item.product_id; option.textContent = item.name; product.append(option); }
  if (!workspaceProducts.length) { const option = document.createElement('option'); option.value = ''; option.textContent = 'أضف منتجاً أولاً'; product.append(option); }
  if (workspaceProducts.some(item => item.product_id === selected)) product.value = selected;
}
function addOperationLine() {
  if (!workspaceProducts.length) return;
  const wrapper = document.createElement('div'); wrapper.className = 'operation-line'; wrapper.dataset.operationLine = '1';
  const heading = document.createElement('div'); heading.className = 'operation-line-head';
  const title = document.createElement('strong'); title.className = 'operation-line-title';
  const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'operation-remove'; remove.textContent = 'حذف الصنف';
  remove.addEventListener('click', () => {
    if ($('#operationLines').children.length > 1) wrapper.remove();
    [...document.querySelectorAll('.operation-line-title')].forEach((node, index) => { node.textContent = `الصنف ${index + 1}`; });
    updateOperationTotal();
  });
  heading.append(title, remove);
  const controls = document.createElement('div'); controls.className = 'operation-line-fields';
  const productLabel = document.createElement('label'); productLabel.className = 'dialog-field'; productLabel.textContent = 'المنتج';
  const product = document.createElement('select'); product.required = true; product.className = 'operation-product';
  fillOperationProductSelect(product); productLabel.append(product);
  const quantityLabel = document.createElement('label'); quantityLabel.className = 'dialog-field'; quantityLabel.textContent = 'الكمية';
  const quantity = document.createElement('input'); quantity.type = 'number'; quantity.className = 'operation-quantity'; quantity.min = '1'; quantity.max = '100000'; quantity.step = '1'; quantity.value = '1'; quantity.required = true; quantityLabel.append(quantity);
  const priceLabel = document.createElement('label'); priceLabel.className = 'dialog-field'; priceLabel.textContent = 'تكلفة الوحدة بالدينار';
  const price = document.createElement('input'); price.type = 'number'; price.className = 'operation-price'; price.min = '0'; price.max = '1000000000'; price.step = '0.01'; price.required = true;
  const selectedProduct = workspaceProducts.find(item => item.product_id === product.value);
  if (selectedProduct?.cost_price_minor != null) price.value = (Number(selectedProduct.cost_price_minor) / 100).toFixed(2);
  priceLabel.append(price);
  product.addEventListener('change', () => {
    const nextProduct = workspaceProducts.find(item => item.product_id === product.value);
    price.value = nextProduct?.cost_price_minor == null ? '' : (Number(nextProduct.cost_price_minor) / 100).toFixed(2);
    updateOperationTotal();
  });
  controls.append(productLabel, quantityLabel, priceLabel); wrapper.append(heading, controls);
  wrapper.querySelectorAll('input,select').forEach(input => input.addEventListener('input', updateOperationTotal));
  $('#operationLines').append(wrapper);
  title.textContent = `الصنف ${$('#operationLines').children.length}`;
  updateOperationTotal(); setOperationType();
}
function updateOperationTotal() {
  const total = [...document.querySelectorAll('[data-operation-line]')].reduce((sum, line) =>
    sum + Number(line.querySelector('.operation-quantity').value || 0) * Number(line.querySelector('.operation-price').value || 0), 0);
  $('#operationTotal').textContent = money(Math.round(total * 100));
}
function setOperationType() {
  const purchase = $('#operationType').value === 'record_purchase';
  $('#operationFields').classList.toggle('purchase-mode', purchase);
  $('#supplierField').hidden = !purchase;
  $('#supplierField input').required = false;
  document.querySelectorAll('.operation-price').forEach(input => {
    input.closest('label').firstChild.textContent = purchase ? 'تكلفة الوحدة بالدينار' : 'سعر الوحدة بالدينار';
  });
}
function debtText(key) {
  const locale = window.MerchantI18n?.locale || 'ar';
  const copy = {
    ar: { loading: 'جارٍ تحميل الديون…', empty: 'لا توجد ديون مسجلة. أضف أول مستحق من النموذج أعلاه.', offline: 'تحتاج متابعة الديون إلى اتصال بالإنترنت؛ لم يتغير أي سجل.', loadError: 'تعذّر تحميل الديون. حاول التحديث.', saved: 'تم حفظ الدين بأمان.', paymentSaved: 'تم تسجيل الدفعة وتحديث الرصيد.', saving: 'جارٍ الحفظ…', paying: 'جارٍ تسجيل الدفعة…', deleting: 'جارٍ حذف الدين…', deleted: 'تم حذف الدين من القائمة. احتُفظ بسجله المالي وسجل الدفعات للتدقيق.', deleteButton: 'حذف الدين', deleteConfirm: 'حذف دين «{name}» من القائمة؟ سيُستبعد رصيده من الإجمالي، لكن سيبقى السجل المالي وسجل الدفعات محفوظين للتدقيق. لا يمكن التراجع عن ذلك.', deleteError: 'تعذّر حذف الدين. تحقق من الاتصال وحدّث القائمة.', deleteMissing: 'لم يعد هذا الدين موجوداً في القائمة؛ جارٍ تحديثها.', paying: 'جارٍ تسجيل الدفعة…', paid: 'مسدّد', overdue: 'متأخر', open: 'مفتوح', due: 'يستحق', noDue: 'بلا تاريخ استحقاق', payments: 'سجل الدفعات', payment: 'تسجيل دفعة', cancel: 'إلغاء', requestError: 'تعذّر حفظ العملية. تحقق من الاتصال وحاول مجدداً.', invalidAmount: 'أدخل مبلغاً صحيحاً أكبر من صفر.', paymentConflict: 'المبلغ أكبر من الرصيد المتبقي أو تم تحديث الدين؛ حدّث القائمة.', idempotency: 'لم تُكرر العملية؛ حدّث القائمة للتحقق من نتيجتها.' },
    en: { loading: 'Loading debts…', empty: 'No debts yet. Add the first receivable above.', offline: 'Debt tracking requires an internet connection; no record was changed.', loadError: 'Could not load debts. Try refreshing.', saved: 'Debt saved securely.', paymentSaved: 'Payment recorded and balance updated.', saving: 'Saving…', deleting: 'Removing debt…', deleted: 'Debt removed from the list. Its financial record and payment history remain preserved for auditing.', deleteButton: 'Delete debt', deleteConfirm: 'Remove “{name}” from the debt list? Its balance will no longer count toward totals, but the financial record and payment history will be retained for auditing. This cannot be undone.', deleteError: 'Could not remove the debt. Check your connection and refresh the list.', deleteMissing: 'This debt is no longer available; refreshing the list.', paying: 'Recording payment…', paid: 'Paid', overdue: 'Overdue', open: 'Open', due: 'Due', noDue: 'No due date', payments: 'Payment history', payment: 'Record payment', cancel: 'Cancel', requestError: 'Could not save. Check your connection and try again.', invalidAmount: 'Enter a valid amount greater than zero.', paymentConflict: 'Amount exceeds the remaining balance or the debt changed; refresh the list.', idempotency: 'The operation was not duplicated; refresh to check its result.' },
    fr: { loading: 'Chargement des dettes…', empty: 'Aucune dette. Ajoutez la première créance ci-dessus.', offline: 'Le suivi des dettes nécessite une connexion ; aucun enregistrement n’a changé.', loadError: 'Impossible de charger les dettes. Actualisez.', saved: 'Dette enregistrée en toute sécurité.', paymentSaved: 'Paiement enregistré et solde mis à jour.', saving: 'Enregistrement…', deleting: 'Suppression de la dette…', deleted: 'Dette retirée de la liste. Son historique financier et ses paiements restent conservés pour audit.', deleteButton: 'Supprimer', deleteConfirm: 'Retirer « {name} » de la liste ? Son solde ne comptera plus dans les totaux, mais les données financières et les paiements seront conservés pour audit. Cette action est irréversible.', deleteError: 'Impossible de supprimer la dette. Vérifiez la connexion et actualisez la liste.', deleteMissing: 'Cette dette n’est plus disponible ; actualisation de la liste.', paying: 'Enregistrement du paiement…', paid: 'Réglée', overdue: 'En retard', open: 'Ouverte', due: 'Échéance', noDue: 'Sans échéance', payments: 'Historique des paiements', payment: 'Enregistrer un paiement', cancel: 'Annuler', requestError: 'Impossible d’enregistrer. Vérifiez la connexion et réessayez.', invalidAmount: 'Saisissez un montant valide supérieur à zéro.', paymentConflict: 'Le montant dépasse le solde ou la dette a changé ; actualisez la liste.', idempotency: 'L’opération n’a pas été dupliquée ; actualisez pour vérifier.' },
  };
  return copy[locale]?.[key] || copy.ar[key];
}
function parseDzdInput(value) {
  const normalized = String(value || '').trim().replace(',', '.');
  if (!/^\d{1,10}(?:\.\d{1,2})?$/u.test(normalized)) return null;
  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) return null;
  return Math.round(amount * 100);
}
function formatDebtDate(value) {
  if (!value) return '';
  const date = new Date(value.length === 10 ? `${value}T12:00:00` : value);
  if (!Number.isFinite(date.getTime())) return '';
  return new Intl.DateTimeFormat(dashboardLocale(), { dateStyle: 'medium' }).format(date);
}
function debtIsOverdue(debt) {
  if (!debt.dueAt || debt.remainingMinor <= 0) return false;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return debt.dueAt < today;
}
function debtStatus(debt) {
  const status = document.createElement('span');
  const overdue = debtIsOverdue(debt);
  status.className = `debt-status${debt.status === 'paid' ? ' is-paid' : overdue ? ' is-overdue' : ''}`;
  status.textContent = debt.status === 'paid' ? debtText('paid') : overdue ? debtText('overdue') : debtText('open');
  return status;
}
function openDebtPayment(debt) {
  if (offlineMode || !navigator.onLine) return toast(debtText('offline'), true);
  const dialog = $('#debtPaymentDialog');
  const form = $('#debtPaymentForm');
  form.elements.debtId.value = debt.debtId;
  form.elements.amountDzd.max = String((debt.remainingMinor / 100).toFixed(2));
  form.elements.amountDzd.value = '';
  $('#debtPaymentContext').textContent = `${debt.debtorName} · ${debtText('open')}: ${money(debt.remainingMinor)}`;
  $('#debtPaymentError').hidden = true;
  dialog.showModal();
  form.elements.amountDzd.focus();
}
function debtPaymentHistory(debt) {
  const details = document.createElement('details');
  details.className = 'debt-history';
  const summary = document.createElement('summary');
  summary.textContent = `${debtText('payments')} (${debt.payments.length})`;
  details.append(summary);
  if (debt.payments.length) {
    const list = document.createElement('ul');
    for (const payment of debt.payments) {
      const item = document.createElement('li');
      item.textContent = `${formatDebtDate(payment.receivedAt)} · ${money(payment.amountMinor)}`;
      list.append(item);
    }
    details.append(list);
  }
  return details;
}
function makeDebtCell(text, className = '') {
  const cell = document.createElement('td');
  if (className) cell.className = className;
  cell.textContent = text;
  return cell;
}
async function removeMerchantDebt(debt) {
  if (offlineMode || !navigator.onLine) return toast(debtText('offline'), true);
  const confirmation = debtText('deleteConfirm').replace('{name}', debt.debtorName);
  if (!window.confirm(confirmation)) return;
  const buttons = [...document.querySelectorAll('.debt-delete-button')].filter(item => item.dataset.debtId === debt.debtId);
  for (const button of buttons) { button.disabled = true; button.textContent = debtText('deleting'); }
  $('#debtsListStatus').textContent = debtText('deleting');
  try {
    const response = await request(`/api/merchant/debts/${encodeURIComponent(debt.debtId)}/void`, {
      method: 'POST', body: { requestId: crypto.randomUUID() },
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'debt_delete_failed');
    await loadMerchantDebts();
    toast(debtText('deleted'));
  } catch (error) {
    $('#debtsListStatus').textContent = error.message === 'debt_not_found' ? debtText('deleteMissing') : debtText('deleteError');
    if (error.message === 'debt_not_found') await loadMerchantDebts();
    for (const button of buttons) {
      if (button.isConnected) { button.disabled = false; button.textContent = debtText('deleteButton'); }
    }
  }
}
function debtActionControls(debt) {
  const controls = document.createElement('div');
  controls.className = 'debt-actions';
  if (debt.remainingMinor > 0) {
    const paymentButton = document.createElement('button');
    paymentButton.type = 'button'; paymentButton.className = 'debt-payment-button';
    paymentButton.textContent = debtText('payment');
    paymentButton.addEventListener('click', () => openDebtPayment(debt));
    controls.append(paymentButton);
  }
  controls.append(debtPaymentHistory(debt));
  const deleteButton = document.createElement('button');
  deleteButton.type = 'button'; deleteButton.className = 'debt-delete-button';
  deleteButton.dataset.debtId = debt.debtId;
  deleteButton.textContent = debtText('deleteButton');
  deleteButton.addEventListener('click', () => void removeMerchantDebt(debt));
  controls.append(deleteButton);
  return controls;
}
function renderMerchantDebts() {
  const rows = $('#debtsRows'), cards = $('#debtsMobileList');
  if (!rows || !cards) return;
  rows.replaceChildren(); cards.replaceChildren();
  const open = merchantDebts.filter(debt => debt.remainingMinor > 0);
  $('#debtsOutstanding').textContent = money(open.reduce((sum, debt) => sum + debt.remainingMinor, 0));
  $('#debtsOpenCount').textContent = new Intl.NumberFormat(dashboardLocale()).format(open.length);
  $('#debtsOverdueCount').textContent = new Intl.NumberFormat(dashboardLocale()).format(open.filter(debtIsOverdue).length);
  $('#debtsEmpty').hidden = merchantDebts.length > 0;
  for (const debt of merchantDebts) {
    const person = document.createElement('div'); person.className = 'debt-person';
    const name = document.createElement('strong'); name.textContent = debt.debtorName;
    person.append(name);
    if (debt.debtorPhone) { const phone = document.createElement('small'); phone.textContent = debt.debtorPhone; person.append(phone); }
    if (debt.note) { const note = document.createElement('small'); note.className = 'debt-secondary'; note.textContent = debt.note; person.append(note); }
    const due = document.createElement('div'); due.className = 'debt-person';
    due.append(debtStatus(debt));
    const dueDate = document.createElement('small'); dueDate.className = 'debt-secondary';
    dueDate.textContent = debt.dueAt ? `${debtText('due')}: ${formatDebtDate(debt.dueAt)}` : debtText('noDue'); due.append(dueDate);
    const row = document.createElement('tr');
    const personCell = document.createElement('td'); personCell.append(person);
    const originalCell = makeDebtCell(money(debt.amountMinor), 'debt-amount');
    const paidCell = makeDebtCell(money(debt.paidMinor), 'debt-amount debt-paid');
    const remainingCell = makeDebtCell(money(debt.remainingMinor), 'debt-amount remaining');
    const dueCell = document.createElement('td'); dueCell.append(due);
    const actionsCell = document.createElement('td'); actionsCell.append(debtActionControls(debt));
    row.append(personCell, originalCell, paidCell, remainingCell, dueCell, actionsCell); rows.append(row);

    const card = document.createElement('article'); card.className = 'debt-mobile-card';
    const cardHead = document.createElement('div'); cardHead.className = 'debt-mobile-card-head';
    cardHead.append(person.cloneNode(true), debtStatus(debt));
    const values = document.createElement('div'); values.className = 'debt-mobile-card-grid';
    for (const [label, value, extraClass] of [
      [dashboardLocale() === 'en' ? 'Original' : dashboardLocale() === 'fr' ? 'Montant initial' : 'الأصل', money(debt.amountMinor), ''],
      [dashboardLocale() === 'en' ? 'Paid' : dashboardLocale() === 'fr' ? 'Payé' : 'المسدّد', money(debt.paidMinor), 'debt-paid'],
      [dashboardLocale() === 'en' ? 'Remaining' : dashboardLocale() === 'fr' ? 'Restant' : 'المتبقي', money(debt.remainingMinor), 'remaining'],
      [debtText('due'), debt.dueAt ? formatDebtDate(debt.dueAt) : debtText('noDue'), ''],
    ]) {
      const entry = document.createElement('div'), caption = document.createElement('span'), amount = document.createElement('strong');
      caption.textContent = label; amount.textContent = value; if (extraClass) amount.className = extraClass; entry.append(caption, amount); values.append(entry);
    }
    card.append(cardHead, values, debtActionControls(debt)); cards.append(card);
  }
}
async function loadMerchantDebts() {
  $('#debtsListStatus').textContent = debtText('loading');
  if (offlineMode || !navigator.onLine) {
    $('#debtsListStatus').textContent = debtText('offline');
    return;
  }
  try {
    const response = await request('/api/merchant/debts');
    if (!response.ok) throw new Error('debts_unavailable');
    const result = await response.json();
    merchantDebts = Array.isArray(result.debts) ? result.debts : [];
    renderMerchantDebts();
    $('#debtsListStatus').textContent = '';
  } catch {
    $('#debtsListStatus').textContent = debtText('loadError');
  }
}
function selectView(view) {
  currentView = view;
  window.scrollTo(0, 0);
  const sectionView = view === 'products' ? 'inventory' : view;
  for (const section of document.querySelectorAll('.view-section')) section.hidden = section.id !== `${sectionView}View`;
  for (const button of document.querySelectorAll('.nav-item')) button.classList.toggle('active', button.dataset.view === view);
  const labels = { overview: 'نظرة عامة', sale: 'تسجيل عملية', history: 'سجل المبيعات', debts: 'الديون المستحقة', analytics: 'التقارير والتحليلات', products: 'المنتجات والأسعار', purchases: 'المشتريات والمخزون', agent: 'وكيل سير' };
  $('#crumbView').textContent = labels[view] || labels.overview;
  $('#merchantSidebar').classList.remove('open'); $('#mobileBackdrop').hidden = true;
  if (view === 'agent') $('#agentMessage').focus();
  if (view === 'analytics') void loadAnalyticsRange(selectedAnalyticsRange);
  if (view === 'debts') void loadMerchantDebts();
  if (view === 'purchases' && !$('#posPurchaseMode').hidden) setOperationType();
}
let workspaceSales = [];
let workspaceTodaySummary = {};
function isTodayInOran(value) {
  const time = Date.parse(value || '');
  return Number.isFinite(time) && new Date(time + 60 * 60 * 1000).toISOString().slice(0, 10)
    === new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 10);
}
function setTodaySummary(summary = {}, delta = {}) {
  const value = key => Number(summary[key] || 0) + Number(delta[key] || 0);
  const approximate = Boolean(delta.approximate);
  $('#metricTodaySales').textContent = `${approximate ? '≈ ' : ''}${money(value('today_sales_total_minor'))}`;
  $('#metricTodayCount').textContent = `${approximate ? '≈ ' : ''}${new Intl.NumberFormat(dashboardLocale(), { maximumFractionDigits: 0 }).format(value('today_sales_count'))}`;
  $('#metricTodayProfit').textContent = `${approximate ? '≈ ' : ''}${money(value('today_gross_profit_minor'))}`;
  $('#metricLowStock').textContent = String(workspaceServerStats?.low_stock_count || 0);
  const totalApproximate = Boolean(delta.allTimeApproximate);
  $('#analyticsRevenue').textContent = `${totalApproximate ? '≈ ' : ''}${money(value('sales_total_minor'))}`;
  $('#analyticsPurchases').textContent = money(value('purchase_total_minor'));
  const completedSales = Number(summary.completed_sales || 0) + Number(delta.completed_sales || 0);
  $('#analyticsAverage').textContent = money(completedSales > 0 ? Math.round(value('sales_total_minor') / completedSales) : 0);
  $('#analyticsProducts').textContent = new Intl.NumberFormat(dashboardLocale(), { maximumFractionDigits: 0 })
    .format(Number(workspaceServerStats?.product_count || 0));
}
async function loadOverview() {
  try {
    const response = await request('/api/merchant/overview');
    if (response.status === 401) { showLogin('انتهت الجلسة. سجّل الدخول مجدداً.'); return false; }
    if (!response.ok) throw new Error('overview');
    const data = await response.json();
    if (data.revision != null && Number.isSafeInteger(Number(data.revision))) { workspaceRevision = Number(data.revision); workspaceBaseRevision = Number(data.revision); }
    workspaceSales = data.sales || [];
    workspaceServerSales = data.sales || []; workspaceServerPurchases = data.purchases || [];
    setStore(data.store);
    workspaceServerStats = { product_count: Number(data.stats.product_count || 0),
      total_stock: Number(data.stats.total_stock || 0), low_stock_count: Number(data.stats.low_stock_count || 0) };
    workspaceTodaySummary = data.summary || {};
    setTodaySummary(workspaceTodaySummary);
    const products = sanitizeCachedProducts(data.products || []);
    workspaceServerProducts = products;
    workspaceProductBaseLoaded = true;
    workspaceProductsFromCache = false;
    workspaceProductCacheAt = new Date().toISOString();
    try { await cacheWorkspaceProducts(products, workspaceServerStats); } catch { /* the online catalog remains usable if local cache storage is unavailable */ }
    await refreshWorkspaceProductProjection();
    tableRecords.sales = [...(data.sales || [])].sort((a, b) => String(b.occurred_at).localeCompare(String(a.occurred_at)));
    $('#salesEmpty').hidden = tableRecords.sales.length > 0;
    renderTablePage('sales');
    tableRecords.purchases = data.purchases || [];
    $('#purchaseEmpty').hidden = tableRecords.purchases.length > 0;
    renderTablePage('purchases');
    try { await cacheWorkspaceSnapshot(data); } catch { /* local cache is optional while online */ }
    offlineMode = false; $('#offlineSessionBanner').hidden = true;
    try { await mergePendingInvoiceRecords(); } catch { /* server-confirmed activity remains visible */ }
    return true;
  } catch {
    try {
      const cached = await readCachedWorkspaceProducts();
      if (cached) {
        workspaceServerProducts = cached.products;
        workspaceServerStats = cached.stats || { product_count: cached.products.length,
          total_stock: cached.products.reduce((sum, product) => sum + Number(product.stock_on_hand || 0), 0),
          low_stock_count: cached.products.filter(product => Number(product.stock_on_hand || 0) <= 5).length };
        workspaceProductBaseLoaded = true;
        workspaceProductsFromCache = true;
        workspaceProductCacheAt = cached.savedAt;
        await refreshWorkspaceProductProjection();
        void updateInvoiceOutboxStatus();
        return false;
      }
    } catch { /* continue with the normal unavailable notice */ }
    toast('تعذّر تحميل لوحة النشاط؛ لا توجد قائمة منتجات محلية محفوظة.', true);
    return false;
  }
}
function scrollAgentConversationToLatest() {
  const conversation = $('#agentConversation');
  if (conversation) conversation.scrollTop = conversation.scrollHeight;
}
function addChatMessage(text, who = 'assistant') {
  const welcome = $('#agentWelcome');
  if (welcome) welcome.hidden = true;
  const wrapper = document.createElement('div'); wrapper.className = `agent-message agent-${who}`;
  if (who === 'assistant') { const avatar = document.createElement('span'); avatar.className = 'agent-avatar'; avatar.textContent = '✳︎'; wrapper.append(avatar); }
  const bubble = document.createElement('p'); bubble.textContent = text; wrapper.append(bubble);
  $('#agentConversation').append(wrapper); scrollAgentConversationToLatest();
  return wrapper;
}
function addThinkingMessage() {
  const wrapper = document.createElement('div'); wrapper.className = 'agent-message agent-assistant agent-pending';
  const status = document.createElement('div'); status.className = 'agent-thinking';
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const icon = document.createElement('span'); icon.className = 'agent-thinking-icon'; icon.setAttribute('aria-hidden', 'true');
  const label = document.createElement('span'); label.className = 'agent-thinking-label';
  const stages = [
    { icon: '⌕', text: 'أفهم طلبك…' },
    { icon: '◌', text: 'أراجع سياق المحادثة…' },
    { icon: '✦︎', text: 'أجهّز الرد…' },
  ];
  let stageIndex = 0;
  const renderStage = () => {
    const stage = stages[stageIndex];
    icon.textContent = stage.icon;
    label.textContent = window.MerchantI18n?.t(stage.text) || stage.text;
    status.dataset.stage = String(stageIndex);
  };
  renderStage();
  status.append(icon, label);
  wrapper.append(status); $('#agentConversation').append(wrapper);
  wrapper.thinkingTimer = setInterval(() => { stageIndex = (stageIndex + 1) % stages.length; renderStage(); }, 1500);
  wrapper.thinkingLocaleListener = () => renderStage();
  window.addEventListener('merchant:languagechange', wrapper.thinkingLocaleListener);
  scrollAgentConversationToLatest();
  return wrapper;
}
function removeThinkingMessage(message) {
  if (!message) return;
  clearInterval(message.thinkingTimer);
  if (message.thinkingLocaleListener) window.removeEventListener('merchant:languagechange', message.thinkingLocaleListener);
  message.remove();
}
function formatVoiceDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const tenths = Math.round(seconds * 10);
  const totalSeconds = Math.floor(tenths / 10);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const remainder = totalSeconds % 60;
  const secondsPart = `${String(remainder).padStart(2, '0')}.${tenths % 10}`;
  return hours ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${secondsPart}`
    : `${String(minutes).padStart(2, '0')}:${secondsPart}`;
}
function encodeVoicePreviewWav(audioBuffer) {
  const sampleRate = 16000;
  const frameCount = Math.max(1, Math.ceil(audioBuffer.length * sampleRate / audioBuffer.sampleRate));
  const dataBytes = frameCount * 2;
  const output = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(output);
  const write = (offset, value) => [...value].forEach((character, index) => view.setUint8(offset + index, character.charCodeAt(0)));
  write(0, 'RIFF'); view.setUint32(4, 36 + dataBytes, true); write(8, 'WAVE'); write(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); write(36, 'data'); view.setUint32(40, dataBytes, true);
  const channels = Array.from({ length: audioBuffer.numberOfChannels }, (_, channel) => audioBuffer.getChannelData(channel));
  for (let frame = 0; frame < frameCount; frame += 1) {
    const sourcePosition = frame * audioBuffer.sampleRate / sampleRate;
    const left = Math.min(Math.floor(sourcePosition), audioBuffer.length - 1);
    const right = Math.min(left + 1, audioBuffer.length - 1);
    const mix = sourcePosition - left;
    let mono = 0;
    for (const channel of channels) mono += channel[left] * (1 - mix) + channel[right] * mix;
    mono = Math.max(-1, Math.min(1, mono / channels.length));
    view.setInt16(44 + frame * 2, mono < 0 ? mono * 0x8000 : mono * 0x7fff, true);
  }
  return new Blob([output], { type: 'audio/wav' });
}
async function decodeRecordedAudioDuration(blob, elapsedSeconds) {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass || blob.size > 8 * 1024 * 1024 || elapsedSeconds > 180) return null;
  let audioContext;
  try {
    audioContext = new AudioContextClass();
    const decoded = await audioContext.decodeAudioData(await blob.arrayBuffer());
    const previewBlob = encodeVoicePreviewWav(decoded);
    const seconds = previewBlob.size > 44 ? (previewBlob.size - 44) / (16000 * 2) : 0;
    return Number.isFinite(seconds) && seconds > 0 ? { seconds, previewBlob } : null;
  } catch { return null; }
  finally { if (audioContext && audioContext.state !== 'closed') await audioContext.close().catch(() => {}); }
}
function addAudioMessage(blob, draft = false, recordedSeconds = null, durationSource = 'metadata', previewBlob = null) {
  const wrapper = document.createElement('div'); wrapper.className = 'agent-message agent-user agent-audio-message';
  const bubble = document.createElement('div'); bubble.className = 'voice-message-bubble';
  const title = document.createElement('span'); title.className = 'voice-message-title'; title.textContent = 'رسالتك الصوتية';
  const audio = document.createElement('audio'); audio.controls = true; audio.preload = 'metadata'; audio.playsInline = true;
  audio.setAttribute('aria-label', 'استمع إلى رسالتك الصوتية');
  const duration = document.createElement('small'); duration.className = 'voice-message-duration';
  const durationLabel = document.createElement('span'); durationLabel.className = 'voice-duration-label'; durationLabel.textContent = 'المدة';
  const durationValue = document.createElement('span'); durationValue.className = 'voice-duration-value';
  const fallbackDuration = Number.isFinite(recordedSeconds) && recordedSeconds >= 0 ? recordedSeconds : null;
  durationValue.textContent = fallbackDuration === null ? 'جارٍ تحميل المدة…' : formatVoiceDuration(fallbackDuration);
  if (fallbackDuration !== null) {
    duration.dataset.seconds = String(fallbackDuration);
    duration.dataset.source = durationSource;
  }
  duration.append(durationLabel, document.createTextNode(' · '), durationValue);
  const updateMediaDuration = () => {
    if (fallbackDuration !== null || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
    durationValue.textContent = formatVoiceDuration(audio.duration);
    duration.dataset.seconds = String(audio.duration);
  };
  audio.addEventListener('loadedmetadata', updateMediaDuration);
  audio.addEventListener('durationchange', updateMediaDuration);
  audio.addEventListener('error', () => {
    if (fallbackDuration === null) durationValue.textContent = '—';
    toast('تعذّر تشغيل التسجيل الصوتي في هذا المتصفح.', true);
  }, { once: true });
  const url = URL.createObjectURL(previewBlob || blob); voiceObjectUrls.add(url); audio.src = url;
  bubble.append(title, audio, duration);
  let actions = null;
  if (draft) {
    actions = document.createElement('div'); actions.className = 'voice-draft-actions';
    const send = document.createElement('button'); send.type = 'button'; send.className = 'voice-draft-send';
    send.textContent = 'إرسال الرسالة الصوتية'; send.setAttribute('aria-label', 'إرسال الرسالة الصوتية');
    const discard = document.createElement('button'); discard.type = 'button'; discard.className = 'voice-draft-discard';
    discard.textContent = 'حذف التسجيل'; discard.setAttribute('aria-label', 'حذف التسجيل');
    actions.append(send, discard); bubble.append(actions);
    send.addEventListener('click', () => { if (pendingAudioDraft) void sendAudio(pendingAudioDraft); });
    discard.addEventListener('click', discardAudioDraft);
  }
  wrapper.append(bubble); $('#agentConversation').append(wrapper); audio.load();
  scrollAgentConversationToLatest();
  return { wrapper, audio, url, actions, blob };
}
function discardAudioDraft() {
  if (!pendingAudioDraft) return;
  const { wrapper, url } = pendingAudioDraft;
  wrapper.remove(); voiceObjectUrls.delete(url); URL.revokeObjectURL(url);
  pendingAudioDraft = null; $('#voiceButton').disabled = false;
  $('#voiceStatus').textContent = 'تم حذف التسجيل الصوتي.';
}
function prepareAudioDraft(blob, recordedSeconds = null, durationSource = 'elapsed', previewBlob = null) {
  pendingAudioDraft = addAudioMessage(blob, true, recordedSeconds, durationSource, previewBlob);
  $('#voiceButton').disabled = true;
  $('#voiceStatus').textContent = 'استمع إلى التسجيل، ثم أرسله أو احذفه.';
}
function actionProductName(productId) { return workspaceProducts.find(product => product.product_id === productId)?.name || 'منتج'; }
function actionLabel(action) {
  if (action.type === 'record_debt') {
    const name = action.debtorName || '';
    return dashboardLocale() === 'en' ? `Record a debt for “${name}”`
      : dashboardLocale() === 'fr' ? `Enregistrer une dette pour « ${name} »`
        : `تسجيل دين للزبون «${name}»`;
  }
  const labels = { create_product: `إضافة المنتج «${action.name || ''}»`, create_product_and_purchase: `إضافة «${action.name || ''}» وتسجيل شرائه`, adjust_stock: `تعديل مخزون «${actionProductName(action.productId)}»`,
    update_product: `تعديل بيانات «${actionProductName(action.productId)}»`, archive_product: `أرشفة «${actionProductName(action.productId)}»`,
    record_sale: 'تسجيل عملية بيع', record_purchase: 'تسجيل عملية شراء', update_store_settings: 'تعديل بيانات النشاط',
    void_sale: `إلغاء عملية البيع ${String(action.recordId || '').slice(0, 8)}`,
    void_purchase: `إلغاء فاتورة الشراء ${String(action.recordId || '').slice(0, 8)}` };
  return labels[action.type] || 'إجراء على لوحة النشاط';
}
function actionDetails(action) {
  if (action.type === 'record_debt') {
    const amount = money(action.amountMinor);
    const due = action.dueAt ? ` · ${window.MerchantI18n?.locale === 'en' ? 'due' : window.MerchantI18n?.locale === 'fr' ? 'échéance' : 'الاستحقاق'} ${formatDebtDate(action.dueAt)}` : '';
    return dashboardLocale() === 'en' ? `New customer debt · ${amount}${due} · Nothing is recorded until you confirm.`
      : dashboardLocale() === 'fr' ? `Nouvelle dette client · ${amount}${due} · Rien ne sera enregistré sans votre confirmation.`
        : `دين زبون جديد · ${amount}${due} · لن يُسجّل حتى توافق.`;
  }
  if (action.type === 'create_product_and_purchase') return `شراء ${Number(action.quantity || 0)} وحدة بتكلفة ${money(action.unitCostMinor)} للوحدة · سعر التجزئة ${money(action.retailPriceMinor)}${action.wholesalePriceMinor == null ? '' : ` · سعر الجملة ${money(action.wholesalePriceMinor)}`} · سيُضاف المنتج والمشتريات والمخزون معاً بعد موافقتك.`;
  if (action.type === 'create_product') return `${action.stock || 0} وحدة · سعر البيع ${money(action.retailPriceMinor)} · لن يضاف حتى توافق.`;
  if (action.type === 'adjust_stock') return `${Number(action.delta) > 0 ? '+' : ''}${action.delta} وحدة · لن يتغير المخزون حتى توافق.`;
  if (action.type === 'update_product') return 'تحديث الحقول المحددة فقط. لن يتغير شيء حتى توافق.';
  if (action.type === 'archive_product') return 'سيختفي المنتج من قائمة المنتجات النشطة، مع الاحتفاظ بسجلاته السابقة.';
  if (action.type === 'update_store_settings') return 'سيتم تحديث اسم النشاط فقط. تغيير كلمة المرور متاح حصراً في إعدادات الحساب.';
  if (action.type === 'void_sale' || action.type === 'void_purchase') return 'سيُلغى السجل دون حذفه من سجل التدقيق، وسيُعكس أثره على المخزون عند الإمكان.';
  const quantity = action.items?.reduce((sum, item) => sum + Number(item.quantity || 0), 0) || 0;
  const total = action.items?.reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.unitPriceMinor || 0), 0) || 0;
  return `${action.type === 'record_sale' ? 'بيع' : 'شراء'} · ${quantity} وحدة · الإجمالي ${money(total)} · تغييرات المخزون ستظهر أدناه.`;
}
async function askAgent(message) {
  if (agentBusy) return;
  if (offlineMode) { addChatMessage('المساعد الذكي يحتاج اتصالاً بالإنترنت. بيانات اللوحة المحلية تبقى متاحة، لكن لا يمكن تنفيذ أوامر المساعد دون اتصال.', 'assistant'); return; }
  agentBusy = true;
  const sendButton = $('#agentSendButton');
  const voiceButton = $('#voiceButton');
  const newChatButton = $('#agentNewConversation');
  sendButton.disabled = true;
  voiceButton.disabled = true;
  newChatButton.disabled = true;
  document.querySelectorAll('[data-agent-prompt]').forEach(button => { button.disabled = true; });
  addChatMessage(message, 'user');
  const pending = addThinkingMessage();
  try {
    const response = await request('/api/merchant/agent', { method: 'POST', body: { message, history: conversationSnapshot() } });
    const result = await response.json();
    removeThinkingMessage(pending);
    setAgentUsage(result.aiUsage);
    if (response.status === 429 && result.error === 'daily_message_limit_reached') return addChatMessage(dailyLimitMessage(result.aiUsage), 'assistant');
    if (!response.ok) return addChatMessage(result.error === 'agent_unavailable'
      ? 'الوكيل غير مهيأ حالياً. لم تُرسل رسالتك إلى أي مزوّد.'
      : result.error === 'agent_temporarily_unavailable'
        ? 'تعذّر إكمال الرد من خدمة الذكاء هذه المرة. لم يُنفّذ أي إجراء أو تغيير؛ أعد المحاولة بعد لحظات.'
        : result.error === 'invalid_message'
          ? 'تعذّر استلام الرسالة كاملة. أعد الإرسال، وإذا تكرر ذلك فأرسلها على أجزاء متتابعة داخل المحادثة.'
          : 'لم يكتمل الرد هذه المرة. لم ينفّذ الوكيل أي تغيير؛ أعد المحاولة بعد لحظات.', 'assistant');
    const assistantText = result.message || 'تمت مراجعة طلبك.';
    const messageNode = addChatMessage(assistantText, 'assistant');
    const proposedActions = result.proposedActions || (result.proposedAction ? [result.proposedAction] : []);
    rememberTurn(message, proposedActions.length
      ? `${assistantText} ${proposedActions.map(action => `${actionLabel(action)} ${actionDetails(action)}`).join('؛ ')}` : assistantText);
    proposedActions.forEach((action, index) => showActionCard(messageNode, action, proposedActions.length > 1 ? { index, total: proposedActions.length } : null));
  } catch {
    removeThinkingMessage(pending);
    addChatMessage('تعذّر الاتصال بالوكيل. لم يصل تأكيد تنفيذ أي تغيير؛ يمكنك إعادة المحاولة.', 'assistant');
  } finally {
    agentBusy = false;
    sendButton.disabled = false;
    voiceButton.disabled = false;
    newChatButton.disabled = false;
    document.querySelectorAll('[data-agent-prompt]').forEach(button => { button.disabled = false; });
  }
}
function showActionCard(messageNode, action, step = null) {
  const card = document.createElement('div'); card.className = 'action-card is-pending';
  const status = document.createElement('span'); status.className = 'action-card-status'; status.textContent = 'بانتظار مراجعتك';
  const title = document.createElement('b'); title.textContent = `${step ? `الخطوة ${step.index + 1} من ${step.total} · ` : ''}${actionLabel(action)}`;
  const description = document.createElement('p'); description.textContent = actionDetails(action);
  const button = document.createElement('button'); button.type = 'button'; button.textContent = 'راجع التفاصيل ونفّذ';
  button.addEventListener('click', () => openActionDialog({ ...action, source: 'agent' }, card));
  card.append(status, title, description, button); messageNode.append(card);
  return card;
}
function appendPasswordSettings(container) {
  const section = document.createElement('section'); section.className = 'settings-security settings-password';
  const heading = document.createElement('h3'); heading.textContent = 'تغيير كلمة المرور';
  const note = document.createElement('p'); note.textContent = 'أدخل كلمة المرور الحالية ثم كلمة جديدة من 12 حرفاً على الأقل. تُحفظ بصمة مشتقة ومملّحة على الخادم، ولا تُخزّن كلمة المرور كنص قابل للقراءة.';
  section.append(heading, note);
  const addPasswordField = (id, labelText, autocomplete) => {
    const wrapper = document.createElement('div'); wrapper.className = 'field';
    const label = document.createElement('label'); label.className = 'field-label'; label.htmlFor = id; label.textContent = labelText;
    const input = document.createElement('input'); input.id = id; input.className = 'text-input'; input.type = 'password';
    input.autocomplete = autocomplete; input.maxLength = 128; input.spellcheck = false;
    input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); $('#settingsPasswordSubmit').click(); } });
    wrapper.append(label, input); section.append(wrapper);
  };
  addPasswordField('settingsCurrentPassword', 'كلمة المرور الحالية', 'current-password');
  addPasswordField('settingsNewPassword', 'كلمة المرور الجديدة', 'new-password');
  addPasswordField('settingsConfirmPassword', 'تأكيد كلمة المرور الجديدة', 'new-password');
  const status = document.createElement('p'); status.id = 'settingsPasswordStatus'; status.className = 'settings-password-status';
  status.setAttribute('role', 'status'); status.hidden = true; section.append(status);
  const submit = document.createElement('button'); submit.id = 'settingsPasswordSubmit'; submit.className = 'primary-button primary-btn';
  submit.type = 'button'; submit.textContent = 'حفظ كلمة المرور الجديدة';
  submit.addEventListener('click', () => void submitSettingsPassword(submit));
  section.append(submit); container.append(section);
}
function showPasswordStatus(message, error = false) {
  const status = $('#settingsPasswordStatus');
  if (!status) return;
  status.textContent = message; status.hidden = false;
  status.classList.toggle('error', error); status.setAttribute('role', error ? 'alert' : 'status');
}
async function submitSettingsPassword(button) {
  const currentPassword = $('#settingsCurrentPassword')?.value || '';
  const newPassword = $('#settingsNewPassword')?.value || '';
  const confirmPassword = $('#settingsConfirmPassword')?.value || '';
  if (offlineMode || !navigator.onLine) return showPasswordStatus('تغيير كلمة المرور يحتاج اتصالاً آمناً. لم يُرسل أي تغيير.', true);
  if (currentPassword.length < 12 || currentPassword.length > 128 || newPassword.length < 12 || newPassword.length > 128) {
    return showPasswordStatus('يجب أن تتراوح كل كلمة مرور بين 12 و128 حرفاً.', true);
  }
  if (newPassword !== confirmPassword) return showPasswordStatus('تأكيد كلمة المرور الجديدة غير مطابق.', true);
  if (currentPassword === newPassword) return showPasswordStatus('اختر كلمة مرور جديدة مختلفة عن الحالية.', true);
  button.disabled = true;
  try {
    const response = await request('/api/merchant/password', { method: 'POST', body: { currentPassword, newPassword } });
    const result = await response.json();
    if (!response.ok) {
      if (result.error === 'unauthorized') { showLogin('انتهت الجلسة. سجّل الدخول مجدداً.'); return; }
      const message = result.error === 'current_password_invalid' ? 'كلمة المرور الحالية غير صحيحة.'
        : result.error === 'too_many_attempts' ? 'محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.'
          : result.error === 'session_changed' ? 'تغيّرت الجلسة؛ سجّل الدخول مجدداً ثم أعد المحاولة.'
            : 'تعذّر تغيير كلمة المرور. تحقق من المدخلات وحاول مجدداً.';
      return showPasswordStatus(message, true);
    }
    csrfToken = result.csrfToken;
    try { if (storeInfo?.slug) await saveOfflineAuth(storeInfo, newPassword, currentPassword); }
    catch { offlineDataKey = null; /* the cloud password changed; retain encrypted data and require a successful password unlock */ }
    $('#settingsCurrentPassword').value = ''; $('#settingsNewPassword').value = ''; $('#settingsConfirmPassword').value = '';
    showPasswordStatus('تم تغيير كلمة المرور بأمان. أُبطلت الجلسات السحابية الأخرى.');
  } catch { showPasswordStatus('تعذّر الاتصال. لم يتأكد تغيير كلمة المرور؛ تحقق من تسجيل الدخول قبل إعادة المحاولة.', true); }
  finally { button.disabled = false; }
}
function openActionDialog(action, actionCard = null) {
  if (actionSubmitInProgress) return;
  pendingAction = action;
  pendingActionCard = actionCard;
  $('#actionSourceLabel').textContent = action.source === 'agent' ? 'اقتراح من وكيل سير'
    : action.type === 'update_store_settings' ? 'إعدادات النشاط الأساسية' : 'إدارة النشاط';
  const fields = $('#actionFields'); fields.replaceChildren();
  $('#actionSummary').textContent = `${actionLabel(action)} — ${actionDetails(action)}`;
  const addField = (key, label, value, type = 'text', required = false) => {
    const wrapper = document.createElement('label'); wrapper.className = 'dialog-field'; wrapper.textContent = label;
    const input = document.createElement('input'); input.name = key; input.type = type; input.value = value ?? ''; input.required = required;
    if (action.source === 'pos_sale' && key !== 'occurredAt') input.readOnly = true;
    if (type === 'number') { input.step = key.startsWith('quantity_') || key === 'stock' || key === 'delta' ? '1' : '0.01'; input.min = key === 'delta' ? '-100000' : '0'; }
    wrapper.append(input); fields.append(wrapper);
  };
  if (action.type === 'create_product_and_purchase') {
    addField('name', 'اسم المنتج', action.name, 'text', true);
    addField('description', 'الوصف (اختياري)', action.description || '');
    addField('sku', 'المعرّف (اختياري)', action.sku || '');
    addField('unitCode', 'الوحدة', action.unitCode || 'وحدة');
    addField('quantity', 'كمية الشراء', Number(action.quantity || 1), 'number', true);
    addField('unitCost', 'تكلفة الشراء للوحدة بالدينار', (Number(action.unitCostMinor || 0) / 100).toFixed(2), 'number', true);
    addField('retailPrice', 'سعر التجزئة بالدينار', (Number(action.retailPriceMinor || 0) / 100).toFixed(2), 'number', true);
    addField('wholesalePrice', 'سعر الجملة بالدينار (اختياري)', action.wholesalePriceMinor == null ? '' : (Number(action.wholesalePriceMinor) / 100).toFixed(2), 'number');
    addField('supplierName', 'اسم المورّد (اختياري)', action.supplierName || defaultSupplierName());
    const date = new Date(action.occurredAt || Date.now());
    const parts = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
    const part = type => parts.find(value => value.type === type)?.value || '00';
    addField('occurredAt', 'تاريخ ووقت الشراء', `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`, 'datetime-local', true);
  } else if (action.type === 'create_product') {
    addField('name', 'اسم المنتج', action.name, 'text', true);
    addField('description', 'الوصف (اختياري)', action.description || '');
    addField('sku', 'المعرّف (اختياري)', action.sku || '');
    addField('unitCode', 'الوحدة (مثال: وحدة، كغ، لتر)', action.unitCode || 'وحدة');
    addField('stock', 'الكمية الأولية', Number(action.stock || 0), 'number');
    addField('retailPrice', 'سعر البيع بالدينار', (Number(action.retailPriceMinor || 0) / 100).toFixed(2), 'number', true);
    addField('wholesalePrice', 'سعر الجملة بالدينار (اختياري)', action.wholesalePriceMinor == null ? '' : (Number(action.wholesalePriceMinor) / 100).toFixed(2), 'number');
    addField('costPrice', 'تكلفة الشراء بالدينار (اختياري)', action.costPriceMinor == null ? '' : (Number(action.costPriceMinor) / 100).toFixed(2), 'number');
  } else if (action.type === 'record_debt') {
    addField('debtorName', 'اسم الزبون', action.debtorName || '', 'text', true);
    addField('debtorPhone', 'رقم هاتف الزبون (اختياري)', action.debtorPhone || '');
    addField('amountDzd', 'قيمة الدين بالدينار', (Number(action.amountMinor || 0) / 100).toFixed(2), 'number', true);
    addField('dueAt', 'تاريخ الاستحقاق (اختياري)', action.dueAt || '', 'date');
    addField('note', 'ملاحظة (اختيارية)', action.note || '');
  } else if (action.type === 'update_store_settings') {
    if (action.displayName !== undefined) addField('displayName', 'اسم النشاط', action.displayName, 'text', true);
    if (action.source !== 'agent') appendPasswordSettings(fields);
  } else if (action.type === 'adjust_stock') {
    addField('delta', 'تغيير الكمية (+ زيادة، − نقصان)', Number(action.delta || 0), 'number', true);
    addField('note', 'ملاحظة (اختياري)', action.note || '');
  } else if (action.type === 'update_product') {
    const product = workspaceProducts.find(item => item.product_id === action.productId) || {};
    if (action.name !== undefined) addField('name', 'اسم المنتج', action.name, 'text', true);
    if (action.description !== undefined) addField('description', 'الوصف', action.description || '');
    if (action.sku !== undefined) addField('sku', 'المعرّف (اتركه فارغاً لإزالته)', action.sku || '');
    if (action.unitCode !== undefined) addField('unitCode', 'الوحدة', action.unitCode || 'unit');
    if (action.costPriceMinor !== undefined) addField('costPrice', 'تكلفة الشراء بالدينار', action.costPriceMinor == null ? '' : (Number(action.costPriceMinor) / 100).toFixed(2), 'number');
    if (action.retailPriceMinor !== undefined) addField('retailPrice', 'سعر البيع بالدينار', (Number(action.retailPriceMinor) / 100).toFixed(2), 'number', true);
    if (action.wholesalePriceMinor !== undefined) addField('wholesalePrice', 'سعر الجملة بالدينار', action.wholesalePriceMinor == null ? '' : (Number(action.wholesalePriceMinor) / 100).toFixed(2), 'number');
    if (!Object.keys(action).some(key => ['name', 'sku', 'retailPriceMinor', 'wholesalePriceMinor'].includes(key))) addField('name', 'اسم المنتج', product.name || '', 'text', true);
  } else if (action.type === 'record_sale' || action.type === 'record_purchase') {
    if (action.type === 'record_purchase') addField('supplierName', 'اسم المورّد', action.supplierName || defaultSupplierName(), 'text', true);
    const date = new Date(action.occurredAt || Date.now());
    const parts = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
    const part = type => parts.find(value => value.type === type)?.value || '00';
    addField('occurredAt', 'تاريخ ووقت العملية', `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`, 'datetime-local', true);
    (action.items || []).forEach((item, index) => {
      const productName = actionProductName(item.productId);
      const heading = document.createElement('strong'); heading.className = 'action-line-heading'; heading.textContent = `${productName} · المنتج ${index + 1}`; fields.append(heading);
      addField(`quantity_${index}`, 'الكمية', item.quantity, 'number', true);
      addField(`unitPrice_${index}`, action.type === 'record_purchase' ? 'تكلفة الوحدة بالدينار' : 'سعر الوحدة بالدينار', (Number(item.unitPriceMinor) / 100).toFixed(2), 'number', true);
    });
  }
  $('#actionError').hidden = true;
  $('#productDialog').showModal();
}
function actionCompletionText(action, result) {
  if (action.type === 'record_debt') {
    const due = action.dueAt ? ` · ${window.MerchantI18n?.locale === 'en' ? 'due' : window.MerchantI18n?.locale === 'fr' ? 'échéance' : 'الاستحقاق'} ${formatDebtDate(action.dueAt)}` : '';
    return dashboardLocale() === 'en' ? `Recorded the customer debt after your confirmation: ${money(action.amountMinor)}${due}. Reference ${String(result.debtId || '').slice(0, 8)}.`
      : dashboardLocale() === 'fr' ? `Dette client enregistrée après votre accord : ${money(action.amountMinor)}${due}. Référence ${String(result.debtId || '').slice(0, 8)}.`
        : `تم تسجيل دين الزبون بعد موافقتك: ${money(action.amountMinor)}${due}. رقم السجل ${String(result.debtId || '').slice(0, 8)}.`;
  }
  if (action.type === 'create_product_and_purchase') {
    const total = Number(action.quantity) * Number(action.unitCostMinor);
    return `اكتمل التنفيذ: أُضيف المنتج «${action.name}» وسُجل شراء ${action.quantity} وحدة. إجمالي الشراء ${money(total)}، ورصيد المخزون الآن ${action.quantity}. رقم الفاتورة ${String(result.purchaseId || '').slice(0, 8)}.`;
  }
  if (action.type === 'record_purchase' || action.type === 'record_sale') {
    const quantity = action.items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
    const total = action.items.reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.unitPriceMinor || 0), 0);
    const label = action.type === 'record_purchase' ? 'شراء' : 'بيع';
    return `اكتمل التنفيذ: سُجلت عملية ${label} بعد موافقتك، بإجمالي ${money(total)} وكمية ${quantity} وحدة. رقم العملية ${String(result.recordId || '').slice(0, 8)}.`;
  }
  if (action.type === 'create_product') return `اكتمل التنفيذ: أُضيف المنتج «${action.name}» إلى قائمة المنتجات. تم تحديث لوحة النشاط والمخزون.`;
  if (action.type === 'adjust_stock') return `اكتمل التنفيذ: تم تعديل رصيد «${actionProductName(action.productId)}» بمقدار ${action.delta > 0 ? '+' : ''}${action.delta}.`;
  if (action.type === 'void_sale' || action.type === 'void_purchase') return `اكتمل التنفيذ: أُلغي السجل ${String(result.recordId || action.recordId || '').slice(0, 8)} مع الاحتفاظ بأثره في سجل التدقيق.`;
  return 'اكتمل التنفيذ بعد موافقتك. تم تحديث بيانات النشاط.';
}
function completeActionCard(card, queued = false) {
  if (!card) return;
  card.classList.remove('is-pending');
  card.classList.add(queued ? 'is-queued' : 'is-complete');
  const status = card.querySelector('.action-card-status');
  if (status) status.textContent = queued ? 'محفوظ محلياً · ينتظر تأكيد الخادم' : 'تم التنفيذ بنجاح';
  const button = card.querySelector('button');
  if (button) { button.disabled = true; button.textContent = queued ? 'بانتظار المزامنة' : 'تم التنفيذ'; }
}
function addCompletionMessage(message) {
  const node = document.createElement('div');
  node.className = 'agent-completion';
  node.setAttribute('role', 'status');
  node.textContent = message;
  $('#agentConversation').append(node);
  scrollAgentConversationToLatest();
}
async function applyAction(event) {
  event.preventDefault();
  if (actionSubmitInProgress || !pendingAction) return;
  const values = Object.fromEntries(new FormData(event.currentTarget));
  let action;
  if (pendingAction.type === 'update_store_settings') {
    action = { type: pendingAction.type };
    if (pendingAction.displayName !== undefined) action.displayName = values.displayName;
  } else if (pendingAction.type === 'record_debt') {
    action = { type: 'record_debt', debtorName: values.debtorName, debtorPhone: values.debtorPhone,
      amountMinor: Math.round(Number(values.amountDzd) * 100), dueAt: values.dueAt || null, note: values.note };
  } else if (pendingAction.type === 'create_product_and_purchase') {
    action = { type: pendingAction.type, name: values.name, description: values.description, sku: values.sku,
      unitCode: values.unitCode, quantity: Number(values.quantity), unitCostMinor: Math.round(Number(values.unitCost) * 100),
      retailPriceMinor: Math.round(Number(values.retailPrice) * 100),
      wholesalePriceMinor: values.wholesalePrice === '' ? null : Math.round(Number(values.wholesalePrice) * 100),
      supplierName: values.supplierName, occurredAt: localDateTimeToIso(values.occurredAt) };
  } else if (pendingAction.type === 'create_product') {
    const wholesale = values.wholesalePrice === '' ? null : Math.round(Number(values.wholesalePrice) * 100);
    action = { type: 'create_product', name: values.name, description: values.description, sku: values.sku,
      unitCode: values.unitCode, stock: Number(values.stock), retailPriceMinor: Math.round(Number(values.retailPrice) * 100),
      wholesalePriceMinor: wholesale, costPriceMinor: values.costPrice === '' ? null : Math.round(Number(values.costPrice) * 100) };
  } else if (pendingAction.type === 'adjust_stock') action = { ...pendingAction, delta: Number(values.delta), note: values.note };
  else if (pendingAction.type === 'update_product') {
    action = { type: pendingAction.type, productId: pendingAction.productId };
    if (pendingAction.name !== undefined) action.name = values.name;
    if (pendingAction.description !== undefined) action.description = values.description;
    if (pendingAction.sku !== undefined) action.sku = values.sku;
    if (pendingAction.unitCode !== undefined) action.unitCode = values.unitCode;
    if (pendingAction.retailPriceMinor !== undefined) action.retailPriceMinor = Math.round(Number(values.retailPrice) * 100);
    if (pendingAction.wholesalePriceMinor !== undefined) action.wholesalePriceMinor = values.wholesalePrice === '' ? null : Math.round(Number(values.wholesalePrice) * 100);
    if (pendingAction.costPriceMinor !== undefined) action.costPriceMinor = values.costPrice === '' ? null : Math.round(Number(values.costPrice) * 100);
  } else if (pendingAction.type === 'record_sale' || pendingAction.type === 'record_purchase') {
    action = { type: pendingAction.type, occurredAt: localDateTimeToIso(values.occurredAt),
      ...(pendingAction.type === 'record_sale' ? { customerType: pendingAction.customerType || posSaleMode } : {}),
      items: pendingAction.items.map((item, index) => ({
        productId: item.productId, quantity: Number(values[`quantity_${index}`]), unitPriceMinor: Math.round(Number(values[`unitPrice_${index}`]) * 100),
      })) };
    if (pendingAction.type === 'record_purchase') action.supplierName = values.supplierName;
  } else if (pendingAction.type === 'void_sale' || pendingAction.type === 'void_purchase') {
    action = { type: pendingAction.type, recordId: pendingAction.recordId };
  } else action = { type: pendingAction.type, productId: pendingAction.productId };
  if (offlineMode && action.type === 'record_debt') {
    $('#actionError').hidden = false;
    $('#actionError').textContent = debtText('offline');
    return;
  }
  if (offlineMode && action.type === 'update_store_settings') {
    $('#actionError').hidden = false;
    $('#actionError').textContent = 'إعدادات المتجر الحساسة تحتاج اتصالاً آمناً. لم يُنفّذ أي تغيير.';
    return;
  }
  if (actionSubmitInProgress) return;
  actionSubmitInProgress = true;
  const submitButton = $('#productForm button[type="submit"]');
  const dialogButtons = [submitButton, $('#dialogClose'), $('#actionCancel')].filter(Boolean);
  dialogButtons.forEach(button => { button.disabled = true; });
  $('#productDialog').setAttribute('aria-busy', 'true');
  try {
    let result;
    if (action.type === 'record_sale' || action.type === 'record_purchase') {
      if (!offlineMode && navigator.onLine) {
        const invoiceId = pendingAction.cloudInvoiceId || (pendingAction.cloudInvoiceId = crypto.randomUUID());
        const cloudResult = await submitInvoiceToCloud(action, invoiceId, pendingAction);
        result = { recordId: invoiceId, queued: false, blocked: false, cloudConfirmed: true, revision: cloudResult.revision };
      } else {
        const invoiceId = pendingAction.outboxInvoiceId || (pendingAction.outboxInvoiceId = crypto.randomUUID());
        await enqueueInvoiceForSync(action, invoiceId);
        const syncResult = await syncInvoiceOutbox();
        const outbox = await readInvoiceOutbox();
        const stillQueued = outbox.invoices.some(invoice => invoice.invoiceId === invoiceId);
        result = { recordId: invoiceId, queued: stillQueued, blocked: stillQueued && Boolean(outbox.activeBatch?.blocked) };
        if (result.queued) { await refreshWorkspaceProductProjection(); await mergePendingInvoiceRecords(); }
        if (syncResult.state === 'blocked' && result.blocked) $('#actionError').textContent = outboxCopy[outboxLocale()].blockedError;
      }
    } else if (['void_sale', 'void_purchase'].includes(action.type) && !offlineMode && navigator.onLine) {
      const cloudResult = await submitMerchantActionToCloud(action, pendingAction);
      result = { ...cloudResult, queued: false, blocked: false, cloudConfirmed: true };
    } else if (['create_product', 'create_product_and_purchase', 'update_product', 'archive_product', 'adjust_stock', 'void_sale', 'void_purchase'].includes(action.type)) {
      if (action.type === 'create_product' || action.type === 'create_product_and_purchase') {
        action.productId = pendingAction.outboxProductId || (pendingAction.outboxProductId = crypto.randomUUID());
        if (action.type === 'create_product_and_purchase') action.purchaseId = pendingAction.outboxPurchaseId || (pendingAction.outboxPurchaseId = crypto.randomUUID());
      }
      const actionId = pendingAction.outboxActionId || (pendingAction.outboxActionId = crypto.randomUUID());
      await enqueueMerchantAction(action, actionId);
      await refreshWorkspaceProductProjection(); await mergePendingInvoiceRecords();
      const syncResult = await syncInvoiceOutbox();
      const outbox = await readInvoiceOutbox();
      const queuedAction = (outbox.pendingActions || []).find(entry => entry.actionId === actionId);
      result = { actionId, queued: Boolean(queuedAction), blocked: queuedAction?.state === 'blocked' };
      if (syncResult.state === 'blocked' && result.blocked) $('#actionError').textContent = 'تعذر اعتماد الإجراء بسبب تعارض في بيانات الخادم. راجعه قبل إعادة الإرسال.';
    } else {
      if (action.type === 'record_debt') action.requestId = pendingAction.debtRequestId || (pendingAction.debtRequestId = crypto.randomUUID());
      const response = await request('/api/merchant/agent/action', { method: 'POST', body: { action } });
      result = await response.json();
      if (!response.ok) { $('#actionError').hidden = false; $('#actionError').textContent = result.error === 'stock_conflict' ? 'تغيّر المخزون قبل تنفيذ الطلب أو أن الكمية المتاحة غير كافية. حدّث البيانات وراجع الإجراء.' : 'لم يتم تنفيذ التغيير. راجع المدخلات وحاول مجدداً.'; return; }
    }
    const completedAction = { ...action, source: pendingAction.source };
    const completedCard = pendingActionCard;
    $('#productDialog').close(); pendingAction = null; pendingActionCard = null;
    const confirmationText = result.queued ? (result.blocked ? outboxCopy[outboxLocale()].blockedError
      : ['record_sale', 'record_purchase'].includes(action.type) ? outboxCopy[outboxLocale()].queued : outboxCopy[outboxLocale()].queuedAction)
      : ['void_sale', 'void_purchase'].includes(action.type) ? 'أكّد الخادم إلغاء الفاتورة وتحديث أثرها على المخزون.'
        : 'تم حفظ التغيير بنجاح.';
    toast(confirmationText, Boolean(result.blocked));
    await loadOverview();
    if (completedAction.type === 'record_debt') await loadMerchantDebts();
    if (completedCard) completeActionCard(completedCard, result.queued);
    if (completedAction.source === 'agent') addCompletionMessage(result.queued ? confirmationText : actionCompletionText(completedAction, result));
    if (completedAction.source === 'pos_sale') {
      posCart.clear();
      renderPosSavedReceipt(completedAction, result);
      renderPosCart();
    }
    if (completedAction.source === 'purchase_form') {
      $('#operationLines').replaceChildren();
      $('#operationForm').reset();
      $('#posPurchaseMode').hidden = true;
      $('#purchaseFormToggle').setAttribute('aria-expanded', 'false');
      updateOperationTotal();
    }
  } catch (error) {
    if (error?.message === 'invoice_cloud_session_expired') {
      $('#productDialog').close(); pendingAction = null; pendingActionCard = null;
      showLogin('انتهت الجلسة السحابية قبل تأكيد المبيعة. سجّل الدخول مجدداً؛ لم نحفظها كعملية محلية.');
      return;
    }
    if (error?.message === 'invoice_cloud_status_unknown' || error?.message === 'invoice_revision_conflict'
      || error?.message?.startsWith('invoice_cloud_rejected:')) {
      const code = error.message.startsWith('invoice_cloud_rejected:') ? error.message.slice('invoice_cloud_rejected:'.length) : error.message;
      $('#actionError').hidden = false;
      $('#actionError').textContent = code === 'invoice_cloud_status_unknown'
        ? 'تعذّر تأكيد نتيجة الخادم. لم نحفظ المبيعة محلياً؛ تحقّق من سجل المبيعات قبل إعادة المحاولة.'
        : code === 'invoice_revision_conflict'
          ? 'تغيّرت بيانات المتجر أثناء التسجيل. حدّث الصفحة وراجع سجل المبيعات والمخزون قبل المحاولة مجدداً.'
          : invoiceCloudRejectionMessage(code);
      return;
    }
    if (error?.message === 'merchant_action_cloud_session_expired') {
      $('#productDialog').close(); pendingAction = null; pendingActionCard = null;
      showLogin('انتهت الجلسة السحابية قبل تأكيد الإلغاء. سجّل الدخول مجدداً؛ لم نحفظ الإلغاء محلياً.');
      return;
    }
    if (error?.message === 'merchant_action_cloud_status_unknown' || error?.message === 'merchant_action_revision_conflict'
      || error?.message?.startsWith('merchant_action_cloud_rejected:')) {
      const code = error.message.startsWith('merchant_action_cloud_rejected:')
        ? error.message.slice('merchant_action_cloud_rejected:'.length) : error.message;
      $('#actionError').hidden = false;
      $('#actionError').textContent = code === 'merchant_action_cloud_status_unknown'
        ? 'تعذّر تأكيد نتيجة الخادم. لم نحفظ الإلغاء محلياً؛ تحقق من حالة الفاتورة قبل إعادة المحاولة. ستُعاد المحاولة بنفس المعرّف لمنع التكرار.'
        : code === 'merchant_action_revision_conflict'
          ? 'تغيّرت بيانات السحابة أثناء الإلغاء. لم يُحفظ محلياً؛ حدّث سجل الفواتير وتحقق من حالتها قبل المحاولة مجدداً.'
          : code === 'stock_conflict'
            ? 'تعذّر إلغاء الفاتورة لأن المخزون تغيّر ولا يمكن عكس أثرها بأمان. لم يُحفظ الإلغاء محلياً.'
            : 'رفض الخادم إلغاء الفاتورة. لم يُحفظ الإلغاء محلياً؛ حدّث السجل وتحقق من حالة الفاتورة.';
      return;
    }
    if (['local_encryption_locked', 'local_encryption_migration_required'].includes(error?.message)) {
      $('#productDialog').close(); pendingAction = null; pendingActionCard = null;
      showLogin('يلزم تسجيل الدخول بكلمة مرور الحساب لتفعيل التشفير المحلي. لم يُؤكَّد هذا التغيير؛ بعد الدخول راجع قائمة العمليات قبل إعادة إدخاله.');
      return;
    }
    $('#actionError').hidden = false;
    $('#actionError').textContent = error?.message?.startsWith('indexeddb_') || error?.message === 'merchant_store_unavailable'
      ? outboxCopy[outboxLocale()].unavailable
      : 'تعذّر الاتصال أو الحفظ محلياً. لم يتم تأكيد تنفيذ التغيير.';
  } finally {
    actionSubmitInProgress = false;
    dialogButtons.forEach(button => { button.disabled = false; });
    $('#productDialog').removeAttribute('aria-busy');
  }
}
async function startVoice() {
  if (offlineMode) return toast('خدمة الصوت تحتاج اتصالاً بالإنترنت.', true);
  if (stopVoiceRecording) { stopVoiceRecording(); return; }
  if (pendingAudioDraft) return;
  if (!window.isSecureContext) return toast('يلزم اتصال HTTPS لتفعيل طلب إذن الميكروفون من المتصفح.', true);
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('التسجيل الصوتي غير مدعوم في هذا المتصفح.', true);
  $('#voiceStatus').textContent = 'جارٍ طلب إذن الميكروفون من نافذة المتصفح…';
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
    const mimeType = candidates.find(type => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const session = { chunks: [], startedAt: 0, stoppedAt: 0, clock: 0 };
    mediaRecorder = recorder;
    const stopSession = () => {
      if (recorder.state !== 'recording') return;
      session.stoppedAt = performance.now();
      recorder.stop();
    };
    stopVoiceRecording = stopSession;
    recorder.ondataavailable = event => { if (event.data.size) session.chunks.push(event.data); };
    recorder.onstart = () => {
      if (session.stoppedAt) return;
      session.startedAt = performance.now();
      clearInterval(session.clock);
      session.clock = setInterval(() => {
        const seconds = Math.floor((performance.now() - session.startedAt) / 1000);
        $('#voiceStatus').textContent = `يسجل الآن · ${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')} — اضغط للإيقاف والاستماع قبل الإرسال.`;
      }, 250);
    };
    recorder.onstop = async () => {
      stream.getTracks().forEach(track => track.stop());
      clearInterval(session.clock);
      if (mediaRecorder === recorder) mediaRecorder = null;
      if (stopVoiceRecording === stopSession) stopVoiceRecording = null;
      $('#voiceButton').classList.remove('recording');
      $('#voiceButton').disabled = true;
      $('#voiceButton').innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"></rect><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 18v3m-4 0h8"></path></svg>';
      $('#voiceButton').setAttribute('aria-label', 'تسجيل رسالة صوتية');
      const recordingEndedAt = session.stoppedAt || performance.now();
      const recordingStartedAt = session.startedAt || recordingEndedAt;
      const recordedSeconds = Math.max(0, (recordingEndedAt - recordingStartedAt) / 1000);
      const blob = new Blob(session.chunks, { type: recorder.mimeType || 'audio/webm' });
      session.chunks.length = 0;
      if (!blob.size || blob.size > 8 * 1024 * 1024) {
        $('#voiceButton').disabled = false;
        $('#voiceStatus').textContent = 'الرسالة الصوتية فارغة أو أكبر من الحد المسموح.';
        return;
      }
      $('#voiceStatus').textContent = 'جارٍ تجهيز التسجيل وقياس مدته الفعلية…';
      const decodedAudio = await decodeRecordedAudioDuration(blob, recordedSeconds);
      prepareAudioDraft(blob, decodedAudio?.seconds ?? recordedSeconds, decodedAudio === null ? 'elapsed' : 'decoded', decodedAudio?.previewBlob ?? null);
    };
    recorder.start();
    session.startedAt = performance.now();
    session.stoppedAt = 0;
    $('#voiceButton').classList.add('recording');
    $('#voiceButton').innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2"></rect></svg>';
    $('#voiceButton').setAttribute('aria-label', 'إيقاف التسجيل');
    $('#voiceStatus').textContent = 'يسجل الآن · ٠:٠٠ — اضغط لإيقاف التسجيل والاستماع إليه قبل الإرسال.';
  } catch (error) {
    const name = error?.name;
    const message = name === 'NotAllowedError' || name === 'SecurityError'
      ? 'لم يمنح المتصفح إذن الميكروفون. اضغط «سماح» في نافذة الإذن التي تظهر من المتصفح.'
      : name === 'NotFoundError' ? 'لم يتم العثور على ميكروفون متاح.'
        : name === 'NotReadableError' ? 'الميكروفون مشغول أو يتعذر تشغيله الآن.'
          : 'تعذّر تشغيل الميكروفون.';
    toast(message, true);
  }
}
async function sendAudio(draft) {
  if (!draft || draft !== pendingAudioDraft) return;
  const sendButton = draft.actions?.querySelector('.voice-draft-send');
  const discardButton = draft.actions?.querySelector('.voice-draft-discard');
  if (sendButton?.disabled) return;
  if (sendButton) sendButton.disabled = true;
  if (discardButton) discardButton.disabled = true;
  const pending = addThinkingMessage();
  $('#voiceStatus').textContent = 'جارٍ تفريغ الرسالة الصوتية وإعداد الرد…';
  try {
    const response = await request('/api/merchant/agent/audio', { method: 'POST', body: draft.blob, headers: {
      'Content-Type': draft.blob.type.split(';')[0] || 'audio/webm',
      'X-Agent-History': encodeConversationHeader(),
    } });
    const result = await response.json(); removeThinkingMessage(pending);
    setAgentUsage(result.aiUsage);
    if (response.status === 429 && result.error === 'daily_message_limit_reached') { addChatMessage(dailyLimitMessage(result.aiUsage), 'assistant'); return; }
    if (!response.ok) { addChatMessage(result.error === 'transcription_unavailable' ? 'تعذّر تفريغ الصوت حالياً. جرّب الكتابة أو أعد المحاولة لاحقاً.' : 'تعذّر معالجة الرسالة الصوتية.', 'assistant'); return; }
    draft.actions?.remove(); pendingAudioDraft = null; $('#voiceButton').disabled = false;
    const assistantText = result.message || 'تمت مراجعة سؤالك.';
    const responseNode = addChatMessage(assistantText, 'assistant');
    const userText = result.transcript || 'رسالة صوتية';
    const proposedActions = result.proposedActions || (result.proposedAction ? [result.proposedAction] : []);
    rememberTurn(userText, proposedActions.length
      ? `${assistantText} ${proposedActions.map(action => `${actionLabel(action)} ${actionDetails(action)}`).join('؛ ')}` : assistantText);
    proposedActions.forEach((action, index) => showActionCard(responseNode, action, proposedActions.length > 1 ? { index, total: proposedActions.length } : null));
    $('#voiceStatus').textContent = 'انتهت معالجة الرسالة.';
  } catch {
    removeThinkingMessage(pending); addChatMessage('تعذّر الاتصال بخدمة الصوت.', 'assistant');
  } finally {
    if (pendingAudioDraft === draft) {
      if (sendButton) sendButton.disabled = false;
      if (discardButton) discardButton.disabled = false;
    }
  }
}

$('#paymentSentButton').addEventListener('click', async event => {
  const button = event.currentTarget; button.disabled = true;
  try {
    const response = await request('/api/merchant/payment/whatsapp-request', { method: 'POST', body: {} });
    if (response.ok) { $('#paymentPendingStatus').hidden = false; button.hidden = true; }
    else if (response.status === 401) showLogin('انتهت الجلسة. سجّل الدخول مجدداً.');
    else toast('تعذّر إرسال الإشعار. حاول مجدداً.', true);
  } catch { toast('تعذّر الاتصال. حاول مجدداً.', true); }
  finally { button.disabled = false; }
});
$('#refreshAccessButton').addEventListener('click', () => { void restoreSession(); });
$('#paymentLogoutButton').addEventListener('click', async () => {
  try { await clearOfflineAuthorization(); } catch { /* cached records are intentionally preserved */ }
  try { await request('/api/merchant/logout', { method: 'POST', body: {} }); } catch {}
  csrfToken = ''; location.reload();
});
$('#merchantLoginForm').addEventListener('submit', async event => {
  event.preventDefault(); const button = event.submitter; button.disabled = true; $('#loginError').hidden = true;
  const password = $('#merchantPassword').value;
  try {
    const response = await request('/api/merchant/login', { method: 'POST', body: { slug: pageSlug, password } });
    const result = await response.json();
    if (!response.ok) { $('#loginError').hidden = false; $('#loginError').textContent = result.error === 'too_many_attempts' ? 'محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.' : 'الرابط أو كلمة المرور غير صحيحة.'; }
    else { csrfToken = result.csrfToken; explicitLoginPending = true; await restoreSession(password); }
  } catch {
    await showCloudUnavailable(navigator.onLine
      ? 'تعذّر الوصول إلى خادم تسجيل الدخول رغم أن جهازك يظهر متصلاً. تحقق من اتصال الموقع بالخادم وأعد المحاولة.'
      : 'لا يوجد اتصال بالخادم حالياً. أعد الاتصال بالإنترنت لتسجيل الدخول، أو افتح النسخة المحلية إن كانت متاحة.');
  }
  finally { $('#merchantPassword').value = ''; button.disabled = false; }
});
$('#agentForm').addEventListener('submit', async event => { event.preventDefault(); if (agentBusy) return; const message = $('#agentMessage').value.trim(); if (!message) return; $('#agentMessage').value = ''; $('#agentMessage').style.height = ''; await askAgent(message); });
$('#agentMessage').addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); $('#agentForm').requestSubmit(); }
});
$('#agentMessage').addEventListener('input', event => {
  const field = event.currentTarget;
  field.style.height = 'auto';
  field.style.height = `${Math.min(field.scrollHeight, 145)}px`;
});
document.querySelectorAll('[data-agent-prompt]').forEach(button => button.addEventListener('click', () => {
  const field = $('#agentMessage');
  field.value = button.dataset.agentPrompt;
  field.style.height = 'auto';
  field.style.height = `${Math.min(field.scrollHeight, 145)}px`;
  $('#agentForm').requestSubmit();
}));
$('#agentNewConversation').addEventListener('click', () => {
  if ($('#productDialog').open && pendingAction?.source === 'agent') {
    $('#productDialog').close();
    pendingAction = null; pendingActionCard = null;
  }
  agentHistory = [];
  const conversation = $('#agentConversation');
  conversation.replaceChildren($('#agentWelcome'));
  $('#agentWelcome').hidden = false;
  $('#agentMessage').value = '';
  $('#agentMessage').style.height = '';
  $('#agentMessage').focus();
  $('#voiceStatus').innerHTML = '<span aria-hidden="true">⌑</span> صوتك يُفرّغ لمعالجته ولا يُحفظ كتسجيل.';
});
$('#voiceButton').addEventListener('click', startVoice);
window.addEventListener('pagehide', () => { for (const url of voiceObjectUrls) URL.revokeObjectURL(url); voiceObjectUrls.clear(); });
$('#productForm').addEventListener('submit', applyAction);
$('#posRetailMode').addEventListener('click', () => setPosSaleMode('retail'));
$('#posWholesaleMode').addEventListener('click', () => setPosSaleMode('wholesale'));
$('#purchaseFormToggle').addEventListener('click', () => {
  const formPanel = $('#posPurchaseMode');
  const open = formPanel.hidden;
  formPanel.hidden = !open;
  $('#purchaseFormToggle').setAttribute('aria-expanded', String(open));
  if (!open) return;
  $('#operationType').value = 'record_purchase';
  setOperationType();
  if (!$('#operationLines').children.length) addOperationLine();
  $('#operationDate').value = localDateInputValue();
  formPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
});
$('#posCompleteSale').addEventListener('click', () => {
  const items = [...posCart.entries()].map(([productId, line]) => ({
    productId, quantity: line.quantity, unitPriceMinor: posProductPrice(workspaceProducts.find(product => product.product_id === productId)),
  }));
  if (!items.length || items.some(item => !Number.isFinite(item.unitPriceMinor))) return;
  openActionDialog({ type: 'record_sale', source: 'pos_sale', occurredAt: new Date().toISOString(), customerType: posSaleMode, items });
});
$('#posNewSale').addEventListener('click', () => {
  posCart.clear(); $('#posReceiptSaved').hidden = true; $('#posInvoiceDraft').hidden = false;
  $('.pos-catalog').hidden = workspaceProducts.length === 0;
  $('#posModebar').hidden = workspaceProducts.length === 0;
  renderPosCart();
});
$('#addOperationLine').addEventListener('click', () => { addOperationLine(); setOperationType(); });
$('#operationLines').addEventListener('input', updateOperationTotal);
$('#operationForm').addEventListener('submit', event => {
  event.preventDefault();
  const type = $('#operationType').value;
  const items = [...document.querySelectorAll('[data-operation-line]')].map(line => ({
    productId: line.querySelector('.operation-product').value,
    quantity: Number(line.querySelector('.operation-quantity').value),
    unitPriceMinor: Math.round(Number(line.querySelector('.operation-price').value) * 100),
  }));
    const action = { type, occurredAt: localDateTimeToIso($('#operationDate').value), items, source: 'purchase_form' };
    if (type === 'record_purchase') action.supplierName = $('#supplierField input').value.trim() || defaultSupplierName();
    openActionDialog(action);
});
$('#productDialog').addEventListener('cancel', event => { if (actionSubmitInProgress) event.preventDefault(); });
$('#dialogClose').addEventListener('click', () => { if (!actionSubmitInProgress) $('#productDialog').close(); });
$('#actionCancel').addEventListener('click', () => { if (!actionSubmitInProgress) $('#productDialog').close(); });
$('#localDataUnlockButton').addEventListener('click', async () => {
  $('#merchantApp').hidden = true; $('#authScreen').hidden = false;
  $('#merchantLoginForm').hidden = true; $('#offlineUnlockForm').hidden = true;
  $('#offlineLoginNotice').hidden = true;
  $('#localUnlockCancelButton').hidden = false;
  try {
    if (!await hydrateOfflineWorkspace()) throw new Error('local_encrypted_data_unavailable');
    $('#localUnlockCancelButton').hidden = false;
    $('#offlinePassword').focus();
  } catch {
    $('#localUnlockCancelButton').hidden = true;
    $('#authScreen').hidden = true; $('#merchantApp').hidden = false;
    toast('تعذّر فتح البيانات المحلية؛ بقيت محفوظة كما هي.', true);
  }
});
$('#localUnlockCancelButton').addEventListener('click', () => {
  $('#localUnlockCancelButton').hidden = true;
  $('#authScreen').hidden = true; $('#merchantApp').hidden = false;
});
$('#lockOfflineButton').addEventListener('click', async () => {
  try {
    await setOfflineLocked(true);
    clearTimeout(accessTimer); offlineMode = false; csrfToken = '';
    $('#merchantApp').hidden = true; $('#paymentGate').hidden = true; $('#authScreen').hidden = false;
    await hydrateOfflineWorkspace();
  } catch { toast('تعذّر قفل الجلسة محلياً؛ بياناتك لم تُمسح.', true); }
});
$('#logoutButton').addEventListener('click', async () => {
  try { await clearOfflineAuthorization(); } catch { /* retain dashboard data and outbox */ }
  try { await request('/api/merchant/logout', { method: 'POST', body: {} }); } catch {}
  csrfToken = ''; location.reload();
});
document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => selectView(button.dataset.view)));
$('#debtsRefreshButton').addEventListener('click', () => void loadMerchantDebts());
$('#debtCreateForm').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = form.querySelector('button[type="submit"]');
  const amountMinor = parseDzdInput(form.elements.amountDzd.value);
  if (!amountMinor) return toast(debtText('invalidAmount'), true);
  if (offlineMode || !navigator.onLine) return toast(debtText('offline'), true);
  submit.disabled = true;
  $('#debtFormStatus').textContent = debtText('saving');
  try {
    const response = await request('/api/merchant/debts', { method: 'POST', body: {
      requestId: crypto.randomUUID(), debtorName: form.elements.debtorName.value.trim(),
      debtorPhone: form.elements.debtorPhone.value.trim(), amountMinor,
      dueAt: form.elements.dueAt.value || '', note: form.elements.note.value.trim(),
    } });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'debt_create_failed');
    form.reset();
    $('#debtFormStatus').textContent = debtText('saved');
    await loadMerchantDebts();
  } catch (error) {
    $('#debtFormStatus').textContent = error.message === 'idempotency_key_reused' ? debtText('idempotency') : debtText('requestError');
  } finally { submit.disabled = false; }
});
$('#debtPaymentForm').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = form.querySelector('button[type="submit"]');
  const amountMinor = parseDzdInput(form.elements.amountDzd.value);
  if (!amountMinor) { $('#debtPaymentError').textContent = debtText('invalidAmount'); $('#debtPaymentError').hidden = false; return; }
  if (offlineMode || !navigator.onLine) { $('#debtPaymentError').textContent = debtText('offline'); $('#debtPaymentError').hidden = false; return; }
  const debtId = form.elements.debtId.value;
  submit.disabled = true;
  $('#debtPaymentError').hidden = true;
  try {
    const response = await request(`/api/merchant/debts/${encodeURIComponent(debtId)}/payments`, { method: 'POST', body: {
      requestId: crypto.randomUUID(), amountMinor,
    } });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'debt_payment_failed');
    $('#debtPaymentDialog').close();
    form.reset();
    await loadMerchantDebts();
    toast(debtText('paymentSaved'));
  } catch (error) {
    $('#debtPaymentError').textContent = error.message === 'payment_exceeds_balance' ? debtText('paymentConflict')
      : error.message === 'idempotency_key_reused' ? debtText('idempotency') : debtText('requestError');
    $('#debtPaymentError').hidden = false;
  } finally { submit.disabled = false; }
});
$('#debtPaymentClose').addEventListener('click', () => $('#debtPaymentDialog').close());
$('#debtPaymentCancel').addEventListener('click', () => $('#debtPaymentDialog').close());
document.querySelectorAll('.record-pager [data-page-direction]').forEach(button => button.addEventListener('click', () => {
  const pager = button.closest('.record-pager');
  const table = pager.dataset.table;
  const direction = button.dataset.pageDirection === 'next' ? 1 : -1;
  tablePages[table] = Math.max(0, tablePages[table] + direction);
  renderTablePage(table);
}));
window.addEventListener('merchant:languagechange', () => {
  if (!$('#merchantApp').hidden) void loadOverview();
  if (currentView === 'debts') renderMerchantDebts();
  void updateInvoiceOutboxStatus();
});
document.querySelectorAll('[data-analytics-range]').forEach(button => button.addEventListener('click', () => void loadAnalyticsRange(button.dataset.analyticsRange)));
$('#newProductButton').addEventListener('click', () => openActionDialog({ type: 'create_product', name: '', sku: '', stock: 0, retailPriceMinor: 0, wholesalePriceMinor: null }));
$('#inventoryAddButton').addEventListener('click', () => openActionDialog({ type: 'create_product', name: '', sku: '', stock: 0, retailPriceMinor: 0, wholesalePriceMinor: null }));
$('#merchantSettingsButton').addEventListener('click', () => openActionDialog({ type: 'update_store_settings',
  displayName: storeInfo?.displayName || '' }));
$('#menuButton').addEventListener('click', () => { $('#merchantSidebar').classList.add('open'); $('#mobileBackdrop').hidden = false; });
$('#mobileBackdrop').addEventListener('click', () => { $('#merchantSidebar').classList.remove('open'); $('#mobileBackdrop').hidden = true; });
$('#invoiceSyncNow').addEventListener('click', () => void syncInvoiceOutbox());
$('#invoiceSyncDiscard').addEventListener('click', () => void discardBlockedInvoiceBatch());
$('#actionOutboxDiscard').addEventListener('click', () => void discardBlockedMerchantActions());
$('#invoiceExportJson').addEventListener('click', () => void exportPendingInvoiceBackup('json'));
$('#invoiceExportCsv').addEventListener('click', () => void exportPendingInvoiceBackup('csv'));
window.addEventListener('online', () => { void restoreSession(); });
window.addEventListener('offline', () => void updateInvoiceOutboxStatus());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && navigator.onLine && csrfToken) void syncInvoiceOutbox();
});
$('#footerYear').textContent = String(new Date().getFullYear());
window.addEventListener('merchant:languagechange', () => {
  if (storeInfo && !$('#merchantApp').hidden) void loadOverview();
});
void registerMerchantServiceWorker();
restoreSession();
