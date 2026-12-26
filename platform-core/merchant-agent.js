const PROVIDER_ORDER = ['gemini', 'groq', 'openrouter', 'huggingface', 'workers_ai'];
export const AI_MODELS = {
  gemini: ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.6-flash', 'gemini-3.1-flash-lite', 'gemini-3.1-flash-lite-preview', 'gemini-3-flash-preview', 'gemini-flash-lite-latest'],
  groq: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'allam-2-7b'],
  openrouter: ['openrouter/free', 'meta-llama/llama-3.3-70b-instruct:free', 'google/gemma-3-27b-it:free', 'qwen/qwen3-235b-a22b:free'],
  huggingface: ['Qwen/Qwen2.5-72B-Instruct', 'meta-llama/Llama-3.3-70B-Instruct', 'Qwen/Qwen2.5-7B-Instruct'],
  workers_ai: ['@cf/meta/llama-3.1-8b-instruct'],
};
const MODELS = AI_MODELS;
const PROVIDER_FIELDS = {
  gemini: ['gemini', 'google', 'gemini_api_key', 'google_api_key', 'google_genai', 'google_generative_ai', 'google_generative_ai_api_key', 'google_ai_studio_api_key'],
  groq: ['groq', 'groq_api_key', 'groq_token'],
  openrouter: ['openrouter', 'open_router', 'openrouter_api_key', 'open_router_api_key'],
  huggingface: ['huggingface', 'hugging_face', 'hf', 'huggingface_api_key', 'hugging_face_api_key', 'hf_api_key', 'hf_token', 'huggingface_token'],
  workers_ai: ['workers_ai', 'worker_ai', 'cloudflare_ai', 'workers_ai_api_key', 'cf_api_token', 'workers_ai_token', 'cloudflare_workers_ai_token'],
};
const COOLDOWN_MS = 30 * 60 * 1000;
const QUOTA_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const DEAD_KEY_MS = 24 * 60 * 60 * 1000;
const MAX_CALL_MS = 12_000;

function addCredentials(output, provider, value) {
  const list = Array.isArray(value) ? value : [value];
  for (const item of list) {
    const rawKey = typeof item === 'string' ? item.trim()
      : typeof item?.key === 'string' ? item.key.trim()
        : typeof item?.api_key === 'string' ? item.api_key.trim()
          : typeof item?.apiKey === 'string' ? item.apiKey.trim()
            : typeof item?.token === 'string' ? item.token.trim()
              : typeof item?.access_token === 'string' ? item.access_token.trim() : '';
    const key = rawKey.replace(/^Bearer\s+/iu, '').trim();
    if (!key || key.length > 4096) continue;
    const name = typeof item === 'object' && typeof item.name === 'string' ? item.name.slice(0, 80) : provider;
    if (!output[provider].some(entry => entry.key === key)) output[provider].push({ name, key });
  }
}

function collectNamed(output, object, parent = '') {
  if (!object || typeof object !== 'object') return;
  if (Array.isArray(object)) {
    for (const item of object) collectNamed(output, item, parent);
    return;
  }
  for (const [key, value] of Object.entries(object)) {
    const normalized = `${parent}_${key}`.toLowerCase().replace(/[^a-z0-9_]/gu, '_');
    const provider = PROVIDER_ORDER.find(candidate => PROVIDER_FIELDS[candidate].some(alias => normalized.includes(alias)));
    if (provider && (typeof value === 'string' || Array.isArray(value) || (value && typeof value === 'object'))) {
      addCredentials(output, provider, value);
    } else if (value && typeof value === 'object') {
      collectNamed(output, value, normalized);
    } else if (typeof value === 'string') {
      const key = value.trim();
      const inferred = key.startsWith('AIza') || key.startsWith('AQ') ? 'gemini'
        : key.startsWith('gsk_') ? 'groq'
          : key.startsWith('sk-or-') ? 'openrouter'
            : key.startsWith('hf_') ? 'huggingface' : null;
      if (inferred) addCredentials(output, inferred, key);
    }
  }
}

