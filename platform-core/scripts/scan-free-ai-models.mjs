import { AI_MODELS, parseAiKey, probeAiModel } from '../merchant-agent.js';

const configured = parseAiKey(process.env.AI_KEYS || '');
const secretValues = [
  ...Object.values(configured).flatMap(credentials => credentials.map(({ key }) => key)),
  process.env.CF_API_TOKEN || '',
].filter(Boolean);
const report = (level, title, message) => console.log(`::${level} title=${title}::${message}`);
const prompt = [
  { role: 'system', content: 'You are a free-model connectivity test. Reply with exactly OK.' },
  { role: 'user', content: 'OK' },
];
let hadFailure = false;

function redact(text) {
  return secretValues.reduce((safe, secret) => safe.split(secret).join('[redacted]'), text);
}

async function readResponse(response) {
  let payload = null;
  try { payload = await response.clone().json(); } catch { /* keep status-only diagnostics */ }
  const error = payload?.error || payload;
  const code = typeof error?.status === 'string' ? error.status
    : Number.isInteger(error?.code) ? String(error.code) : '';
  const message = typeof error?.message === 'string' ? error.message
    : typeof error === 'string' ? error : '';
  return { status: response.status, payload, code, detail: redact(message).slice(0, 140) };
}

async function fetchJson(url, headers = {}) {
  try {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
    return await readResponse(response);
  } catch {
    return { status: 'network_error', payload: null, code: '', detail: '' };
  }
}

function summary(result) {
  return `${result.status}${result.code ? `/${result.code}` : ''}${result.detail ? ` (${result.detail})` : ''}`;
}

async function testModel(provider, credential, model, env = {}) {
  const outcomes = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    try {
      const response = await originalFetch(...args);
      outcomes.push(await readResponse(response));
      return response;
    } catch {
      outcomes.push({ status: 'network_error', code: '', detail: '' });
      throw new Error('provider_network_error');
    }
  };
  try {
    const responseText = await probeAiModel(env, provider, credential, model, prompt);
    const ok = typeof responseText === 'string' && Boolean(responseText.trim());
    return { ok, outcomes };
  } catch {
    return { ok: false, outcomes };
  } finally { globalThis.fetch = originalFetch; }
}

async function findUsableCredential(provider, preflight) {
  for (const [index, credential] of configured[provider].entries()) {
    const identity = await preflight(credential);
    console.log(`${provider} credential ${index + 1}: preflight ${summary(identity)}`);
    if (identity.status === 200) return credential;
  }
  return null;
}

async function scanConfiguredModels(provider, label, credential, modelIds, env = {}) {
  if (!credential) {
    console.log(`${label}: cannot probe models; no credential passed provider preflight`);
    report('error', label, 'No credential passed provider authentication.');
    hadFailure = true;
    return;
  }
  if (!modelIds.length) {
    console.log(`${label}: no configured candidates are listed as available by the provider`);
    report('error', label, 'No configured candidate models are currently listed as available.');
    hadFailure = true;
    return;
  }
  let passed = 0;
  for (const model of modelIds) {
    const result = await testModel(provider, credential, model, env);
    const labelForModel = `${label} · ${model}`;
    if (result.ok) {
      passed++;
      console.log(`${labelForModel}: PASS (${result.outcomes.map(summary).join(', ')})`);
      report('notice', labelForModel, `Free-tier smoke test succeeded: ${result.outcomes.map(summary).join(', ')}.`);
    } else {
      console.log(`${labelForModel}: FAIL (${result.outcomes.map(summary).join(', ') || 'no HTTP response'})`);
      report('error', labelForModel, `No usable response: ${result.outcomes.map(summary).join(', ') || 'no HTTP response'}.`);
    }
  }
  console.log(`${label}: ${passed}/${modelIds.length} candidate models passed`);
  if (passed < modelIds.length) hadFailure = true;
}

