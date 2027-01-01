import assert from 'node:assert/strict';
import test from 'node:test';
import { AI_MODELS, merchantAgentAudioReply, merchantAgentReply, parseAiKey } from '../merchant-agent.js';

const originalFetch = globalThis.fetch;

function providerResponse(text) {
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  });
}

test('parses provider credentials without persisting or emitting their values', () => {
  const fleet = parseAiKey(JSON.stringify({
    GEMINI_API_KEY: 'gemini-test-secret',
    GROQ_API_KEY: ['groq-test-secret', { key: 'another-groq-secret', name: 'secondary' }],
    OPEN_ROUTER_API_KEY: { apiKey: 'Bearer openrouter-test-secret' },
    HUGGING_FACE_API_KEY: 'hf-test-secret',
    CF_API_TOKEN: 'cf-workers-ai-test-secret',
  }));
  assert.deepEqual(Object.keys(fleet), ['gemini', 'groq', 'openrouter', 'huggingface', 'workers_ai']);
  assert.equal(fleet.gemini.length, 1);
  assert.equal(fleet.groq.length, 2);
  assert.equal(fleet.openrouter.length, 1);
  assert.equal(fleet.openrouter[0].key, 'openrouter-test-secret');
  assert.equal(fleet.huggingface.length, 1);
  assert.equal(fleet.workers_ai.length, 1);
  assert.equal(parseAiKey('').gemini.length, 0);
});

test('tries every Gemini model before moving to Groq and keeps credentials out of responses', async () => {
  const requests = [];
  globalThis.fetch = async (url, init) => {
    requests.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
    if (String(url).includes('generativelanguage.googleapis.com')) return new Response('unavailable', { status: 404 });
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"type":"text","message":"تم التحقق من المخزون."}' } }] }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  };
  try {
    const result = await merchantAgentReply({
      AI_KEYS: JSON.stringify({ gemini: 'gemini-secret-value', groq: 'groq-secret-value' }),
    }, {
      store: { display_name: 'مستودع تجريبي' },
      summary: { product_count: 1 }, stats: { revenue_minor: 1200 },
      products: [{ product_id: 'p1', name: 'صندوق', sku: 'BX-1', stock_on_hand: 4,
        retail_price_minor: 900, wholesale_price_minor: 750 }],
    }, 'كم بقي من المخزون؟');
    assert.deepEqual(result, { message: 'تم التحقق من المخزون.' });
    assert.deepEqual(requests.map(request => new URL(request.url).hostname), [
      ...AI_MODELS.gemini.map(() => 'generativelanguage.googleapis.com'), 'api.groq.com',
    ]);
    assert.equal(requests[0].headers['x-goog-api-key'], 'gemini-secret-value');
    assert.equal(requests[0].body.generationConfig.thinkingConfig.thinkingLevel, 'low');
    assert.equal(requests[0].body.generationConfig.maxOutputTokens, 1800);
    assert.match(requests.at(-1).headers.Authorization, /^Bearer groq-secret-value$/u);
    assert.equal(requests.at(-1).body.model, 'openai/gpt-oss-20b');
    assert.equal(requests.at(-1).body.max_tokens, 1800);
    assert.equal(requests.at(-1).body.reasoning_effort, 'low');
    assert.equal(requests.at(-1).body.reasoning_format, 'hidden');
    assert.equal(JSON.stringify(result).includes('secret-value'), false);
    assert.match(requests[0].body.systemInstruction.parts[0].text, /update_store_settings/u);
    assert.match(requests[0].body.systemInstruction.parts[0].text, /passwords\/PINs/u);
    assert.match(requests[0].body.systemInstruction.parts[0].text, /approve every proposed change/u);
  } finally { globalThis.fetch = originalFetch; }
});

test('uses the native Cloudflare Workers AI binding when provider API keys are absent', async () => {
  let bindingCalled = false;
  const result = await merchantAgentReply({
    AI_KEY: '',
    AI: { run: async (model, input) => {
      bindingCalled = true;
      assert.equal(model, '@cf/meta/llama-3.1-8b-instruct');
      assert.equal(input.messages.at(-1).content, 'عرض المنتجات');
      return { response: '{"type":"text","message":"هذه قائمة المنتجات."}' };
    } },
  }, { store: { display_name: 'مستودع' }, summary: {}, stats: {}, products: [] }, 'عرض المنتجات');
  assert.deepEqual(result, { message: 'هذه قائمة المنتجات.' });
  assert.equal(bindingCalled, true);
});

