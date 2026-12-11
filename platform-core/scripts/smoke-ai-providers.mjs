import { merchantAgentReply, parseAiKey } from '../merchant-agent.js';

const configured = parseAiKey(process.env.AI_KEYS || '');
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

async function invokeSafely(env) {
  const statuses = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    try {
      const response = await originalFetch(...args);
      statuses.push(response.status);
      return response;
    } catch {
      statuses.push('network_error');
      throw new Error('provider_network_error');
    }
  };
  try {
    const result = await merchantAgentReply(env, testContext, prompt);
    return { ok: typeof result?.message === 'string' && Boolean(result.message.trim()), statuses };
  } catch {
    return { ok: false, statuses };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

function statusSummary(statuses) {
  return statuses.length ? `; HTTP outcomes: ${statuses.join(', ')}` : '; no request reached a provider';
}

for (const [label, provider] of checks) {
  const credentials = configured[provider];
  if (!credentials.length) {
    console.log(`${label}: FAIL (no matching AI_KEYS entry)`);
    report('error', label, 'No recognized provider key name found in AI_KEYS.');
    failed = true;
    continue;
  }
  const result = await invokeSafely({ AI_KEYS: JSON.stringify({ [provider]: credentials }) });
  if (result.ok) {
    console.log(`${label}: PASS (received a response)`);
    report('notice', label, `Live provider request succeeded${statusSummary(result.statuses)}.`);
  } else {
    console.log(`${label}: FAIL (no usable response)`);
    report('error', label, `Live provider request did not return a usable response${statusSummary(result.statuses)}.`);
    failed = true;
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
  if (result.ok) {
    console.log('Cloudflare Workers AI: PASS (received a response)');
    report('notice', 'Cloudflare Workers AI', `Live provider request succeeded${statusSummary(result.statuses)}.`);
  } else {
    console.log('Cloudflare Workers AI: FAIL (no usable response)');
    report('error', 'Cloudflare Workers AI', `Live provider request did not return a usable response${statusSummary(result.statuses)}.`);
    failed = true;
  }
}

if (failed) process.exitCode = 1;
