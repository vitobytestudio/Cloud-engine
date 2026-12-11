import assert from 'node:assert/strict';
import test from 'node:test';
import { merchantAgentReply, parseAiKey } from '../merchant-agent.js';

const originalFetch = globalThis.fetch;

function providerResponse(text) {
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  });
}

test('parses provider credentials without persisting or emitting their values', () => {
  const fleet = parseAiKey(JSON.stringify({
    google_api_key: 'gemini-test-secret',
    GROQ_API_KEY: ['groq-test-secret', { key: 'another-groq-secret', name: 'secondary' }],
    openrouter: { api_key: 'openrouter-test-secret' },
    hf: 'hf-test-secret',
  }));
  assert.deepEqual(Object.keys(fleet), ['gemini', 'groq', 'openrouter', 'huggingface', 'workers_ai']);
  assert.equal(fleet.gemini.length, 1);
  assert.equal(fleet.groq.length, 2);
  assert.equal(fleet.openrouter.length, 1);
  assert.equal(fleet.huggingface.length, 1);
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
      AI_KEY: JSON.stringify({ gemini: 'gemini-secret-value', groq: 'groq-secret-value' }),
    }, {
      store: { display_name: 'مستودع تجريبي' },
      summary: { product_count: 1 }, stats: { revenue_minor: 1200 },
      products: [{ product_id: 'p1', name: 'صندوق', sku: 'BX-1', stock_on_hand: 4,
        retail_price_minor: 900, wholesale_price_minor: 750 }],
    }, 'كم بقي من المخزون؟');
    assert.deepEqual(result, { message: 'تم التحقق من المخزون.' });
    assert.deepEqual(requests.map(request => new URL(request.url).hostname), [
      'generativelanguage.googleapis.com', 'generativelanguage.googleapis.com',
      'generativelanguage.googleapis.com', 'generativelanguage.googleapis.com', 'api.groq.com',
    ]);
    assert.equal(requests[0].headers['x-goog-api-key'], 'gemini-secret-value');
    assert.match(requests[4].headers.Authorization, /^Bearer groq-secret-value$/u);
    assert.equal(JSON.stringify(result).includes('secret-value'), false);
    assert.match(requests[0].body.systemInstruction.parts[0].text, /Settings are outside your access/u);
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
