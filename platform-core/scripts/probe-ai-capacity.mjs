import { AI_MODELS, parseAiKey, probeAiModel } from '../merchant-agent.js';

const configured = parseAiKey(process.env.AI_KEYS || '');
const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
const report = (level, title, message) => console.log(`::${level} title=${title}::${message}`);
const freeProbeModels = {
  gemini: AI_MODELS.gemini[0],
  groq: AI_MODELS.groq[1],
  openrouter: 'openrouter/free',
  workers_ai: '@cf/meta/llama-3.1-8b-instruct',
};
const prompt = [
  { role: 'system', content: 'Reply with exactly OK. This is one controlled capacity probe.' },
  { role: 'user', content: 'OK' },
];
const RATE_HEADER = /^(?:ratelimit-(?:limit|remaining|reset)|x-ratelimit-(?:limit|remaining|reset)(?:-[a-z-]+)?|retry-after)$/iu;
const quotaHeaders = headers => Object.fromEntries([...headers.entries()]
  .filter(([name, value]) => RATE_HEADER.test(name) && value.length <= 80));

async function fetchStatus(url, headers) {
  try {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
    let code = '';
    if (!response.ok) {
      try {
        const payload = await response.clone().json();
        const error = payload?.error || payload;
        code = typeof error?.status === 'string' ? error.status
          : Number.isInteger(error?.code) ? String(error.code) : '';
      } catch { /* report status only */ }
    }
    return { status: response.status, code };
  } catch { return { status: 'network_error', code: '' }; }
}

async function firstCredential(provider, preflight) {
  for (const credential of configured[provider]) {
    const result = await preflight(credential);
    if (result.status === 200) return credential;
  }
  return null;
}

async function probeOne(provider, label, credential, model, env = {}) {
  const responses = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    const response = await originalFetch(...args);
    responses.push({ status: response.status, headers: quotaHeaders(response.headers) });
    return response;
  };
  try {
    const answer = await probeAiModel(env, provider, credential, model, prompt);
    const ok = typeof answer === 'string' && Boolean(answer.trim());
    const rateInfo = responses.map(item => Object.keys(item.headers).length
      ? Object.entries(item.headers).map(([key, value]) => `${key}=${value}`).join(', ')
      : 'no rate-limit headers').join('; ');
    const summary = `${label} ${model}: ${ok ? 'PASS' : 'FAIL'}; HTTP ${responses.map(item => item.status).join(', ') || 'none'}; ${rateInfo || 'no HTTP response'}`;
    console.log(summary);
    report(ok ? 'notice' : 'warning', `${label} capacity probe`, summary);
    return ok;
  } catch {
    const rateInfo = responses.map(item => Object.keys(item.headers).length
      ? Object.entries(item.headers).map(([key, value]) => `${key}=${value}`).join(', ')
      : 'no rate-limit headers').join('; ');
    const summary = `${label} ${model}: FAIL; HTTP ${responses.map(item => item.status).join(', ') || 'none'}; ${rateInfo || 'no HTTP response'}`;
    console.log(summary);
    report('warning', `${label} capacity probe`, summary);
    return false;
  } finally { globalThis.fetch = originalFetch; }
}

let anyProbeFailed = false;
const gemini = await firstCredential('gemini', credential => fetchStatus(
  'https://generativelanguage.googleapis.com/v1beta/models', { 'x-goog-api-key': credential.key },
));
if (gemini) anyProbeFailed = !(await probeOne('gemini', 'Gemini', gemini, freeProbeModels.gemini)) || anyProbeFailed;
else console.log('Gemini: no credential passed the model-catalog preflight; no inference probe sent.');

const groq = await firstCredential('groq', credential => fetchStatus(
  'https://api.groq.com/openai/v1/models', { Authorization: `Bearer ${credential.key}` },
));
if (groq) anyProbeFailed = !(await probeOne('groq', 'Groq', groq, freeProbeModels.groq)) || anyProbeFailed;
else console.log('Groq: no credential passed the model-catalog preflight; no inference probe sent.');

const openrouter = await firstCredential('openrouter', credential => fetchStatus(
  'https://openrouter.ai/api/v1/auth/key', { Authorization: `Bearer ${credential.key}` },
));
if (openrouter) anyProbeFailed = !(await probeOne('openrouter', 'OpenRouter', openrouter,
  freeProbeModels.openrouter)) || anyProbeFailed;
else console.log('OpenRouter: no credential passed preflight; free-model inference was not attempted.');

const hf = configured.huggingface[0];
if (hf) {
  const identity = await fetchStatus('https://huggingface.co/api/whoami-v2', { Authorization: `Bearer ${hf.key}` });
  console.log(`Hugging Face identity preflight: HTTP ${identity.status}${identity.code ? `/${identity.code}` : ''}; inference intentionally skipped to avoid prepaid usage.`);
} else console.log('Hugging Face: no token configured; no request sent.');

const cloudflareToken = process.env.CF_API_TOKEN?.trim();
if (cloudflareToken && accountId) {
  anyProbeFailed = !(await probeOne('workers_ai', 'Cloudflare Workers AI', { key: cloudflareToken },
    freeProbeModels.workers_ai, { CLOUDFLARE_ACCOUNT_ID: accountId })) || anyProbeFailed;
} else {
  console.log('Cloudflare Workers AI: missing account binding or token; no inference probe sent.');
  anyProbeFailed = true;
}

console.log('Capacity interpretation: the probe is one low-volume request per preflighted free provider and reports only rate-limit response headers when supplied. No daily account quota or supported-store count is inferred from a smoke request.');
if (anyProbeFailed) process.exitCode = 1;