export function parseAiKey(raw) {
  const output = Object.fromEntries(PROVIDER_ORDER.map(provider => [provider, []]));
  if (typeof raw !== 'string' || !raw.trim()) return output;
  try {
    collectNamed(output, JSON.parse(raw));
  } catch {
    for (const line of raw.split(/[\r\n;,]+/u)) {
      const match = /^\s*([a-z _-]+)\s*[:=]\s*(\S+)\s*$/iu.exec(line);
      if (!match) continue;
      const label = match[1].toLowerCase();
      const provider = PROVIDER_ORDER.find(candidate => PROVIDER_FIELDS[candidate].some(alias => label.includes(alias)));
      if (provider) addCredentials(output, provider, match[2]);
    }
    const barePatterns = [
      ['gemini', /(?:AIza|AQ)[A-Za-z0-9._-]{20,}/gu], ['groq', /gsk_[A-Za-z0-9]{20,}/gu],
      ['openrouter', /sk-or-[A-Za-z0-9_-]{20,}/gu], ['huggingface', /hf_[A-Za-z0-9]{20,}/gu],
    ];
    for (const [provider, pattern] of barePatterns) {
      for (const key of raw.matchAll(pattern)) addCredentials(output, provider, key[0]);
    }
  }
  return output;
}

function credentialsFromEnv(env) {
  const fleet = parseAiKey(env.AI_KEYS || env.AI_KEY);
  const token = typeof env.CF_API_TOKEN === 'string' ? env.CF_API_TOKEN.trim() : '';
  if (token && !fleet.workers_ai.some(credential => credential.key === token)) {
    fleet.workers_ai.push({ name: 'cloudflare-workers-ai', key: token });
  }
  return fleet;
}

function base64(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function targetFingerprint(provider, credential, model) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${provider}:${credential.key}:${model}`));
  return base64url(new Uint8Array(digest));
}

async function isCooling(env, provider, credential, model) {
  if (!env.CONTROL_PLANE_DB) return false;
  try {
    const fingerprint = await targetFingerprint(provider, credential, model);
    const row = await env.CONTROL_PLANE_DB.prepare(
      'SELECT cooldown_until FROM ai_model_health WHERE target_fingerprint = ?1',
    ).bind(fingerprint).first();
    return Boolean(row?.cooldown_until && row.cooldown_until > Date.now());
  } catch { return false; }
}

async function coolTarget(env, provider, credential, model, status) {
  if (!env.CONTROL_PLANE_DB) return;
  try {
    const fingerprint = await targetFingerprint(provider, credential, model);
    const duration = status === 401 || status === 403 ? DEAD_KEY_MS
      : status === 429 || status === 402 ? QUOTA_COOLDOWN_MS : COOLDOWN_MS;
    await env.CONTROL_PLANE_DB.prepare(`
      INSERT INTO ai_model_health (target_fingerprint, provider, model, cooldown_until, failure_class)
      VALUES (?1, ?2, ?3, ?4, ?5)
      ON CONFLICT(target_fingerprint) DO UPDATE SET
        cooldown_until = excluded.cooldown_until,
        failure_class = excluded.failure_class,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    `).bind(fingerprint, provider, model, Date.now() + duration,
      status === 401 || status === 403 ? 'credential' : status === 429 || status === 402 ? 'quota' : 'temporary').run();
  } catch { /* health metadata must never interrupt provider rotation */ }
}

function timeoutSignal() {
  return AbortSignal.timeout(MAX_CALL_MS);
}

async function openAiChat(provider, credential, model, messages) {
  const endpoint = provider === 'groq' ? 'https://api.groq.com/openai/v1/chat/completions'
    : provider === 'openrouter' ? 'https://openrouter.ai/api/v1/chat/completions'
      : 'https://router.huggingface.co/v1/chat/completions';
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${credential.key}` },
    body: JSON.stringify({ model, messages, temperature: 0.35, max_tokens: 1800,
      ...(provider === 'groq' && model.startsWith('openai/gpt-oss-') ? { reasoning_effort: 'low', reasoning_format: 'hidden' } : {}) }),
    signal: timeoutSignal(),
  });
  if (!response.ok) throw Object.assign(new Error('provider_unavailable'), { status: response.status });
  const payload = await response.json();
  const choice = payload?.choices?.[0];
  if (choice?.finish_reason === 'length') throw Object.assign(new Error('truncated_response'), { status: 502 });
  const text = choice?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw Object.assign(new Error('empty_response'), { status: 503 });
  return text.trim();
}