const geminiKey = await findUsableCredential('gemini', credential => fetchJson(
  'https://generativelanguage.googleapis.com/v1beta/models', { 'x-goog-api-key': credential.key },
));
if (geminiKey) {
  const catalog = await fetchJson('https://generativelanguage.googleapis.com/v1beta/models', { 'x-goog-api-key': geminiKey.key });
  const candidates = (catalog.payload?.models || [])
    .filter(model => model.supportedGenerationMethods?.includes('generateContent')
      && /gemini.*flash/iu.test(model.name || '')
      && !/(image|tts|omni|gemini-2\.5)/iu.test(model.name || ''))
    .map(model => String(model.name).replace(/^models\//u, ''));
  console.log(`Gemini: ${candidates.length} account-listed Flash/Flash-Lite text-generation models`);
  await scanConfiguredModels('gemini', 'Gemini', geminiKey, candidates);
} else {
  await scanConfiguredModels('gemini', 'Gemini', null, AI_MODELS.gemini);
}

const groqKey = await findUsableCredential('groq', credential => fetchJson(
  'https://api.groq.com/openai/v1/models', { Authorization: `Bearer ${credential.key}` },
));
if (groqKey) {
  const catalog = await fetchJson('https://api.groq.com/openai/v1/models', { Authorization: `Bearer ${groqKey.key}` });
  const candidates = (catalog.payload?.data || [])
    .filter(model => model.id && model.active !== false
      && !/(whisper|speech|tts|embedding|moderation|guard|orpheus)/iu.test(model.id))
    .map(model => model.id);
  console.log(`Groq: ${candidates.length} active account-listed chat models`);
  await scanConfiguredModels('groq', 'Groq', groqKey, candidates);
} else {
  await scanConfiguredModels('groq', 'Groq', null, AI_MODELS.groq);
}

const openrouterCatalog = await fetchJson('https://openrouter.ai/api/v1/models');
const freeOpenrouterIds = (openrouterCatalog.payload?.data || []).filter(model => {
  const promptPrice = Number(model.pricing?.prompt);
  const completionPrice = Number(model.pricing?.completion);
  const isFree = model.id === 'openrouter/free' || model.id?.endsWith(':free')
    || (Number.isFinite(promptPrice) && Number.isFinite(completionPrice) && promptPrice === 0 && completionPrice === 0);
  const inputModes = model.architecture?.input_modalities || [];
  const outputModes = model.architecture?.output_modalities || [];
  const isTextChat = model.id === 'openrouter/free'
    || (inputModes.includes('text') && outputModes.includes('text'));
  return isFree && isTextChat;
}).map(model => model.id);
console.log(`OpenRouter public free-model catalog: ${freeOpenrouterIds.length} model IDs`);
if (freeOpenrouterIds.length) {
  report('notice', 'OpenRouter free catalog', `${freeOpenrouterIds.length} free model IDs: ${freeOpenrouterIds.slice(0, 100).join(', ')}`);
}
const openrouterKey = await findUsableCredential('openrouter', credential => fetchJson(
  'https://openrouter.ai/api/v1/auth/key', { Authorization: `Bearer ${credential.key}` },
));
if (openrouterKey) {
  await scanConfiguredModels('openrouter', 'OpenRouter', openrouterKey,
    freeOpenrouterIds.length ? freeOpenrouterIds : AI_MODELS.openrouter);
} else {
  console.log('OpenRouter: inference probes skipped; authentication is rejected, so no models are usable with this account key.');
  report('error', 'OpenRouter', `Found ${freeOpenrouterIds.length} public free model IDs, but the configured key did not pass authentication.`);
  hadFailure = true;
}

const hfKey = await findUsableCredential('huggingface', credential => fetchJson(
  'https://huggingface.co/api/whoami-v2', { Authorization: `Bearer ${credential.key}` },
));
if (!hfKey) {
  console.log('Hugging Face: inference probes skipped; no configured token passed identity preflight.');
  report('error', 'Hugging Face', 'No configured token passed identity preflight.');
  hadFailure = true;
} else {
  console.log('Hugging Face: identity is valid, but prior live inference returned HTTP 402 requiring prepaid credits; skipping model calls to avoid unnecessary paid attempts.');
  report('notice', 'Hugging Face', 'Token is valid; model probes intentionally skipped because the account requires prepaid inference credits.');
}

const cloudflareToken = process.env.CF_API_TOKEN?.trim();
const cloudflareEnv = { CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID };
if (!cloudflareToken || !cloudflareEnv.CLOUDFLARE_ACCOUNT_ID) {
  console.log('Cloudflare Workers AI: model probes skipped because CF_API_TOKEN or account ID is missing.');
  report('error', 'Cloudflare Workers AI', 'Missing CF_API_TOKEN or account ID.');
  hadFailure = true;
} else {
  await scanConfiguredModels('workers_ai', 'Cloudflare Workers AI', { key: cloudflareToken }, AI_MODELS.workers_ai, cloudflareEnv);
}

if (hadFailure) process.exitCode = 1;