test('returns structured, confirmable purchase proposals while keeping ambiguity as plain text', async () => {
  const responses = [
    '{"type":"action","message":"سجّلت اقتراح شراء 500 قطعة بقيمة 150000 دج، راجع التفاصيل قبل التأكيد.","action":{"type":"record_purchase","supplierName":"مورد غير محدد","occurredAt":"2026-11-29T15:00:00+01:00","items":[{"productId":"product-1","quantity":500,"unitPriceMinor":30000}]}}',
    '{"type":"text","message":"هل تقصد شراء المخزون أم تسجيل إيراد بيع؟ أحتاج توضيح نوع العملية."}',
  ];
  let currentAlgiersDateTime = '';
  const env = { AI: { run: async (_model, input) => {
    currentAlgiersDateTime = input.messages.find(message => message.role === 'system').content.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}\+01:00/u)?.[0] || '';
    return { response: responses.shift() };
  } } };
  const context = { store: { display_name: 'متجر تجريبي' }, summary: {}, stats: {},
    products: [{ product_id: 'product-1', name: 'قميص', sku: 'SHIRT-1', stock_on_hand: 0, retail_price_minor: 50000 }] };
  const purchaseProposal = await merchantAgentReply(env, context, 'اشترينا 500 قميص بمبلغ 150000 دج الساعة 3');
  assert.match(currentAlgiersDateTime, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}\+01:00$/u);
  assert.deepEqual(purchaseProposal, {
    message: 'سجّلت اقتراح شراء 500 قطعة بقيمة 150000 دج، راجع التفاصيل قبل التأكيد.',
    proposedAction: { type: 'record_purchase', supplierName: 'مورد غير محدد', occurredAt: `${currentAlgiersDateTime.slice(0, 10)}T15:00:00+01:00`,
      items: [{ productId: 'product-1', quantity: 500, unitPriceMinor: 30000 }] },
  });
  assert.deepEqual(await merchantAgentReply(env, context, 'وصلني 150000 دج واشتريت بضاعة'), {
    message: 'هل تقصد شراء المخزون أم تسجيل إيراد بيع؟ أحتاج توضيح نوع العملية.',
  });
});

test('proposes customer debt only with a clear customer and amount, and keeps every write confirmation-gated', async () => {
  const responses = [
    JSON.stringify({ type: 'action', message: 'أقترح تسجيل دين محمد بقيمة 125 دج؛ راجع التفاصيل وأكد قبل الحفظ.',
      action: { type: 'record_debt', debtorName: 'محمد بن علي', debtorPhone: '+213 550 123 456', amountMinor: 12500,
        dueAt: '2026-12-10', note: 'على الحساب' } }),
    JSON.stringify({ type: 'text', message: 'ما قيمة الدين؟ أحتاج المبلغ قبل إعداد اقتراح التسجيل.' }),
  ];
  let systemPrompt = '';
  const env = { AI: { run: async (_model, input) => {
    systemPrompt = input.messages.find(message => message.role === 'system').content;
    return { response: responses.shift() };
  } } };
  const context = { store: { display_name: 'متجر تجريبي' }, summary: {}, stats: {}, products: [] };
  assert.deepEqual(await merchantAgentReply(env, context, 'سجل 125 دج دين على محمد بن علي يستحق في 10 ديسمبر'), {
    message: 'أقترح تسجيل دين محمد بقيمة 125 دج؛ راجع التفاصيل وأكد قبل الحفظ.',
    proposedAction: { type: 'record_debt', debtorName: 'محمد بن علي', debtorPhone: '+213 550 123 456',
      amountMinor: 12500, dueAt: '2026-12-10', note: 'على الحساب' },
  });
  assert.match(systemPrompt, /record_debt with \{debtorName,debtorPhone,amountMinor,dueAt,note\}/u);
  assert.match(systemPrompt, /require a clearly identified customer name and an explicitly stated positive debt amount/u);
  assert.match(systemPrompt, /merchant to approve every proposed change/u);
  assert.deepEqual(await merchantAgentReply(env, context, 'سجل دين على محمد'), {
    message: 'ما قيمة الدين؟ أحتاج المبلغ قبل إعداد اقتراح التسجيل.',
  });
});