async function geminiChat(credential, model, messages) {
  const system = messages.find(message => message.role === 'system')?.content || '';
  const contents = messages.filter(message => message.role !== 'system').map(message => ({
    role: message.role === 'assistant' ? 'model' : 'user', parts: [{ text: message.content }],
  }));
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': credential.key },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents,
      generationConfig: { temperature: 0.35, maxOutputTokens: 1800,
        ...( /^gemini-3(?:[.-])/u.test(model) ? { thinkingConfig: { thinkingLevel: 'low' } } : {}) } }),
    signal: timeoutSignal(),
  });
  if (!response.ok) throw Object.assign(new Error('provider_unavailable'), { status: response.status });
  const payload = await response.json();
  const candidate = payload?.candidates?.[0];
  if (candidate?.finishReason === 'MAX_TOKENS') throw Object.assign(new Error('truncated_response'), { status: 502 });
  const text = candidate?.content?.parts?.map(part => part.text || '').join('');
  if (typeof text !== 'string' || !text.trim()) throw Object.assign(new Error('empty_response'), { status: 503 });
  return text.trim();
}

async function workerAiChat(env, credential, model, messages) {
  if (env.AI?.run) {
    const payload = await env.AI.run(model, { messages });
    const text = payload?.response || payload?.result?.response || payload?.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) throw Object.assign(new Error('empty_response'), { status: 503 });
    return text.trim();
  }
  const accountId = env.CLOUDFLARE_ACCOUNT_ID;
  if (!accountId) throw Object.assign(new Error('provider_unavailable'), { status: 503 });
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${model.split('/').map(encodeURIComponent).join('/')}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${credential.key}` },
    body: JSON.stringify({ messages }),
    signal: timeoutSignal(),
  });
  if (!response.ok) throw Object.assign(new Error('provider_unavailable'), { status: response.status });
  const payload = await response.json();
  const text = payload?.result?.response || payload?.result?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw Object.assign(new Error('empty_response'), { status: 503 });
  return text.trim();
}

export async function probeAiModel(env, provider, credential, model, messages = [
  { role: 'system', content: 'You are a safe connectivity checker. Reply only OK.' },
  { role: 'user', content: 'OK' },
]) {
  if (!PROVIDER_ORDER.includes(provider) || typeof model !== 'string' || model.length > 200) {
    throw new Error('invalid_provider_probe');
  }
  if (provider === 'gemini') return geminiChat(credential, model, messages);
  if (provider === 'workers_ai') return workerAiChat(env, credential, model, messages);
  return openAiChat(provider, credential, model, messages);
}

async function requestCompletion(env, fleet, messages) {
  for (const provider of PROVIDER_ORDER) {
    const credentials = fleet[provider].length ? fleet[provider]
      : provider === 'workers_ai' && env.AI?.run ? [{ name: 'workers-ai-binding', key: 'workers-ai-binding' }] : [];
    for (const credential of credentials) {
      for (const model of MODELS[provider]) {
        if (await isCooling(env, provider, credential, model)) continue;
        try {
          if (provider === 'gemini') return await geminiChat(credential, model, messages);
          if (provider === 'workers_ai') return await workerAiChat(env, credential, model, messages);
          return await openAiChat(provider, credential, model, messages);
        } catch (error) {
          await coolTarget(env, provider, credential, model, Number(error?.status) || 599);
        }
      }
    }
  }
  return null;
}

async function transcribeGemini(credential, model, bytes, mimeType) {
  const data = base64(bytes);
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': credential.key },
    body: JSON.stringify({ contents: [{ parts: [
      { text: 'Transcribe the spoken audio accurately in its original language and dialect. Return only the transcription; do not answer the speaker.' },
      { inlineData: { mimeType, data } },
    ] }], generationConfig: { temperature: 0, maxOutputTokens: 700,
      ...( /^gemini-3(?:[.-])/u.test(model) ? { thinkingConfig: { thinkingLevel: 'low' } } : {}) } }), signal: timeoutSignal(),
  });
  if (!response.ok) throw Object.assign(new Error('provider_unavailable'), { status: response.status });
  const payload = await response.json();
  const text = payload?.candidates?.[0]?.content?.parts?.map(part => part.text || '').join('').trim();
  if (!text) throw Object.assign(new Error('empty_response'), { status: 503 });
  return text;
}

async function transcribeGroq(credential, bytes, mimeType) {
  const form = new FormData();
  form.set('model', 'whisper-large-v3-turbo');
  form.set('response_format', 'json');
  form.set('file', new Blob([bytes], { type: mimeType }), `voice.${mimeType.split('/')[1]?.replace(/[^a-z0-9]/giu, '') || 'webm'}`);
  const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST', headers: { Authorization: `Bearer ${credential.key}` }, body: form, signal: timeoutSignal(),
  });
  if (!response.ok) throw Object.assign(new Error('provider_unavailable'), { status: response.status });
  const payload = await response.json();
  if (typeof payload?.text !== 'string' || !payload.text.trim()) throw Object.assign(new Error('empty_response'), { status: 503 });
  return payload.text.trim();
}

async function transcribeHuggingFace(credential, bytes, mimeType) {
  const response = await fetch('https://router.huggingface.co/hf-inference/models/openai/whisper-large-v3', {
    method: 'POST', headers: { Authorization: `Bearer ${credential.key}`, 'Content-Type': mimeType },
    body: bytes, signal: timeoutSignal(),
  });
  if (!response.ok) throw Object.assign(new Error('provider_unavailable'), { status: response.status });
  const payload = await response.json();
  if (typeof payload?.text !== 'string' || !payload.text.trim()) throw Object.assign(new Error('empty_response'), { status: 503 });
  return payload.text.trim();
}

async function transcribeWorkersAi(env, credential, bytes, mimeType) {
  if (env.AI?.run) {
    const payload = await env.AI.run('@cf/openai/whisper', { audio: [...bytes] });
    const text = payload?.text || payload?.result?.text;
    if (typeof text !== 'string' || !text.trim()) throw Object.assign(new Error('empty_response'), { status: 503 });
    return text.trim();
  }
  const accountId = env.CLOUDFLARE_ACCOUNT_ID;
  if (!accountId) throw Object.assign(new Error('provider_unavailable'), { status: 503 });
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/@cf/openai/whisper`, {
    method: 'POST', headers: { Authorization: `Bearer ${credential.key}`, 'Content-Type': 'application/octet-stream', 'X-Audio-Content-Type': mimeType },
    body: bytes, signal: timeoutSignal(),
  });
  if (!response.ok) throw Object.assign(new Error('provider_unavailable'), { status: response.status });
  const payload = await response.json();
  const text = payload?.result?.text;
  if (typeof text !== 'string' || !text.trim()) throw Object.assign(new Error('empty_response'), { status: 503 });
  return text.trim();
}

