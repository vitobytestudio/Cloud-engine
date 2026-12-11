const $ = selector => document.querySelector(selector);
const pageSlug = decodeURIComponent(location.pathname.split('/').filter(Boolean)[1] || '').toLowerCase();
let csrfToken = '';
let accessTimer = 0;
let storeInfo = null;
let pendingAction = null;
let mediaRecorder = null;
let audioChunks = [];
let currentView = 'overview';

async function request(path, { method = 'GET', body, headers = {} } = {}) {
  const requestHeaders = new Headers(headers);
  if (body !== undefined && !(body instanceof Blob)) requestHeaders.set('Content-Type', 'application/json');
  if (csrfToken && method !== 'GET') requestHeaders.set('X-CSRF-Token', csrfToken);
  return fetch(path, { method, headers: requestHeaders, body: body instanceof Blob ? body : body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin', cache: 'no-store' });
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
  const first = [...(data.displayName || 'س')][0];
  $('#storeName').textContent = data.displayName;
  $('#storeAvatar').textContent = first;
  $('#topAvatar').textContent = first;
  $('#crumbStore').textContent = data.displayName;
  $('#welcomeName').textContent = data.displayName;
  $('#trialBadge').textContent = data.status === 'trial' ? `تجربة حتى ${new Intl.DateTimeFormat('ar-DZ-u-nu-latn', { dateStyle: 'medium' }).format(new Date(data.trialEndsAt))}` : 'مساحة التاجر';
  $('#brandLink').href = `/s/${encodeURIComponent(data.slug)}`;
}
function setAgentUsage(usage) {
  if (!usage || !Number.isFinite(usage.used) || !Number.isFinite(usage.limit)) return;
  const node = $('#agentQuota');
  const resetTime = usage.resetsAt
    ? new Intl.DateTimeFormat('ar-DZ-u-nu-latn', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Algiers' }).format(new Date(usage.resetsAt))
    : 'منتصف الليل';
  node.textContent = `استخدمت ${usage.used} من ${usage.limit} رسالة اليوم · يتجدد ${resetTime} بتوقيت الجزائر`;
  node.classList.toggle('exhausted', usage.remaining === 0);
}
function dailyLimitMessage(usage) {
  setAgentUsage(usage);
  return `بلغت الحد اليومي للمساعد (${usage?.limit || 250} رسالة). يمكنك المحاولة بعد التجديد اليومي.`;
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
  $('#accessEndedAt').textContent = end ? `انتهى الوصول في ${new Intl.DateTimeFormat('ar-DZ-u-nu-latn', { dateStyle: 'medium' }).format(end)}` : '';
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
  } catch { showLogin('تعذّر الاتصال الآن. حاول مجدداً.'); }
}
function productRow(product) {
  const row = document.createElement('div');
  row.className = 'product-row';
  const identity = document.createElement('span'); identity.className = 'product-name';
  const name = document.createElement('b'); name.textContent = product.name;
  const sku = document.createElement('small'); sku.textContent = product.sku || 'بدون معرّف';
  identity.append(name, sku);
  const stock = document.createElement('span'); stock.className = `stock-pill${product.stock_on_hand <= 5 ? ' low' : ''}`; stock.textContent = `${product.stock_on_hand} ${product.unit_code || 'وحدة'}`;
  const price = document.createElement('small'); price.textContent = money(product.wholesale_price_minor ?? product.retail_price_minor, product.currency);
  row.append(identity, stock, price);
  return row;
}
function money(minor, currency = 'DZD') {
  return new Intl.NumberFormat('ar-DZ-u-nu-latn', { style: 'currency', currency, maximumFractionDigits: 2 }).format((Number(minor) || 0) / 100);
}
async function loadOverview() {
  try {
    const response = await request('/api/merchant/overview');
    if (response.status === 401) return showLogin('انتهت الجلسة. سجّل الدخول مجدداً.');
    if (!response.ok) throw new Error('overview');
    const data = await response.json();
    setStore(data.store);
    $('#metricProducts').textContent = String(data.stats.product_count || 0);
    $('#metricStock').textContent = new Intl.NumberFormat('en-US').format(data.stats.total_stock || 0);
    $('#metricLowStock').textContent = String(data.stats.low_stock_count || 0);
    $('#metricSales').textContent = String(data.summary.completed_sales || 0);
    const products = data.products || [];
    $('#productList').replaceChildren();
    $('#inventoryRows').replaceChildren();
    if (!products.length) {
      $('#productList').innerHTML = '<div class="empty-dashboard">لا توجد منتجات بعد. اطلب من وكيل سير إضافة أول منتج.</div>';
      $('#inventoryEmpty').hidden = false;
    } else {
      $('#inventoryEmpty').hidden = true;
      for (const product of products.slice(0, 6)) $('#productList').append(productRow(product));
      for (const product of products) {
        const row = document.createElement('tr');
        for (const value of [product.name, product.sku || '—', `${product.stock_on_hand} ${product.unit_code || 'وحدة'}`, money(product.wholesale_price_minor ?? product.retail_price_minor, product.currency)]) {
          const cell = document.createElement('td'); cell.textContent = value; row.append(cell);
        }
        const status = document.createElement('td'); status.innerHTML = '<span class="status-dot">نشط</span>'; row.append(status);
        $('#inventoryRows').append(row);
      }
    }
    $('#salesRows').replaceChildren();
    $('#salesEmpty').hidden = data.sales?.length > 0;
    for (const sale of data.sales || []) {
      const row = document.createElement('tr');
      const values = [sale.sale_id.slice(0, 8), sale.customer_type === 'wholesale' ? 'جملة' : 'بيع', sale.status === 'completed' ? 'مكتملة' : 'ملغاة', money(sale.total_minor, sale.currency), new Intl.DateTimeFormat('ar-DZ-u-nu-latn').format(new Date(sale.occurred_at))];
      for (const value of values) { const cell = document.createElement('td'); cell.textContent = value; row.append(cell); }
      $('#salesRows').append(row);
    }
  } catch { toast('تعذّر تحميل لوحة النشاط.', true); }
}
function addChatMessage(text, who = 'assistant') {
  const wrapper = document.createElement('div'); wrapper.className = `agent-message agent-${who}`;
  if (who === 'assistant') { const avatar = document.createElement('span'); avatar.className = 'agent-avatar'; avatar.textContent = '✳'; wrapper.append(avatar); }
  const bubble = document.createElement('p'); bubble.textContent = text; wrapper.append(bubble);
  $('#agentConversation').append(wrapper); wrapper.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  return wrapper;
}
function actionLabel(action) { return action.type === 'create_product' ? `إضافة المنتج «${action.name || ''}»` : `تعديل مخزون المنتج ${action.productId || ''}`; }
async function askAgent(message) {
  addChatMessage(message, 'user');
  const pending = addChatMessage('لحظة، أراجع بيانات نشاطك…', 'assistant'); pending.classList.add('agent-pending');
  try {
    const response = await request('/api/merchant/agent', { method: 'POST', body: { message } });
    const result = await response.json();
    pending.remove();
    setAgentUsage(result.aiUsage);
    if (response.status === 429 && result.error === 'daily_message_limit_reached') return addChatMessage(dailyLimitMessage(result.aiUsage), 'assistant');
    if (!response.ok) return addChatMessage(result.error === 'agent_unavailable' ? 'الوكيل غير مهيأ حالياً. لم تُرسل رسالتك إلى أي مزوّد.' : 'الوكيل مشغول مؤقتاً. حاول بعد قليل.', 'assistant');
    const messageNode = addChatMessage(result.message || 'تمت مراجعة طلبك.', 'assistant');
    if (result.proposedAction) showActionCard(messageNode, result.proposedAction);
  } catch { pending.remove(); addChatMessage('تعذّر الاتصال بالوكيل. حاول مجدداً.', 'assistant'); }
}
function showActionCard(messageNode, action) {
  const card = document.createElement('div'); card.className = 'action-card';
  const title = document.createElement('b'); title.textContent = actionLabel(action);
  const description = document.createElement('p'); description.textContent = action.type === 'create_product'
    ? `${action.stock || 0} وحدة · ${money(action.retailPriceMinor)} للسعر · لن يضاف حتى توافق.`
    : `${Number(action.delta) > 0 ? '+' : ''}${action.delta} وحدة · لن يتغير المخزون حتى توافق.`;
  const button = document.createElement('button'); button.type = 'button'; button.textContent = 'مراجعة وموافقة';
  button.addEventListener('click', () => openActionDialog(action));
  card.append(title, description, button); messageNode.append(card);
}
function openActionDialog(action) {
  pendingAction = action;
  const fields = $('#actionFields'); fields.replaceChildren();
  $('#actionSummary').textContent = action.type === 'create_product' ? 'راجع بيانات المنتج قبل إضافته إلى مخزونك.' : 'راجع كمية التعديل قبل تطبيقها على المخزون.';
  const addField = (key, label, value, type = 'text') => {
    const wrapper = document.createElement('label'); wrapper.className = 'dialog-field'; wrapper.textContent = label;
    const input = document.createElement('input'); input.name = key; input.type = type; input.value = value ?? ''; input.required = key === 'name' || key === 'delta';
    if (type === 'number') { input.step = 'any'; input.min = key === 'delta' ? '-100000' : '0'; }
    wrapper.append(input); fields.append(wrapper);
  };
  if (action.type === 'create_product') {
    addField('name', 'اسم المنتج', action.name);
    addField('sku', 'المعرّف (اختياري)', action.sku || '');
    addField('stock', 'الكمية الأولية', Number(action.stock || 0), 'number');
    addField('retailPrice', 'سعر البيع بالدينار', (Number(action.retailPriceMinor || 0) / 100).toFixed(2), 'number');
    addField('wholesalePrice', 'سعر الجملة بالدينار (اختياري)', action.wholesalePriceMinor == null ? '' : (Number(action.wholesalePriceMinor) / 100).toFixed(2), 'number');
  } else {
    addField('delta', 'تغيير الكمية (+ زيادة، − نقصان)', Number(action.delta || 0), 'number');
    addField('note', 'ملاحظة (اختياري)', action.note || '');
  }
  $('#actionError').hidden = true;
  $('#productDialog').showModal();
}
async function applyAction(event) {
  event.preventDefault();
  if (!pendingAction) return;
  const values = Object.fromEntries(new FormData(event.currentTarget));
  let action;
  if (pendingAction.type === 'create_product') {
    const wholesale = values.wholesalePrice === '' ? null : Math.round(Number(values.wholesalePrice) * 100);
    action = { type: 'create_product', name: values.name, sku: values.sku, stock: Number(values.stock),
      retailPriceMinor: Math.round(Number(values.retailPrice) * 100), wholesalePriceMinor: wholesale };
  } else action = { ...pendingAction, delta: Number(values.delta), note: values.note };
  try {
    const response = await request('/api/merchant/agent/action', { method: 'POST', body: { action } });
    const result = await response.json();
    if (!response.ok) { $('#actionError').hidden = false; $('#actionError').textContent = result.error === 'stock_conflict' ? 'تغيّر المخزون قبل تنفيذ الطلب. حدّث الصفحة وراجع الكمية.' : 'لم يتم تنفيذ التغيير. راجع المدخلات وحاول مجدداً.'; return; }
    $('#productDialog').close(); pendingAction = null; toast('تم تنفيذ التغيير بعد موافقتك.'); await loadOverview();
  } catch { $('#actionError').hidden = false; $('#actionError').textContent = 'تعذّر الاتصال. لم يتم تأكيد تنفيذ التغيير.'; }
}
function selectView(view) {
  currentView = view;
  for (const section of document.querySelectorAll('.view-section')) section.hidden = section.id !== `${view}View`;
  for (const button of document.querySelectorAll('.nav-item')) button.classList.toggle('active', button.dataset.view === view);
  const labels = { overview: 'نظرة عامة', inventory: 'المخزون والمنتجات', sales: 'المبيعات والطلبات', agent: 'وكيل سير' };
  $('#crumbView').textContent = labels[view] || labels.overview;
  $('#merchantSidebar').classList.remove('open'); $('#mobileBackdrop').hidden = true;
  if (view === 'agent') $('#agentMessage').focus();
}
async function startVoice() {
  if (mediaRecorder?.state === 'recording') { mediaRecorder.stop(); return; }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('التسجيل الصوتي غير مدعوم في هذا المتصفح.', true);
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
    const mimeType = candidates.find(type => MediaRecorder.isTypeSupported(type));
    mediaRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    audioChunks = [];
    mediaRecorder.ondataavailable = event => { if (event.data.size) audioChunks.push(event.data); };
    mediaRecorder.onstop = async () => {
      stream.getTracks().forEach(track => track.stop());
      $('#voiceButton').classList.remove('recording'); $('#voiceButton').textContent = '🎙'; $('#voiceStatus').textContent = 'جارٍ تفريغ الصوت وإرساله للوكيل…';
      const blob = new Blob(audioChunks, { type: mediaRecorder.mimeType || 'audio/webm' }); audioChunks = [];
      if (!blob.size || blob.size > 8 * 1024 * 1024) { $('#voiceStatus').textContent = 'الرسالة الصوتية فارغة أو أكبر من الحد المسموح.'; return; }
      await sendAudio(blob);
    };
    mediaRecorder.start(); $('#voiceButton').classList.add('recording'); $('#voiceButton').textContent = '■'; $('#voiceStatus').textContent = 'يسجل الآن — اضغط لإيقاف التسجيل.';
  } catch { toast('اسمح باستخدام الميكروفون لإرسال رسالة صوتية.', true); }
}
async function sendAudio(blob) {
  addChatMessage('رسالة صوتية', 'user');
  const pending = addChatMessage('أحوّل صوتك إلى نص ثم أراجع سؤالك…', 'assistant'); pending.classList.add('agent-pending');
  try {
    const response = await request('/api/merchant/agent/audio', { method: 'POST', body: blob, headers: { 'Content-Type': blob.type.split(';')[0] || 'audio/webm' } });
    const result = await response.json(); pending.remove();
    setAgentUsage(result.aiUsage);
    if (response.status === 429 && result.error === 'daily_message_limit_reached') return addChatMessage(dailyLimitMessage(result.aiUsage), 'assistant');
    if (!response.ok) return addChatMessage(result.error === 'transcription_unavailable' ? 'تعذّر تفريغ الصوت حالياً. جرّب الكتابة أو أعد المحاولة لاحقاً.' : 'تعذّر معالجة الرسالة الصوتية.', 'assistant');
    addChatMessage(`سمعتك تقول: «${result.transcript}»`, 'user');
    const responseNode = addChatMessage(result.message || 'تمت مراجعة سؤالك.', 'assistant');
    if (result.proposedAction) showActionCard(responseNode, result.proposedAction);
    $('#voiceStatus').textContent = 'تمت معالجة الرسالة. لا نخزّن الملف الصوتي.';
  } catch { pending.remove(); addChatMessage('تعذّر الاتصال بخدمة الصوت.', 'assistant'); }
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
$('#agentForm').addEventListener('submit', async event => { event.preventDefault(); const message = $('#agentMessage').value.trim(); if (!message) return; $('#agentMessage').value = ''; await askAgent(message); });
$('#voiceButton').addEventListener('click', startVoice);
$('#productForm').addEventListener('submit', applyAction);
$('#dialogClose').addEventListener('click', () => $('#productDialog').close());
$('#actionCancel').addEventListener('click', () => $('#productDialog').close());
$('#logoutButton').addEventListener('click', async () => {
  try { await request('/api/merchant/logout', { method: 'POST', body: {} }); } catch {}
  csrfToken = ''; location.reload();
});
document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => selectView(button.dataset.view)));
$('#newProductButton').addEventListener('click', () => openActionDialog({ type: 'create_product', name: '', sku: '', stock: 0, retailPriceMinor: 0, wholesalePriceMinor: null }));
$('#inventoryAddButton').addEventListener('click', () => selectView('agent'));
$('#menuButton').addEventListener('click', () => { $('#merchantSidebar').classList.add('open'); $('#mobileBackdrop').hidden = false; });
$('#mobileBackdrop').addEventListener('click', () => { $('#merchantSidebar').classList.remove('open'); $('#mobileBackdrop').hidden = true; });
$('#footerYear').textContent = String(new Date().getFullYear());
restoreSession();