test('proposes one atomic create-and-purchase action for an explicitly priced product missing from the catalog', async () => {
  let systemPrompt = '';
  const action = {
    type: 'create_product_and_purchase', name: 'جينز', description: '', sku: '', unitCode: 'قطعة',
    quantity: 500, unitCostMinor: 200000, wholesalePriceMinor: 200000, retailPriceMinor: 300000,
    supplierName: 'مورد غير محدد', occurredAt: '2025-04-16T12:00:00+01:00',
  };
  const result = await merchantAgentReply({ AI: { run: async (_model, input) => {
    systemPrompt = input.messages.find(message => message.role === 'system').content;
    return { response: JSON.stringify({
      type: 'action', message: 'المنتج غير موجود؛ أقترح إضافته وتسجيل شراء 500 قطعة، راجع الأسعار ثم وافق.', action,
    }) };
  } } }, { store: { display_name: 'متجر' }, summary: {}, stats: {}, products: [] },
  'سجل 500 مشتريات دجينز بسعر الجملة 2000 دج وبسعر التجزئة 3000');
  const currentAlgiersDateTime = systemPrompt.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}\+01:00/u)?.[0] || '';
  assert.match(currentAlgiersDateTime, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}\+01:00$/u);
  assert.deepEqual(result, {
    message: 'المنتج غير موجود؛ أقترح إضافته وتسجيل شراء 500 قطعة، راجع الأسعار ثم وافق.',
    proposedAction: { ...action, occurredAt: `${currentAlgiersDateTime.slice(0, 16)}:00+01:00` },
  });
  assert.match(systemPrompt, /create_product_and_purchase/u);
  assert.match(systemPrompt, /catalog creation and the purchase are applied atomically/u);
  assert.match(systemPrompt, /1–3 complete, concise sentences/u);
});

test('returns four individually confirmable exact sale cancellations with grounded reporting context', async () => {
  let systemPrompt = '';
  const actions = [
    { type: 'void_sale', recordId: 'sale-record-0001' },
    { type: 'void_sale', recordId: 'sale-record-0002' },
    { type: 'void_sale', recordId: 'sale-record-0003' },
    { type: 'void_sale', recordId: 'sale-record-0004' },
  ];
  const result = await merchantAgentReply({ AI: { run: async (_model, input) => {
    systemPrompt = input.messages.find(message => message.role === 'system').content;
    return { response: JSON.stringify({ type: 'plan', message: 'هذه أربع عمليات مقترحة للإلغاء؛ راجع كل سجل ووافق عليه منفرداً.', actions }) };
  } } }, {
    store: { display_name: 'متجر' }, summary: { recentSales: [{ id: 'sale-1', total_minor: 1200 }] },
    stats: { revenue_minor: 1200 }, products: [{ product_id: 'product-1', name: 'قميص', stock_on_hand: 3 }],
  }, 'راجع أربع عمليات بيع زائدة وأظهر لكل واحدة معرّفها قبل اقتراح الإلغاء');
  assert.equal(result.proposedActions.length, 4);
  assert.deepEqual(result.proposedActions, actions);
  assert.equal(result.proposedActions.every(action => action.type === 'void_sale'), true);
  assert.match(systemPrompt, /Dashboard metrics:/u);
  assert.match(systemPrompt, /capped at 30 each/u);
  assert.match(systemPrompt, /confirm each action separately/u);
  assert.match(systemPrompt, /do not fabricate IDs/u);
});

