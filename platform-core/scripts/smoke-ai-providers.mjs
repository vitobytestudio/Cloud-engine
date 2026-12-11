import { merchantAgentReply, parseAiKey } from '../merchant-agent.js';

const configured = parseAiKey(process.env.AI_KEYS || '');
const secretValues = [
  ...Object.values(configured).flatMap(credentials => credentials.map(({ key }) => key)),
  process.env.CF_API_TOKEN || '',
].filter(Boolean);
const testContext = {
  store: { display_name: 'Sayyer connection check' },
  summary: {},
  stats: {},
  products: [],
};
const prompt = 'Reply with exactly OK. This is a connectivity check; do not access or change any data.';
const report = (level, title, message) => console.log(`::${level} title=${title}::${message}`);
const checks = [
  ['Gemini', 'gemini'],
  ['Groq', 'groq'],
  ['OpenRouter', 'openrouter'],
  ['Hugging Face', 'huggingface'],
];
let failed = false;

function redact(text) {
  return secretValues.reduce((safe, secret) => safe.split(secret).join('[redacted]'), text);
}

async function invokeSafely(env) {
  const outcomes = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    try {
      const response = await originalFetch(...args);
      let code = '';
      let detail = '';
      if (!response.ok) {
        try {
          const payload = await response.clone().json();
          const error = payload?.error || payload;
          code = typeof error?.status === 'string' ? error.status
            : Number.isInteger(error?.code) ? String(error.code) : '';
          detail = typeof error?.message === 'string' ? redact(error.message).slice(0, 160) : '';
        } catch { /* status alone is a safe diagnostic */ }
      }
      outcomes.push({ status: response.status, code, detail });
      return response;
    } catch {
      outcomes.push({ status: 'network_error', code: '', detail: '' });
      throw new Error('provider_network_error');
    }
  };
  try {
    const result = await merchantAgentReply(env, testContext, prompt);
    return { ok: typeof result?.message === 'string' && Boolean(result.message.trim()), outcomes };
  } catch {
    return { ok: false, outcomes };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

function statusSummary(outcomes) {
  if (!outcomes.length) return 'No request reached a provider.';
  return `HTTP outcomes: ${outcomes.map(({ status, code, detail }) =>
    `${status}${code ? `/${code}` : ''}${detail ? ` (${detail})` : ''}`).join('; ')}.`;
}

for (const [providerLabel, provider] of checks) {
  const credentials = configured[provider];
  if (!credentials.length) {
    console.log(`${providerLabel}: FAIL (no matching AI_KEYS entry)`);
    report('error', providerLabel, 'No recognized provider key name found in AI_KEYS.');
    failed = true;
    continue;
  }
  for (const [index, credential] of credentials.entries()) {
    const label = `${providerLabel} key ${index + 1}${provider === 'gemini' && credential.key.startsWith('AQ') ? ' (AQ prefix)' : ''}`;
    const result = await invokeSafely({ AI_KEYS: JSON.stringify({ [provider]: [credential] }) });
    const summary = statusSummary(result.outcomes);
    if (result.ok) {
      console.log(`${label}: PASS (received a response)`);
      report('notice', label, `Live provider request succeeded. ${summary}`);
    } else {
      console.log(`${label}: FAIL (no usable response)`);
      report('error', label, `Live provider request did not return a usable response. ${summary}`);
      failed = true;
    }
  }
}

if (!process.env.CF_API_TOKEN?.trim()) {
  console.log('Cloudflare Workers AI: FAIL (CF_API_TOKEN is not configured)');
  report('error', 'Cloudflare Workers AI', 'CF_API_TOKEN is not available to this workflow.');
  failed = true;
} else if (!process.env.CLOUDFLARE_ACCOUNT_ID?.trim()) {
  console.log('Cloudflare Workers AI: FAIL (account ID is not configured)');
  report('error', 'Cloudflare Workers AI', 'Account ID is not configured.');
  failed = true;
} else {
  const result = await invokeSafely({
    CF_API_TOKEN: process.env.CF_API_TOKEN,
    CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
  });
  const summary = statusSummary(result.outcomes);
  if (result.ok) {
    console.log('Cloudflare Workers AI: PASS (received a response)');
    report('notice', 'Cloudflare Workers AI', `Live provider request succeeded. ${summary}`);
  } else {
    console.log('Cloudflare Workers AI: FAIL (no usable response)');
    report('error', 'Cloudflare Workers AI', `Live provider request did not return a usable response. ${summary}`);
    failed = true;
  }
}

if (failed) process.exitCode = 1;