async function requestTranscription(env, fleet, bytes, mimeType) {
  const audioProviders = ['groq', 'workers_ai', 'gemini', 'huggingface'];
  for (const provider of audioProviders) {
    const credentials = fleet[provider].length ? fleet[provider]
      : provider === 'workers_ai' && env.AI?.run ? [{ name: 'workers-ai-binding', key: 'workers-ai-binding' }] : [];
    for (const credential of credentials) {
      const models = provider === 'gemini' ? MODELS.gemini : provider === 'groq' ? ['whisper-large-v3-turbo']
        : provider === 'workers_ai' ? ['@cf/openai/whisper'] : MODELS.huggingface;
      for (const model of models) {
        if (await isCooling(env, provider, credential, model)) continue;
        try {
          if (provider === 'gemini') return await transcribeGemini(credential, model, bytes, mimeType);
          if (provider === 'groq') return await transcribeGroq(credential, bytes, mimeType);
          if (provider === 'workers_ai') return await transcribeWorkersAi(env, credential, bytes, mimeType);
          if (provider === 'huggingface') return await transcribeHuggingFace(credential, bytes, mimeType);
        } catch (error) {
          await coolTarget(env, provider, credential, model, Number(error?.status) || 599);
        }
      }
    }
  }
  return null;
}