test('rejects malformed or oversized multi-step plans instead of exposing unconfirmed actions', async () => {
  const result = await merchantAgentReply({ AI: { run: async () => ({ response: JSON.stringify({
    type: 'plan', message: 'خطة غير سليمة', actions: [
      { type: 'adjust_stock', productId: 'product-1', delta: 1 },
      { type: 'void_sale', recordId: 'sale-123' },
      { type: 'update_product', productId: 'product-1', retailPriceMinor: 250 },
      { type: 'archive_product', productId: 'product-1' },
      { type: 'record_sale', items: [{ productId: 'product-1', quantity: 1, unitPriceMinor: 500 }] },
    ],
  }) }) } }, { store: { display_name: 'متجر' }, summary: {}, stats: {}, products: [] }, 'نفذ الخطة');
  assert.equal(result.proposedActions, undefined);
  assert.equal(result.proposedAction, undefined);
  assert.match(result.message, /خطة غير سليمة/u);
});

test('uses the current Algiers time when the user supplies only a historical calendar date', async () => {
  let systemPrompt = '';
  const result = await merchantAgentReply({ AI: { run: async (_model, input) => {
    systemPrompt = input.messages.find(message => message.role === 'system').content;
    return { response: JSON.stringify({ type: 'action', message: 'أقترح تسجيل العملية بالتاريخ المحدد.', action: {
      type: 'record_sale', occurredAt: '2025-04-16T00:00:00+01:00',
      items: [{ productId: 'product-1', quantity: 1, unitPriceMinor: 50000 }],
    } }) };
  } } }, { store: { display_name: 'متجر' }, summary: {}, stats: {}, products: [] }, 'سجل بيع بتاريخ 2025-04-16');
  const now = systemPrompt.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}\+01:00/u)?.[0] || '';
  assert.equal(result.proposedAction.occurredAt, `2025-04-16T${now.slice(11, 16)}:00+01:00`);
});

test('preserves an explicitly requested historical date and time', async () => {
  const action = { type: 'record_sale', occurredAt: '2025-04-16T14:35:00+01:00',
    items: [{ productId: 'product-1', quantity: 1, unitPriceMinor: 50000 }] };
  const result = await merchantAgentReply({ AI: { run: async () => ({ response: JSON.stringify({
    type: 'action', message: 'أقترح تسجيل البيع بالتاريخ الذي حددته.', action,
  }) }) } }, { store: { display_name: 'متجر' }, summary: {}, stats: {}, products: [] },
  'سجل بيع بتاريخ 2025-04-16 الساعة 14:35');
  assert.equal(result.proposedAction.occurredAt, '2025-04-16T14:35:00+01:00');
});

test('falls back instead of returning provider output explicitly truncated at the token limit', async () => {
  let geminiCall = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes('generativelanguage.googleapis.com')) {
      geminiCall += 1;
      return new Response(JSON.stringify(geminiCall === 1
        ? { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: 'رد غير مكتمل' }] } }] }
        : { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{\"type\":\"text\",\"message\":\"رد كامل.\"}' }] } }] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response('unexpected provider call', { status: 503 });
  };
  try {
    const retried = await merchantAgentReply({ AI_KEY: 'AIza' + 'x'.repeat(30) },
      { store: { display_name: 'متجر' }, summary: {}, stats: {}, products: [] }, 'مرحبا');
    assert.deepEqual(retried, { message: 'رد كامل.' });
    assert.equal(geminiCall, 2);
  } finally { globalThis.fetch = originalFetch; }
});

test('proposes auditable sale cancellation as a confirmable action only when a record is identified', async () => {
  const env = { AI: { run: async () => ({ response: JSON.stringify({
    type: 'action', message: 'أقترح إلغاء سجل البيع المحدد بعد مراجعتك.',
    action: { type: 'void_sale', recordId: 'sale-12345678' },
  }) }) } };
  const result = await merchantAgentReply(env, { store: { display_name: 'متجر تجريبي' }, summary: {}, stats: {}, products: [] }, 'ألغِ عملية البيع sale-12345678');
  assert.deepEqual(result, { message: 'أقترح إلغاء سجل البيع المحدد بعد مراجعتك.',
    proposedAction: { type: 'void_sale', recordId: 'sale-12345678' } });
});

