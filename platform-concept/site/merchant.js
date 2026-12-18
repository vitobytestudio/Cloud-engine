const $ = selector => document.querySelector(selector);
const pageSlug = decodeURIComponent(location.pathname.split('/').filter(Boolean)[1] || '').toLowerCase();
let csrfToken = '';
let accessTimer = 0;
let storeInfo = null;
let pendingAction = null;
let pendingActionCard = null;
let agentBusy = false;
let mediaRecorder = null;
let audioChunks = [];
let pendingAudioDraft = null;
let currentView = 'overview';
let workspaceProducts = [];
let workspaceRevision = null;
let invoiceOutboxDbPromise;
let invoiceOutboxSyncPromise;
const invoiceBatchSize = 20;
const invoiceOutboxDbName = 'sayyer-merchant-invoice-outbox-v1';
const tablePageSize = 50;
const tablePages = { inventory: 0, sales: 0, purchases: 0, stock: 0 };
const tableRecords = { inventory: [], sales: [], purchases: [], stock: [] };
let posSaleMode = 'retail';
let posPendingReceipt = null;
const posCart = new Map();
let recordingStartedAt = 0;
let recordingClock = 0;
const voiceObjectUrls = new Set();
let agentHistory = [];

async function request(path, { method = 'GET', body, headers = {} } = {}) {
  const requestHeaders = new Headers(headers);
  if (body !== undefined && !(body instanceof Blob)) requestHeaders.set('Content-Type', 'application/json');
  if (csrfToken && method !== 'GET') requestHeaders.set('X-CSRF-Token', csrfToken);
  return fetch(path, { method, headers: requestHeaders, body: body instanceof Blob ? body : body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin', cache: 'no-store' });
}
function algiersDateTimeToIso(value) { return new Date(`${value}:00+01:00`).toISOString(); }
function algiersDateInputValue(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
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
  if (message) { $('#loginError').hidden = false; $('#loginError').textContent = message; }
}
function setStore(data) {
  storeInfo = data;
  void updateInvoiceOutboxStatus();
  document.documentElement.dataset.theme = data.theme === 'green' ? 'green' : 'orange';
  const first = [...(data.displayName || 'س')][0];
  $('#storeName').textContent = data.displayName;
  $('#storeAvatar').textContent = first;
  $('#topAvatar').textContent = first;
  $('#crumbStore').textContent = data.displayName;
  $('#welcomeName').textContent = data.displayName;
  $('#trialBadge').textContent = data.status === 'trial' ? `تجربة حتى ${new Intl.DateTimeFormat(dashboardLocale(), { dateStyle: 'medium' }).format(new Date(data.trialEndsAt))}` : 'مساحة التاجر';
  $('#brandLink').href = `/s/${encodeURIComponent(data.slug)}`;
}
const outboxCopy = {
  ar: { idle: 'كل الفواتير متزامنة', pending: count => `بانتظار المزامنة: ${count} فاتورة`, offline: count => `دون اتصال · محفوظ محلياً: ${count} فاتورة`, blocked: error => `تحتاج الفاتورة مراجعة: ${error}`, unavailable: 'التخزين المحلي غير متاح؛ لم تُحفظ الفاتورة.', sync: 'مزامنة الفواتير', remove: 'إزالة المتعارضة', removed: 'أُزيلت الفواتير المتعارضة من قائمة الإرسال. أعد مراجعتها قبل تسجيلها.', queued: 'حُفظت الفاتورة على هذا الجهاز؛ المخزون لن يتغير حتى تأكيد المزامنة.', blockedError: 'حُفظت الفاتورة محلياً لكنها تحتاج مراجعة قبل الإرسال.' },
  en: { idle: 'All invoices are synced', pending: count => `Waiting to sync: ${count} invoice(s)`, offline: count => `Offline · saved locally: ${count} invoice(s)`, blocked: error => `Invoice needs review: ${error}`, unavailable: 'Local storage is unavailable; the invoice was not saved.', sync: 'Sync invoices', remove: 'Remove conflicted', removed: 'Conflicted invoices were removed from the queue. Review them before recording again.', queued: 'Invoice saved on this device; stock will not change until the server confirms it.', blockedError: 'Invoice is saved locally but needs review before sending.' },
  fr: { idle: 'Toutes les factures sont synchronisées', pending: count => `En attente de synchronisation : ${count} facture(s)`, offline: count => `Hors ligne · sauvegardées localement : ${count} facture(s)`, blocked: error => `Facture à vérifier : ${error}`, unavailable: 'Stockage local indisponible ; la facture n’a pas été enregistrée.', sync: 'Synchroniser les factures', remove: 'Retirer les conflits', removed: 'Les factures en conflit ont été retirées. Vérifiez-les avant de les enregistrer à nouveau.', queued: 'Facture enregistrée sur cet appareil ; le stock ne changera qu’après confirmation du serveur.', blockedError: 'Facture enregistrée localement, mais à vérifier avant l’envoi.' },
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
function readInvoiceOutbox(storeSlug = storeInfo?.slug) {
  if (!storeSlug) return Promise.resolve({ storeSlug: '', invoices: [], activeBatch: null });
  return openInvoiceOutbox().then(db => new Promise((resolve, reject) => {
    const transaction = db.transaction('stores', 'readonly');
    const request = transaction.objectStore('stores').get(storeSlug);
    request.onsuccess = () => resolve(request.result || { storeSlug, invoices: [], activeBatch: null });
    request.onerror = () => reject(request.error || new Error('indexeddb_read_failed'));
    transaction.onerror = () => reject(transaction.error || new Error('indexeddb_transaction_failed'));
  }));
}
function updateInvoiceOutbox(mutator, storeSlug = storeInfo?.slug) {
  if (!storeSlug) return Promise.reject(new Error('merchant_store_unavailable'));
  return openInvoiceOutbox().then(db => new Promise((resolve, reject) => {
    const transaction = db.transaction('stores', 'readwrite');
    const objectStore = transaction.objectStore('stores');
    const request = objectStore.get(storeSlug);
    let value;
    let failure;
    request.onsuccess = () => {
      const row = request.result || { storeSlug, invoices: [], activeBatch: null };
      try {
        const result = mutator(row);
        value = result?.value;
        if (result?.save !== false) objectStore.put(row);
      } catch (error) { failure = error; transaction.abort(); }
    };
    request.onerror = () => { failure = request.error; transaction.abort(); };
    transaction.oncomplete = () => resolve(value);
    transaction.onerror = () => reject(failure || transaction.error || new Error('indexeddb_transaction_failed'));
    transaction.onabort = () => reject(failure || transaction.error || new Error('indexeddb_transaction_aborted'));
  }));
}
async function enqueueInvoiceForSync(action, invoiceId) {
  const type = action.type === 'record_sale' ? 'sale' : 'purchase';
  const invoice = { invoiceId, type, occurredAt: action.occurredAt,
    customerType: type === 'sale' ? (action.customerType || 'retail') : undefined, supplierName: type === 'purchase' ? action.supplierName : undefined,
    items: action.items.map(item => ({ productId: item.productId, quantity: item.quantity, unitPriceMinor: item.unitPriceMinor })) };
  return updateInvoiceOutbox(row => {
    const existing = row.invoices.find(item => item.invoiceId === invoiceId);
    if (existing) {
      if (JSON.stringify(existing.invoice) !== JSON.stringify(invoice)) throw new Error('outbox_invoice_id_conflict');
      return { save: false, value: existing };
    }
    row.invoices.push({ invoiceId, invoice, createdAt: new Date().toISOString(), state: 'queued' });
    return { value: invoiceId };
  });
}
async function refreshWorkspaceRevision() {
  const response = await request('/api/merchant/overview');
  if (!response.ok) throw new Error('workspace_refresh_failed');
  const data = await response.json();
  if (data.revision == null || !Number.isSafeInteger(Number(data.revision))) throw new Error('workspace_revision_missing');
  workspaceRevision = Number(data.revision);
  return workspaceRevision;
}
async function createOrReadOutboxBatch() {
  return updateInvoiceOutbox(row => {
    if (row.activeBatch) return { save: false, value: row.activeBatch };
    const invoices = row.invoices.filter(item => item.state === 'queued').slice(0, invoiceBatchSize);
    if (!invoices.length) return { save: false, value: null };
    const body = { batchId: crypto.randomUUID(), requestId: crypto.randomUUID(), baseRevision: workspaceRevision,
      invoices: invoices.map(item => item.invoice) };
    row.activeBatch = { body, invoiceIds: invoices.map(item => item.invoiceId), blocked: null };
    for (const item of invoices) item.state = 'sending';
    return { value: row.activeBatch };
  });
}
async function finishOutboxBatch(batch, { blocked = null, requeue = false } = {}) {
  return updateInvoiceOutbox(row => {
    if (!row.activeBatch || row.activeBatch.body.requestId !== batch.body.requestId) return { save: false };
    if (blocked) { row.activeBatch.blocked = blocked; return { value: row.activeBatch }; }
    if (requeue) {
      for (const item of row.invoices) if (row.activeBatch.invoiceIds.includes(item.invoiceId)) item.state = 'queued';
      row.activeBatch = null;
      return { value: null };
    }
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
  updateInvoiceOutboxStatus();
  toast(outboxCopy[outboxLocale()].removed);
}
async function updateInvoiceOutboxStatus() {
  const statusNode = $('#invoiceSyncStatus');
  const syncButton = $('#invoiceSyncNow');
  const discardButton = $('#invoiceSyncDiscard');
  const panel = $('#invoiceSyncPanel');
  if (!statusNode || !syncButton || !discardButton || !panel) return;
  if (!storeInfo?.slug) { panel.hidden = true; statusNode.textContent = ''; syncButton.hidden = true; discardButton.hidden = true; return; }
  try {
    const row = await readInvoiceOutbox();
    const copy = outboxCopy[outboxLocale()];
    const count = row.invoices.length;
    panel.hidden = count === 0;
    syncButton.hidden = count === 0;
    discardButton.hidden = !row.activeBatch?.blocked;
    syncButton.disabled = !navigator.onLine || Boolean(row.activeBatch?.blocked);
    syncButton.textContent = copy.sync;
    discardButton.textContent = copy.remove;
    statusNode.textContent = row.activeBatch?.blocked ? copy.blocked(row.activeBatch.blocked)
      : count ? (navigator.onLine ? copy.pending(count) : copy.offline(count)) : copy.idle;
    statusNode.dataset.state = row.activeBatch?.blocked ? 'blocked' : count ? 'pending' : 'synced';
  } catch {
    panel.hidden = false;
    statusNode.textContent = outboxCopy[outboxLocale()].unavailable;
    statusNode.dataset.state = 'unavailable';
    syncButton.hidden = true; discardButton.hidden = true;
  }
}
async function syncInvoiceOutbox() {
  if (invoiceOutboxSyncPromise) return invoiceOutboxSyncPromise;
  invoiceOutboxSyncPromise = (async () => {
    if (!storeInfo?.slug || !csrfToken || !navigator.onLine) return { state: 'waiting' };
    let conflicts = 0;
    const committed = [];
    while (navigator.onLine) {
      const queued = await readInvoiceOutbox();
      if (!queued.activeBatch && !queued.invoices.some(invoice => invoice.state === 'queued')) break;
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
        const removed = await finishOutboxBatch(batch);
        committed.push(...(removed || []));
        if (posPendingReceipt && removed?.includes(posPendingReceipt.invoiceId)) {
          setPosReceiptSyncState(false);
          posPendingReceipt = null;
        }
        await loadOverview();
        continue;
      }
      if (response.status === 409 && result.error === 'revision_conflict') {
        workspaceRevision = result.revision != null && Number.isSafeInteger(Number(result.revision))
          ? Number(result.revision) : await refreshWorkspaceRevision();
        await finishOutboxBatch(batch, { requeue: true });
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
    ? new Intl.DateTimeFormat(dashboardLocale(), { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Algiers' }).format(new Date(usage.resetsAt))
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
async function restoreSession() {
  if (!pageSlug || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u.test(pageSlug)) return showLogin('رابط مساحة النشاط غير صالح.');
  try {
    const response = await request('/api/merchant/session');
    const payload = await response.json();
    if (!response.ok || payload.authenticated !== true) return showLogin();
    if (payload.store.slug !== pageSlug) return showLogin('هذه الجلسة تخص مساحة نشاط أخرى. سجّل الدخول من رابطها الخاص.');
    csrfToken = payload.csrfToken;
    setAgentUsage(payload.aiUsage);
    if (!payload.access?.allowed) return showPaymentGate(payload);
    $('#paymentGate').hidden = true;
    showApp(payload.store);
    scheduleAccessCheck(payload.access.endsAt);
    await loadOverview();
    await syncInvoiceOutbox();
  } catch { showLogin('تعذّر الاتصال الآن. حاول مجدداً.'); }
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
  amount.textContent = formatQuantity(product.stock_on_hand);
  cell.append(amount);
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
  const stock = document.createElement('span'); stock.className = `stock-pill${product.stock_on_hand <= 5 ? ' low' : ''}`; stock.textContent = `${formatQuantity(product.stock_on_hand)} ${productUnitLabel(product.unit_code)}`;
  const price = document.createElement('small'); price.textContent = money(product.wholesale_price_minor ?? product.retail_price_minor, product.currency);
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
    timeZone: 'Africa/Algiers', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'short',
  }).format(date);
  const zone = document.createElement('small'); zone.textContent = 'توقيت الجزائر';
  cell.append(time, zone);
  return cell;
}
function createTableRow(table, record) {
  const row = document.createElement('tr');
  const addTextCell = value => { const cell = document.createElement('td'); cell.textContent = value; row.append(cell); };
  if (table === 'inventory') {
    for (const value of [record.name, record.description || '—', record.sku || '—', productUnitLabel(record.unit_code)]) addTextCell(value);
    row.append(stockQuantityCell(record));
    for (const value of [money(record.retail_price_minor, record.currency), money(record.wholesale_price_minor, record.currency),
      record.cost_price_minor == null ? '—' : money(record.cost_price_minor, record.currency)]) addTextCell(value);
    const status = document.createElement('td'); status.innerHTML = '<span class="status-dot">نشط</span>'; row.append(status);
    const actions = document.createElement('td');
    const edit = document.createElement('button'); edit.className = 'row-action'; edit.type = 'button'; edit.textContent = 'تعديل';
    edit.addEventListener('click', () => openActionDialog({ type: 'update_product', productId: record.product_id,
      name: record.name, description: record.description || '', sku: record.sku || '', unitCode: record.unit_code || 'unit',
      retailPriceMinor: record.retail_price_minor, wholesalePriceMinor: record.wholesale_price_minor,
      costPriceMinor: record.cost_price_minor }));
    const adjust = document.createElement('button'); adjust.className = 'row-action'; adjust.type = 'button'; adjust.textContent = 'تعديل المخزون';
    adjust.addEventListener('click', () => openActionDialog({ type: 'adjust_stock', productId: record.product_id, delta: 0, note: '' }));
    const archive = document.createElement('button'); archive.className = 'row-action'; archive.type = 'button'; archive.textContent = 'أرشفة';
    archive.addEventListener('click', () => openActionDialog({ type: 'archive_product', productId: record.product_id }));
    actions.append(edit, adjust, archive); row.append(actions);
  } else if (table === 'sales') {
    addTextCell(record.sale_id.slice(0, 8));
    row.append(operationItemsCell(record));
    addTextCell(record.status === 'completed' ? 'مكتملة' : 'ملغاة');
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
    addTextCell(record.purchase_id.slice(0, 8)); addTextCell(record.supplier_name || '—');
    row.append(operationItemsCell(record));
    addTextCell(record.status === 'received' ? 'مستلمة' : 'ملغاة');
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
  tableBody.replaceChildren(...records.slice(start, start + tablePageSize).map(record => createTableRow(table, record)));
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
function algiersDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const part = key => parts.find(value => value.type === key)?.value || '00';
  return `${part('year')}-${part('month')}-${part('day')}`;
}
function shiftDateKey(key, amount) {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + amount)).toISOString().slice(0, 10);
}
function analyticsBuckets(range, pointMap) {
  const todayKey = algiersDateKey();
  const todayParts = todayKey.split('-').map(Number);
  let currentKeys = [], previousKeys = [], labels = [], tickIndices = [];
  if (range === 'day') {
    const yesterday = shiftDateKey(todayKey, -1);
    const timeParts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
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
    const today = Date.UTC(todayParts[0], todayParts[1] - 1, todayParts[2]);
    const firstDay = Date.UTC(currentYear, 0, 1);
    const daysElapsed = Math.floor((today - firstDay) / 86400000) + 1;
    for (let offset = 0; offset < daysElapsed; offset += 1) {
      const currentDate = new Date(firstDay + offset * 86400000);
      const month = currentDate.getUTCMonth();
      const currentKey = currentDate.toISOString().slice(0, 10);
      current[month] += Number(pointMap.get(currentKey)?.total_minor || 0);
      const previousDate = new Date(Date.UTC(previousYear, month, currentDate.getUTCDate()));
      if (previousDate.getUTCMonth() === month && previousDate.getUTCDate() === currentDate.getUTCDate()) {
        const previousKey = previousDate.toISOString().slice(0, 10);
        previous[month] += Number(pointMap.get(previousKey)?.total_minor || 0);
      }
    }
    labels = Array.from({ length: 12 }, (_, index) => new Intl.DateTimeFormat(dashboardLocale(), { month: 'short', timeZone: 'UTC' })
      .format(new Date(Date.UTC(currentYear, index, 15))));
    tickIndices = [0, 2, 4, 6, 8, 10];
    return { current, previous, labels, tickIndices };
  }
  const values = keys => keys.map(key => Number(pointMap.get(key)?.total_minor || 0));
  return { current: values(currentKeys), previous: values(previousKeys), labels, tickIndices };
}
function drawMerchantChart(report = analyticsReport) {
  const canvas = $('#merchantSalesChart');
  if (!canvas || !report) return;
  const points = new Map((report.points || []).map(point => [point.period_key, point]));
  const series = analyticsBuckets(report.range || selectedAnalyticsRange, points);
  const currentTotal = series.current.reduce((sum, value) => sum + value, 0);
  const previousTotal = series.previous.reduce((sum, value) => sum + value, 0);
  $('#analyticsCurrentTotal').textContent = money(currentTotal);
  $('#analyticsPreviousTotal').textContent = money(previousTotal);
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
  const maxValue = Math.max(1, ...series.current, ...series.previous);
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
  const drawLine = (values, color) => {
    const coords = values.map((value, index) => ({ x: xAt(index), y: yAt(value) }));
    if (!coords.length) return;
    context.beginPath(); context.moveTo(coords[0].x, coords[0].y);
    for (let index = 1; index < coords.length; index += 1) {
      const previous = coords[index - 1], current = coords[index];
      const middleX = (previous.x + current.x) / 2;
      context.quadraticCurveTo(previous.x, previous.y, middleX, (previous.y + current.y) / 2);
      if (index === coords.length - 1) context.lineTo(current.x, current.y);
    }
    context.strokeStyle = color; context.lineWidth = 2.8; context.lineJoin = 'round'; context.lineCap = 'round'; context.stroke();
    for (const point of coords) {
      context.beginPath(); context.arc(point.x, point.y, 3.2, 0, Math.PI * 2);
      context.fillStyle = '#fff'; context.fill(); context.lineWidth = 2; context.strokeStyle = color; context.stroke();
    }
  };
  drawLine(series.previous, '#e99a73');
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
    $('#analyticsChartLoading').hidden = true;
    drawMerchantChart(report);
  } catch {
    if (sequence !== analyticsRequestSequence) return;
    $('#analyticsChartLoading').hidden = true;
    $('#analyticsChartEmpty').textContent = window.MerchantI18n?.t('تعذّر تحميل بيانات هذه الفترة.') || 'تعذّر تحميل بيانات هذه الفترة.';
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
  return new Intl.DateTimeFormat(dashboardLocale(), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Algiers' }).format(date);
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
    stockBadge.textContent = stock <= 0 ? 'نفد المخزون' : `متوفر ${formatQuantity(stock)} ${productUnitLabel(product.unit_code)}`;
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
    const quantity = document.createElement('b'); quantity.className = 'pos-qty-value'; quantity.textContent = String(qty);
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
function renderPosSavedReceipt(action, result, pending = Boolean(result.queued)) {
  $('#posReceiptId').textContent = String(result.recordId || '').slice(0, 8) || '—';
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
function selectView(view) {
  currentView = view;
  window.scrollTo(0, 0);
  const sectionView = view === 'products' ? 'inventory' : view;
  for (const section of document.querySelectorAll('.view-section')) section.hidden = section.id !== `${sectionView}View`;
  for (const button of document.querySelectorAll('.nav-item')) button.classList.toggle('active', button.dataset.view === view);
  const labels = { overview: 'نظرة عامة', sale: 'تسجيل عملية', history: 'سجل المبيعات', analytics: 'التقارير والتحليلات', products: 'المنتجات والأسعار', purchases: 'المشتريات والمخزون', agent: 'وكيل سير' };
  $('#crumbView').textContent = labels[view] || labels.overview;
  $('#merchantSidebar').classList.remove('open'); $('#mobileBackdrop').hidden = true;
  if (view === 'agent') $('#agentMessage').focus();
  if (view === 'analytics') void loadAnalyticsRange(selectedAnalyticsRange);
  if (view === 'purchases' && !$('#posPurchaseMode').hidden) setOperationType();
}
let workspaceSales = [];
async function loadOverview() {
  try {
    const response = await request('/api/merchant/overview');
    if (response.status === 401) return showLogin('انتهت الجلسة. سجّل الدخول مجدداً.');
    if (!response.ok) throw new Error('overview');
    const data = await response.json();
    if (data.revision != null && Number.isSafeInteger(Number(data.revision))) workspaceRevision = Number(data.revision);
    workspaceSales = data.sales || [];
    setStore(data.store);
    $('#metricProducts').textContent = String(data.stats.product_count || 0);
    $('#metricStock').textContent = new Intl.NumberFormat(dashboardLocale(), { maximumFractionDigits: 0 }).format(data.stats.total_stock || 0);
    $('#metricLowStock').textContent = String(data.stats.low_stock_count || 0);
    $('#metricSales').textContent = String(data.summary.completed_sales || 0);
    const products = data.products || [];
    workspaceProducts = [...products].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), dashboardLocale()));
    for (const productId of posCart.keys()) if (!workspaceProducts.some(product => product.product_id === productId)) posCart.delete(productId);
    const hasProducts = products.length > 0;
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
    if (!products.length) {
      $('#productList').innerHTML = '<div class="empty-dashboard">لا توجد منتجات بعد. اطلب من وكيل سير إضافة أول منتج.</div>';
      $('#inventoryEmpty').hidden = false;
    } else {
      $('#inventoryEmpty').hidden = true;
      for (const product of products.slice(0, 6)) $('#productList').append(productRow(product));
    }
    tableRecords.inventory = products;
    tableRecords.stock = products;
    renderTablePage('inventory');
    renderTablePage('stock');
    tableRecords.sales = [...(data.sales || [])].sort((a, b) => String(b.occurred_at).localeCompare(String(a.occurred_at)));
    $('#salesEmpty').hidden = tableRecords.sales.length > 0;
    renderTablePage('sales');
    tableRecords.purchases = data.purchases || [];
    $('#purchaseEmpty').hidden = tableRecords.purchases.length > 0;
    renderTablePage('purchases');
  } catch { toast('تعذّر تحميل لوحة النشاط.', true); }
}
function scrollAgentConversationToLatest() {
  const conversation = $('#agentConversation');
  if (conversation) conversation.scrollTop = conversation.scrollHeight;
}
function addChatMessage(text, who = 'assistant') {
  const welcome = $('#agentWelcome');
  if (welcome) welcome.hidden = true;
  const wrapper = document.createElement('div'); wrapper.className = `agent-message agent-${who}`;
  if (who === 'assistant') { const avatar = document.createElement('span'); avatar.className = 'agent-avatar'; avatar.textContent = '✳'; wrapper.append(avatar); }
  const bubble = document.createElement('p'); bubble.textContent = text; wrapper.append(bubble);
  $('#agentConversation').append(wrapper); scrollAgentConversationToLatest();
  return wrapper;
}
function addThinkingMessage() {
  const wrapper = document.createElement('div'); wrapper.className = 'agent-message agent-assistant agent-pending';
  const avatar = document.createElement('span'); avatar.className = 'agent-avatar'; avatar.textContent = '✳';
  const bubble = document.createElement('p'); bubble.className = 'agent-thinking'; bubble.setAttribute('aria-label', 'وكيل سير يُعِدّ الرد');
  bubble.innerHTML = '<span class="thinking-dot"></span><span class="thinking-dot"></span><span class="thinking-dot"></span><span class="visually-hidden">وكيل سير يُعِدّ الرد</span>';
  wrapper.append(avatar, bubble); $('#agentConversation').append(wrapper);
  scrollAgentConversationToLatest();
  return wrapper;
}
function addAudioMessage(blob, draft = false) {
  const wrapper = document.createElement('div'); wrapper.className = 'agent-message agent-user agent-audio-message';
  const bubble = document.createElement('div'); bubble.className = 'voice-message-bubble';
  const title = document.createElement('span'); title.className = 'voice-message-title'; title.textContent = 'رسالتك الصوتية';
  const audio = document.createElement('audio'); audio.controls = true; audio.preload = 'metadata'; audio.playsInline = true;
  audio.setAttribute('aria-label', 'استمع إلى رسالتك الصوتية');
  audio.addEventListener('error', () => toast('تعذّر تشغيل التسجيل الصوتي في هذا المتصفح.', true));
  const url = URL.createObjectURL(blob); voiceObjectUrls.add(url); audio.src = url;
  bubble.append(title, audio);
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
function prepareAudioDraft(blob) {
  pendingAudioDraft = addAudioMessage(blob, true);
  $('#voiceButton').disabled = true;
  $('#voiceStatus').textContent = 'استمع إلى التسجيل، ثم أرسله أو احذفه.';
}
function addAudioTranscript(messageNode, transcript) {
  if (!transcript) return;
  const details = document.createElement('details'); details.className = 'voice-transcript';
  const summary = document.createElement('summary'); summary.textContent = 'عرض النص الذي التقطه الوكيل';
  const text = document.createElement('p'); text.textContent = transcript;
  details.append(summary, text); messageNode.querySelector('.voice-message-bubble')?.append(details);
}
function actionProductName(productId) { return workspaceProducts.find(product => product.product_id === productId)?.name || 'منتج'; }
function actionLabel(action) {
  const labels = { create_product: `إضافة المنتج «${action.name || ''}»`, create_product_and_purchase: `إضافة «${action.name || ''}» وتسجيل شرائه`, adjust_stock: `تعديل مخزون «${actionProductName(action.productId)}»`,
    update_product: `تعديل بيانات «${actionProductName(action.productId)}»`, archive_product: `أرشفة «${actionProductName(action.productId)}»`,
    record_sale: 'تسجيل عملية بيع', record_purchase: 'تسجيل عملية شراء', update_store_settings: 'تعديل بيانات النشاط ومظهر اللوحة',
    void_sale: `إلغاء عملية البيع ${String(action.recordId || '').slice(0, 8)}`,
    void_purchase: `إلغاء فاتورة الشراء ${String(action.recordId || '').slice(0, 8)}` };
  return labels[action.type] || 'إجراء على لوحة النشاط';
}
function actionDetails(action) {
  if (action.type === 'create_product_and_purchase') return `شراء ${Number(action.quantity || 0)} وحدة بتكلفة ${money(action.unitCostMinor)} للوحدة · سعر التجزئة ${money(action.retailPriceMinor)}${action.wholesalePriceMinor == null ? '' : ` · سعر الجملة ${money(action.wholesalePriceMinor)}`} · سيُضاف المنتج والمشتريات والمخزون معاً بعد موافقتك.`;
  if (action.type === 'create_product') return `${action.stock || 0} وحدة · سعر البيع ${money(action.retailPriceMinor)} · لن يضاف حتى توافق.`;
  if (action.type === 'adjust_stock') return `${Number(action.delta) > 0 ? '+' : ''}${action.delta} وحدة · لن يتغير المخزون حتى توافق.`;
  if (action.type === 'update_product') return 'تحديث الحقول المحددة فقط. لن يتغير شيء حتى توافق.';
  if (action.type === 'archive_product') return 'سيختفي المنتج من قائمة المنتجات النشطة، مع الاحتفاظ بسجلاته السابقة.';
  if (action.type === 'update_store_settings') return 'سيتم تحديث اسم النشاط أو لون اللوحة فقط. إعدادات كلمة المرور والأمان غير متاحة للوكيل.';
  if (action.type === 'void_sale' || action.type === 'void_purchase') return 'سيُلغى السجل دون حذفه من سجل التدقيق، وسيُعكس أثره على المخزون عند الإمكان.';
  const quantity = action.items?.reduce((sum, item) => sum + Number(item.quantity || 0), 0) || 0;
  const total = action.items?.reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.unitPriceMinor || 0), 0) || 0;
  return `${action.type === 'record_sale' ? 'بيع' : 'شراء'} · ${quantity} وحدة · الإجمالي ${money(total)} · تغييرات المخزون ستظهر أدناه.`;
}
async function askAgent(message) {
  if (agentBusy) return;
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
    pending.remove();
    setAgentUsage(result.aiUsage);
    if (response.status === 429 && result.error === 'daily_message_limit_reached') return addChatMessage(dailyLimitMessage(result.aiUsage), 'assistant');
    if (!response.ok) return addChatMessage(result.error === 'agent_unavailable' ? 'الوكيل غير مهيأ حالياً. لم تُرسل رسالتك إلى أي مزوّد.' : 'لم يكتمل الرد هذه المرة. لم ينفّذ الوكيل أي تغيير؛ أعد المحاولة بعد لحظات.', 'assistant');
    const assistantText = result.message || 'تمت مراجعة طلبك.';
    const messageNode = addChatMessage(assistantText, 'assistant');
    rememberTurn(message, result.proposedAction ? `${assistantText} ${actionLabel(result.proposedAction)} ${actionDetails(result.proposedAction)}` : assistantText);
    if (result.proposedAction) showActionCard(messageNode, result.proposedAction);
  } catch {
    pending.remove();
    addChatMessage('تعذّر الاتصال بالوكيل. لم يصل تأكيد تنفيذ أي تغيير؛ يمكنك إعادة المحاولة.', 'assistant');
  } finally {
    agentBusy = false;
    sendButton.disabled = false;
    voiceButton.disabled = false;
    newChatButton.disabled = false;
    document.querySelectorAll('[data-agent-prompt]').forEach(button => { button.disabled = false; });
  }
}
function showActionCard(messageNode, action) {
  const card = document.createElement('div'); card.className = 'action-card is-pending';
  const status = document.createElement('span'); status.className = 'action-card-status'; status.textContent = 'بانتظار مراجعتك';
  const title = document.createElement('b'); title.textContent = actionLabel(action);
  const description = document.createElement('p'); description.textContent = actionDetails(action);
  const button = document.createElement('button'); button.type = 'button'; button.textContent = 'راجع التفاصيل ونفّذ';
  button.addEventListener('click', () => openActionDialog({ ...action, source: 'agent' }, card));
  card.append(status, title, description, button); messageNode.append(card);
  return card;
}
function openActionDialog(action, actionCard = null) {
  pendingAction = action;
  pendingActionCard = actionCard;
  $('#actionSourceLabel').textContent = action.source === 'agent' ? 'اقتراح من وكيل سير'
    : action.type === 'update_store_settings' ? 'إعدادات النشاط الأساسية' : 'إدارة النشاط';
  const fields = $('#actionFields'); fields.replaceChildren();
  $('#actionSummary').textContent = `${actionLabel(action)} — ${actionDetails(action)}`;
  const addField = (key, label, value, type = 'text', required = false) => {
    const wrapper = document.createElement('label'); wrapper.className = 'dialog-field'; wrapper.textContent = label;
    const input = document.createElement('input'); input.name = key; input.type = type; input.value = value ?? ''; input.required = required;
    if (action.source === 'pos_sale') input.readOnly = true;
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
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
    const part = type => parts.find(value => value.type === type)?.value || '00';
    addField('occurredAt', 'تاريخ ووقت الشراء (توقيت الجزائر)', `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`, 'datetime-local', true);
  } else if (action.type === 'create_product') {
    addField('name', 'اسم المنتج', action.name, 'text', true);
    addField('description', 'الوصف (اختياري)', action.description || '');
    addField('sku', 'المعرّف (اختياري)', action.sku || '');
    addField('unitCode', 'الوحدة (مثال: وحدة، كغ، لتر)', action.unitCode || 'وحدة');
    addField('stock', 'الكمية الأولية', Number(action.stock || 0), 'number');
    addField('retailPrice', 'سعر البيع بالدينار', (Number(action.retailPriceMinor || 0) / 100).toFixed(2), 'number', true);
    addField('wholesalePrice', 'سعر الجملة بالدينار (اختياري)', action.wholesalePriceMinor == null ? '' : (Number(action.wholesalePriceMinor) / 100).toFixed(2), 'number');
    addField('costPrice', 'تكلفة الشراء بالدينار (اختياري)', action.costPriceMinor == null ? '' : (Number(action.costPriceMinor) / 100).toFixed(2), 'number');
  } else if (action.type === 'update_store_settings') {
    if (action.displayName !== undefined) addField('displayName', 'اسم النشاط', action.displayName, 'text', true);
    if (action.theme !== undefined) {
      const wrapper = document.createElement('label'); wrapper.className = 'dialog-field'; wrapper.textContent = 'لون لوحة النشاط';
      const select = document.createElement('select'); select.name = 'theme'; select.className = 'select-input';
      for (const [value, label] of [['orange', 'أسود وبرتقالي'], ['green', 'أخضر وأبيض']]) {
        const option = document.createElement('option'); option.value = value; option.textContent = label; option.selected = (action.theme || 'orange') === value; select.append(option);
      }
      wrapper.append(select); fields.append(wrapper);
    }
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
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
    const part = type => parts.find(value => value.type === type)?.value || '00';
    addField('occurredAt', 'تاريخ ووقت العملية (توقيت الجزائر)', `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`, 'datetime-local', true);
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
function completeActionCard(card) {
  if (!card) return;
  card.classList.remove('is-pending');
  card.classList.add('is-complete');
  const status = card.querySelector('.action-card-status');
  if (status) status.textContent = 'تم التنفيذ بنجاح';
  const button = card.querySelector('button');
  if (button) { button.disabled = true; button.textContent = 'تم التنفيذ'; }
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
  if (!pendingAction) return;
  const values = Object.fromEntries(new FormData(event.currentTarget));
  let action;
  if (pendingAction.type === 'update_store_settings') {
    action = { type: pendingAction.type };
    if (pendingAction.displayName !== undefined) action.displayName = values.displayName;
    if (pendingAction.theme !== undefined) action.theme = values.theme;
  } else if (pendingAction.type === 'create_product_and_purchase') {
    action = { type: pendingAction.type, name: values.name, description: values.description, sku: values.sku,
      unitCode: values.unitCode, quantity: Number(values.quantity), unitCostMinor: Math.round(Number(values.unitCost) * 100),
      retailPriceMinor: Math.round(Number(values.retailPrice) * 100),
      wholesalePriceMinor: values.wholesalePrice === '' ? null : Math.round(Number(values.wholesalePrice) * 100),
      supplierName: values.supplierName, occurredAt: algiersDateTimeToIso(values.occurredAt) };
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
    action = { type: pendingAction.type, occurredAt: algiersDateTimeToIso(values.occurredAt), items: pendingAction.items.map((item, index) => ({
      productId: item.productId, quantity: Number(values[`quantity_${index}`]), unitPriceMinor: Math.round(Number(values[`unitPrice_${index}`]) * 100),
    })) };
    if (pendingAction.type === 'record_purchase') action.supplierName = values.supplierName;
  } else if (pendingAction.type === 'void_sale' || pendingAction.type === 'void_purchase') {
    action = { type: pendingAction.type, recordId: pendingAction.recordId };
  } else action = { type: pendingAction.type, productId: pendingAction.productId };
  try {
    let result;
    if (action.type === 'record_sale' || action.type === 'record_purchase') {
      const invoiceId = pendingAction.outboxInvoiceId || crypto.randomUUID();
      pendingAction.outboxInvoiceId = invoiceId;
      await enqueueInvoiceForSync(action, invoiceId);
      const syncResult = await syncInvoiceOutbox();
      const outbox = await readInvoiceOutbox();
      const stillQueued = outbox.invoices.some(invoice => invoice.invoiceId === invoiceId);
      result = { recordId: invoiceId, queued: stillQueued, blocked: stillQueued && Boolean(outbox.activeBatch?.blocked) };
      if (syncResult.state === 'blocked' && result.blocked) $('#actionError').textContent = outboxCopy[outboxLocale()].blockedError;
    } else {
      const response = await request('/api/merchant/agent/action', { method: 'POST', body: { action } });
      result = await response.json();
      if (!response.ok) { $('#actionError').hidden = false; $('#actionError').textContent = result.error === 'stock_conflict' ? 'تغيّر المخزون قبل تنفيذ الطلب أو أن الكمية المتاحة غير كافية. حدّث البيانات وراجع الإجراء.' : 'لم يتم تنفيذ التغيير. راجع المدخلات وحاول مجدداً.'; return; }
    }
    const completedAction = { ...action, source: pendingAction.source };
    const completedCard = pendingActionCard;
    $('#productDialog').close(); pendingAction = null; pendingActionCard = null;
    const confirmationText = result.queued ? (result.blocked ? outboxCopy[outboxLocale()].blockedError : outboxCopy[outboxLocale()].queued) : 'تم حفظ التغيير بنجاح.';
    toast(confirmationText, Boolean(result.blocked));
    await loadOverview();
    if (completedCard) completeActionCard(completedCard);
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
    $('#actionError').hidden = false;
    $('#actionError').textContent = error?.message?.startsWith('indexeddb_') || error?.message === 'merchant_store_unavailable'
      ? outboxCopy[outboxLocale()].unavailable
      : 'تعذّر الاتصال أو الحفظ محلياً. لم يتم تأكيد تنفيذ التغيير.';
  }
}
async function startVoice() {
  if (mediaRecorder?.state === 'recording') { mediaRecorder.stop(); return; }
  if (pendingAudioDraft) return;
  if (!window.isSecureContext) return toast('يلزم اتصال HTTPS لتفعيل طلب إذن الميكروفون من المتصفح.', true);
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('التسجيل الصوتي غير مدعوم في هذا المتصفح.', true);
  $('#voiceStatus').textContent = 'جارٍ طلب إذن الميكروفون من نافذة المتصفح…';
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
    const mimeType = candidates.find(type => MediaRecorder.isTypeSupported(type));
    mediaRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    audioChunks = [];
    mediaRecorder.ondataavailable = event => { if (event.data.size) audioChunks.push(event.data); };
    mediaRecorder.onstop = async () => {
      stream.getTracks().forEach(track => track.stop());
      clearInterval(recordingClock); $('#voiceButton').classList.remove('recording');
      $('#voiceButton').innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"></rect><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 18v3m-4 0h8"></path></svg>';
      $('#voiceButton').setAttribute('aria-label', 'تسجيل رسالة صوتية');
      const blob = new Blob(audioChunks, { type: mediaRecorder.mimeType || 'audio/webm' }); audioChunks = [];
      if (!blob.size || blob.size > 8 * 1024 * 1024) { $('#voiceStatus').textContent = 'الرسالة الصوتية فارغة أو أكبر من الحد المسموح.'; return; }
      prepareAudioDraft(blob);
    };
    mediaRecorder.start(); recordingStartedAt = Date.now(); $('#voiceButton').classList.add('recording');
    $('#voiceButton').innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2"></rect></svg>';
    $('#voiceButton').setAttribute('aria-label', 'إيقاف التسجيل');
    $('#voiceStatus').textContent = 'يسجل الآن · ٠:٠٠ — اضغط للإيقاف والاستماع قبل الإرسال.';
    recordingClock = setInterval(() => { const seconds = Math.floor((Date.now() - recordingStartedAt) / 1000); $('#voiceStatus').textContent = `يسجل الآن · ${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')} — اضغط للإيقاف والاستماع قبل الإرسال.`; }, 1000);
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
    const result = await response.json(); pending.remove();
    setAgentUsage(result.aiUsage);
    if (response.status === 429 && result.error === 'daily_message_limit_reached') { addChatMessage(dailyLimitMessage(result.aiUsage), 'assistant'); return; }
    if (!response.ok) { addChatMessage(result.error === 'transcription_unavailable' ? 'تعذّر تفريغ الصوت حالياً. جرّب الكتابة أو أعد المحاولة لاحقاً.' : 'تعذّر معالجة الرسالة الصوتية.', 'assistant'); return; }
    addAudioTranscript(draft.wrapper, result.transcript);
    draft.actions?.remove(); pendingAudioDraft = null; $('#voiceButton').disabled = false;
    const assistantText = result.message || 'تمت مراجعة سؤالك.';
    const responseNode = addChatMessage(assistantText, 'assistant');
    const userText = result.transcript || 'رسالة صوتية';
    rememberTurn(userText, result.proposedAction ? `${assistantText} ${actionLabel(result.proposedAction)} ${actionDetails(result.proposedAction)}` : assistantText);
    if (result.proposedAction) showActionCard(responseNode, result.proposedAction);
    $('#voiceStatus').textContent = 'انتهت معالجة الرسالة.';
  } catch {
    pending.remove(); addChatMessage('تعذّر الاتصال بخدمة الصوت.', 'assistant');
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
  try { await request('/api/merchant/logout', { method: 'POST', body: {} }); } catch {}
  csrfToken = ''; location.reload();
});
$('#merchantLoginForm').addEventListener('submit', async event => {
  event.preventDefault(); const button = event.submitter; button.disabled = true; $('#loginError').hidden = true;
  try {
    const response = await request('/api/merchant/login', { method: 'POST', body: { slug: pageSlug, password: $('#merchantPassword').value } });
    const result = await response.json();
    if (!response.ok) { $('#loginError').hidden = false; $('#loginError').textContent = result.error === 'too_many_attempts' ? 'محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.' : 'الرابط أو كلمة المرور غير صحيحة.'; }
    else { csrfToken = result.csrfToken; await restoreSession(); }
  } catch { $('#loginError').hidden = false; $('#loginError').textContent = 'تعذّر الاتصال الآن.'; }
  finally { button.disabled = false; }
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
  if (!$('#operationDate').value) $('#operationDate').value = algiersDateInputValue();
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
    const action = { type, occurredAt: algiersDateTimeToIso($('#operationDate').value), items, source: 'purchase_form' };
    if (type === 'record_purchase') action.supplierName = $('#supplierField input').value.trim() || defaultSupplierName();
    openActionDialog(action);
});
$('#dialogClose').addEventListener('click', () => $('#productDialog').close());
$('#actionCancel').addEventListener('click', () => $('#productDialog').close());
$('#logoutButton').addEventListener('click', async () => {
  try { await request('/api/merchant/logout', { method: 'POST', body: {} }); } catch {}
  csrfToken = ''; location.reload();
});
document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => selectView(button.dataset.view)));
document.querySelectorAll('.record-pager [data-page-direction]').forEach(button => button.addEventListener('click', () => {
  const pager = button.closest('.record-pager');
  const table = pager.dataset.table;
  const direction = button.dataset.pageDirection === 'next' ? 1 : -1;
  tablePages[table] = Math.max(0, tablePages[table] + direction);
  renderTablePage(table);
}));
window.addEventListener('merchant:languagechange', () => {
  if (!$('#merchantApp').hidden) void loadOverview();
  void updateInvoiceOutboxStatus();
});
document.querySelectorAll('[data-analytics-range]').forEach(button => button.addEventListener('click', () => void loadAnalyticsRange(button.dataset.analyticsRange)));
$('#newProductButton').addEventListener('click', () => openActionDialog({ type: 'create_product', name: '', sku: '', stock: 0, retailPriceMinor: 0, wholesalePriceMinor: null }));
$('#inventoryAddButton').addEventListener('click', () => openActionDialog({ type: 'create_product', name: '', sku: '', stock: 0, retailPriceMinor: 0, wholesalePriceMinor: null }));
$('#merchantSettingsButton').addEventListener('click', () => openActionDialog({ type: 'update_store_settings',
  displayName: storeInfo?.displayName || '', theme: storeInfo?.theme || 'orange' }));
$('#menuButton').addEventListener('click', () => { $('#merchantSidebar').classList.add('open'); $('#mobileBackdrop').hidden = false; });
$('#mobileBackdrop').addEventListener('click', () => { $('#merchantSidebar').classList.remove('open'); $('#mobileBackdrop').hidden = true; });
$('#invoiceSyncNow').addEventListener('click', () => void syncInvoiceOutbox());
$('#invoiceSyncDiscard').addEventListener('click', () => void discardBlockedInvoiceBatch());
window.addEventListener('online', () => { void updateInvoiceOutboxStatus(); void syncInvoiceOutbox(); });
window.addEventListener('offline', () => void updateInvoiceOutboxStatus());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && navigator.onLine && csrfToken) void syncInvoiceOutbox();
});
$('#footerYear').textContent = String(new Date().getFullYear());
window.addEventListener('merchant:languagechange', () => {
  if (storeInfo && !$('#merchantApp').hidden) void loadOverview();
});
restoreSession();