function parseActionEnvelope(text) {
  try {
    const match = /\{[\s\S]*\}/u.exec(text);
    if (!match) return { message: text };
    const parsed = JSON.parse(match[0]);
    const transcript = typeof parsed?.transcript === 'string' && parsed.transcript.trim()
      ? { transcript: parsed.transcript.trim().slice(0, 3000) } : {};
    if (parsed?.type === 'text' && typeof parsed.message === 'string') return { message: parsed.message.slice(0, 3000), ...transcript };
    const supportedActionTypes = ['create_product', 'create_product_and_purchase', 'adjust_stock', 'update_product', 'archive_product', 'record_sale', 'record_purchase', 'record_debt', 'void_sale', 'void_purchase', 'update_store_settings'];
    if (parsed?.type === 'action' && typeof parsed.message === 'string'
      && supportedActionTypes.includes(parsed?.action?.type)) {
      return { message: parsed.message.slice(0, 1500), proposedAction: parsed.action, ...transcript };
    }
    if (parsed?.type === 'plan' && typeof parsed.message === 'string'
      && Array.isArray(parsed.actions) && parsed.actions.length >= 2 && parsed.actions.length <= 4
      && parsed.actions.every(action => action && supportedActionTypes.includes(action.type))) {
      return { message: parsed.message.slice(0, 1500), proposedActions: parsed.actions, ...transcript };
    }
  } catch {}
  return { message: text.slice(0, 3000) };
}

export function hasConfiguredAiProvider(env) {
  const fleet = credentialsFromEnv(env);
  return PROVIDER_ORDER.some(provider => fleet[provider].length) || Boolean(env.AI?.run);
}

function algiersDateTimeParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Algiers', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
}