test('keeps recent merchant and agent turns in the same conversation context', async () => {
  let capturedMessages;
  const history = [
    { role: 'user', content: 'أضف منتج قميص أزرق' },
    { role: 'assistant', content: 'أقترح إضافة قميص أزرق بكمية صفر.' },
    { role: 'user', content: 'اجعل الكمية 12' },
    { role: 'assistant', content: 'تم تحديث الاقتراح إلى 12، وما زال ينتظر موافقتك.' },
  ];
  const result = await merchantAgentReply({ AI: { run: async (_model, input) => {
    capturedMessages = input.messages;
    return { response: '{"type":"text","message":"تم تعديل الكمية إلى 12."}' };
  } } }, { store: { display_name: 'متجر' }, summary: {}, stats: {}, products: [] }, 'وما سعره؟', history);
  assert.deepEqual(result, { message: 'تم تعديل الكمية إلى 12.' });
  assert.deepEqual(capturedMessages.slice(-5), [
    ...history,
    { role: 'user', content: 'وما سعره؟' },
  ]);
});

test('transcribes voice with fast Whisper first, then passes text and history to the regular provider chain', async () => {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).includes('/audio/transcriptions'))
      return new Response(JSON.stringify({ text: 'كم بقي من القمصان؟' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    return providerResponse(JSON.stringify({ type: 'text', message: 'بقي لديك 12 قميصاً.' }));
  };
  try {
    const context = { store: { display_name: 'متجر تجريبي' }, summary: {}, stats: {}, products: [] };
    const history = [{ role: 'user', content: 'عندي قمصان' }, { role: 'assistant', content: 'ما الذي تريد معرفته؟' }];
    const result = await merchantAgentAudioReply({ AI_KEYS: JSON.stringify({
      gemini: 'gemini-test-secret', groq: 'groq-test-secret',
    }) }, context, new Uint8Array([1, 2, 3]), 'audio/webm', history);
    assert.deepEqual(result, { message: 'بقي لديك 12 قميصاً.', transcript: 'كم بقي من القمصان؟' });
    assert.equal(calls.length, 2, 'one ASR request and one text response request');
    assert.match(calls[0].url, /api\.groq\.com\/openai\/v1\/audio\/transcriptions/u);
    assert.equal(calls[0].init.body.get('model'), 'whisper-large-v3-turbo');
    assert.match(calls[1].url, /generativelanguage\.googleapis\.com/u, 'the normal provider priority handles the transcript');
    const chatBody = JSON.parse(calls[1].init.body);
    assert.deepEqual(chatBody.contents.map(message => ({ role: message.role, content: message.parts[0].text })), [
      { role: 'user', content: 'عندي قمصان' }, { role: 'model', content: 'ما الذي تريد معرفته؟' },
      { role: 'user', content: 'كم بقي من القمصان؟' },
    ]);
  } finally { globalThis.fetch = originalFetch; }
});

test('uses CF_API_TOKEN for the Workers AI provider API fallback', async () => {
  let captured;
  globalThis.fetch = async (url, init) => {
    captured = { url: String(url), authorization: init.headers.Authorization };
    return new Response(JSON.stringify({ result: { response: '{"type":"text","message":"Workers AI متصل."}' } }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  };
  try {
    const result = await merchantAgentReply({ CF_API_TOKEN: 'cf-workers-token', CLOUDFLARE_ACCOUNT_ID: 'account-test' }, {
      store: { display_name: 'مستودع' }, summary: {}, stats: {}, products: [],
    }, 'مرحبا');
    assert.deepEqual(result, { message: 'Workers AI متصل.' });
    assert.equal(captured.url, 'https://api.cloudflare.com/client/v4/accounts/account-test/ai/run/%40cf/meta/llama-3.1-8b-instruct');
    assert.equal(captured.authorization, 'Bearer cf-workers-token');
  } finally { globalThis.fetch = originalFetch; }
});

test('returns an unavailable response without contacting providers when credentials are absent', async () => {
  let contacted = false;
  globalThis.fetch = async () => { contacted = true; throw new Error('unexpected fetch'); };
  try {
    const result = await merchantAgentReply({ AI_KEY: '' }, {
      store: { display_name: 'مستودع تجريبي' }, summary: {}, stats: {}, products: [],
    }, 'مرحبا');
    assert.deepEqual(result, { error: 'agent_unavailable' });
    assert.equal(contacted, false);
  } finally { globalThis.fetch = originalFetch; }
});