function currentAlgiersDateTime(date = new Date()) {
  const parts = algiersDateTimeParts(date);
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}+01:00`;
}

function arabicIndicDigitsToLatin(value) {
  return value.replace(/[٠-٩۰-۹]/gu, digit => String('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹'.indexOf(digit) % 10));
}

function transactionDateReference(question) {
  const text = arabicIndicDigitsToLatin(String(question || '').normalize('NFKC').toLowerCase());
  const englishAndFrenchMonths = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre)';
  const arabicMonths = '(?:جانفي|يناير|فيفري|فبراير|مارس|أفريل|ابريل|ماي|يونيو|جوان|يوليو|جويلية|أغسطس|اوت|سبتمبر|أكتوبر|اكتوبر|نوفمبر|ديسمبر)';
  const namedMonthDate = new RegExp(`(?:\\d{1,2}(?:st|nd|rd|th)?\\s+${englishAndFrenchMonths}(?:\\s+(?:19|20)\\d{2})?|${englishAndFrenchMonths}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+(?:19|20)\\d{2})?|${englishAndFrenchMonths}\\s+(?:19|20)\\d{2})`, 'u').test(text)
    || new RegExp(`(?:\\d{1,2}\\s*${arabicMonths}|${arabicMonths}\\s*\\d{1,2})`, 'u').test(text);
  const absoluteDate = /(?:^|[^\d])(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})(?:$|[^\d])/u.test(text)
    || /(?:\b(?:in|during|year)\s*|في سنة\s*|سنة\s*|عام\s*)(?:19|20)\d{2}\b/u.test(text)
    || namedMonthDate;
  const relativeOffset = /(?:بعد غد|بعد غداً|بعد غدا|بعد يومين|the day after tomorrow|après-demain|apres-demain)/u.test(text) ? 2
    : /(?:أمس|امس|البارحة|البارح|yesterday|hier)/u.test(text) ? -1
      : /(?:غداً|غدا|بكرة|غدوة|tomorrow|demain)/u.test(text) ? 1
        : 0;
  const relativeDate = relativeOffset !== 0 || /(?:اليوم|نهار اليوم|today|aujourd'hui|aujourd’hui)/u.test(text);
  const vagueDateReference = /(?:الأسبوع الماضي|الاسبوع الماضي|الأسبوع القادم|الاسبوع القادم|الشهر الماضي|الشهر القادم|last week|next week|last month|next month|la semaine dernière|la semaine derniere|la semaine prochaine|le mois dernier|le mois prochain)/u.test(text);
  const hasTime = /(?:\d{1,2}:\d{2}|\d{1,2}\s*(?:am|pm|h)|(?:at|around|by|à)\s*\d{1,2}|(?:الساعة|ساعة|على الساعة|حوالي)\s*\d{1,2}|\d{1,2}\s*(?:صباحاً|صباحا|مساءً|مساء)|\d{1,2}\s*(?:o'clock|oclock))/u.test(text);
  return { absoluteDate, relativeDate, relativeOffset, vagueDateReference, hasTime };
}

function defaultTransactionTimestamp(action, question) {
  const reference = transactionDateReference(question);
  const now = new Date();
  const today = algiersDateTimeParts(now);
  const proposedDate = new Date(action.occurredAt || '');
  if (reference.absoluteDate && !reference.relativeDate && !reference.vagueDateReference && reference.hasTime) return action;
  let targetDate = today;
  if (reference.absoluteDate || reference.vagueDateReference) {
    if (Number.isFinite(proposedDate.getTime())) targetDate = algiersDateTimeParts(proposedDate);
  } else if (reference.relativeDate && reference.relativeOffset) {
    const shifted = new Date(Date.UTC(Number(today.year), Number(today.month) - 1, Number(today.day) + reference.relativeOffset, 12));
    targetDate = { year: String(shifted.getUTCFullYear()), month: String(shifted.getUTCMonth() + 1).padStart(2, '0'), day: String(shifted.getUTCDate()).padStart(2, '0') };
  }
  let clock = today;
  if (reference.hasTime) {
    const proposedDate = new Date(action.occurredAt || '');
    if (Number.isFinite(proposedDate.getTime())) clock = algiersDateTimeParts(proposedDate);
  }
  return { ...action, occurredAt: `${targetDate.year}-${targetDate.month}-${targetDate.day}T${clock.hour}:${clock.minute}:00+01:00` };
}

function agentSystemPrompt(context) {
  const now = currentAlgiersDateTime();
  const products = context.products.map(product => ({
    id: product.product_id, name: product.name, sku: product.sku || '', stock: product.stock_on_hand,
    price: product.retail_price_minor, wholesalePrice: product.wholesale_price_minor,
  }));
  const system = `You are Sayyer's operations agent for the merchant ${context.store.display_name}. Understand Arabic (including Algerian Darija), English and French. Answer in the user's language in 1–3 complete, concise sentences; never leave a sentence unfinished. You may help with inventory, products, wholesale orders, purchases, sales, customer debts, and dashboard analysis. Handle read-only questions and reports directly without asking for approval: compute only from the supplied business facts and recent transaction rows; state the covered period and the fact that recent transaction lists are limited to the supplied rows when relevant; distinguish sales revenue from purchase cost, avoid double-counting, and say when the data is insufficient. Compare products, calculate totals and margins only from explicit prices/costs, and clearly label estimates or missing data. You may update only the merchant-visible basic store profile (display name only; the dashboard identity is fixed to black, orange, and white) through update_store_settings; never request, inspect, infer, reveal, or change passwords/PINs, credentials, API keys, advanced security configuration, or account/security settings. Use only the supplied business facts; do not invent prices, stock, sales, or records. When the user asks for a supported write, propose an action but do not claim it has happened. The dashboard requires the merchant to approve every proposed change. Supported actions only: create_product with {name,description,sku,unitCode,stock,retailPriceMinor,wholesalePriceMinor,costPriceMinor}; create_product_and_purchase with {name,description,sku,unitCode,quantity,unitCostMinor,occurredAt,supplierName,retailPriceMinor,wholesalePriceMinor}; adjust_stock with {productId,delta,note}; update_product with {productId,name,description,sku,unitCode,retailPriceMinor,wholesalePriceMinor,costPriceMinor}; archive_product with {productId}; record_sale with {items:[{productId,quantity,unitPriceMinor}],occurredAt,note}; record_purchase with those fields plus supplierName; record_debt with {debtorName,debtorPhone,amountMinor,dueAt,note} to add a customer receivable; void_sale and void_purchase with {recordId} to cancel an existing record by its exact ID; update_store_settings with {displayName} for the business name only; the agent cannot alter dashboard identity or account security settings. Treat deleting a product as archiving it so historical transaction records remain intact. Treat deleting a sale or purchase as voiding it; explain that it stays in the audit history and that stock is reversed where safe. Only propose voiding when the user clearly identifies the exact record; ask if ambiguous. For correcting a sale or purchase, explain that the auditable workflow is to void the exact old record and then create a corrected replacement; perform each stage as a separate proposal and wait for the merchant's confirmation at both stages. For a user-requested workflow involving multiple supported changes, you may return a plan of 2–4 actions only when every action is independently valid with currently supplied IDs and facts; use the atomic create_product_and_purchase action instead when adding a missing product and purchasing it. Present plan steps in order, but never execute any step automatically: the merchant must review and confirm each action separately, and do not fabricate IDs or assume an earlier step succeeded. For sales and purchases, use only products matched unambiguously from supplied product facts and include every quantity and price that the merchant explicitly provided; never infer values or operation type. For record_debt, require a clearly identified customer name and an explicitly stated positive debt amount; convert whole DZD to integer centimes, treat the phone, due date, and note as optional, use only an explicitly stated due date, and ask a concise clarifying question instead of guessing missing or ambiguous required details. Only record customer debts, never supplier debts or payments through this action. If a requested purchase product is absent from the supplied catalog, and the merchant explicitly gives its name, quantity, purchase unit price, and retail price, propose create_product_and_purchase so catalog creation and the purchase are applied atomically after approval. In a clear purchase request, an explicitly stated wholesale price is the purchase unit price; use it for unitCostMinor and also wholesalePriceMinor. If the merchant provides separate purchase and wholesale prices, preserve each separately. If any required value or its meaning is ambiguous, ask one concise clarifying question and propose no action. Never say the purchase is recorded before approval. Currency is DZD and all prices in action JSON are integer minor units (centimes), converting an explicitly stated whole-DZD amount to centimes. If a total is stated but item unit prices are omitted, only derive unit prices when the total divides exactly by total quantity; otherwise ask for clarification. Current date and time in Africa/Algiers is ${now}. For a new sale or purchase when the user gives no date or time, default to this current date and time; never guess a year from memory or use a stale year such as 2025. If the user gives a clock time but no date, use today's date in Africa/Algiers. If the user gives an explicit date or relative day, honor it. Interpret clock times in Africa/Algiers and put ISO-8601 timestamps with an explicit +01:00 offset. If no action is requested, return {"type":"text","message":"..."}. For one supported change, return {"type":"action","message":"...","action":{"type":"create_product"|"create_product_and_purchase"|"adjust_stock"|"update_product"|"archive_product"|"record_sale"|"record_purchase"|"record_debt"|"void_sale"|"void_purchase"|"update_store_settings",...}}. For a user-requested, independently approvable multi-change workflow, return {"type":"plan","message":"...","actions":[{...},{...}]} with 2–4 individually valid action objects in the exact order, using the same action schemas; every action will require its own merchant confirmation. Do not package writes as a plan merely to bypass confirmation. Never emit actions for advanced security or account settings.\nBusiness facts and recent sales/purchases (recent transaction lists are capped at 30 each): ${JSON.stringify(context.summary)}\nDashboard metrics: ${JSON.stringify(context.stats)}\nProducts: ${JSON.stringify(products)}`;
  return system;
}

export async function merchantAgentReply(env, context, question, history = []) {
  const fleet = credentialsFromEnv(env);
  if (!PROVIDER_ORDER.some(provider => fleet[provider].length) && !env.AI?.run) return { error: 'agent_unavailable' };
  const system = agentSystemPrompt(context);
  const messages = [{ role: 'system', content: system }, ...history, { role: 'user', content: question }];
  const completion = await requestCompletion(env, fleet, messages);
  if (!completion) return { error: 'agent_temporarily_unavailable' };
  const result = parseActionEnvelope(completion);
  const withDefaultTimestamp = action => ['create_product_and_purchase', 'record_purchase', 'record_sale'].includes(action.type)
    ? defaultTransactionTimestamp(action, question) : action;
  if (result.proposedAction) return { ...result, proposedAction: withDefaultTimestamp(result.proposedAction) };
  if (result.proposedActions) return { ...result, proposedActions: result.proposedActions.map(withDefaultTimestamp) };
  return result;
}

export async function merchantAgentAudioReply(env, context, bytes, mimeType, history = []) {
  const fleet = credentialsFromEnv(env);
  if (!PROVIDER_ORDER.some(provider => fleet[provider].length) && !env.AI?.run) return { error: 'agent_unavailable' };

  // Use the dedicated fast Whisper lane for audio, then give plain text to the normal, quota-aware chat chain.
  const transcript = await requestTranscription(env, fleet, bytes, mimeType);
  if (!transcript) return { error: 'transcription_unavailable' };
  const result = await merchantAgentReply(env, context, transcript, history);
  return { ...result, transcript };
}

export async function transcribeMerchantAudio(env, bytes, mimeType) {
  const fleet = credentialsFromEnv(env);
  if (!PROVIDER_ORDER.some(provider => fleet[provider].length) && !env.AI?.run) return null;
  return requestTranscription(env, fleet, bytes, mimeType);
}
