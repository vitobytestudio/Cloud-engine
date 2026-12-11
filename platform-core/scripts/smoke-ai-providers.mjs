import { merchantAgentReply, parseAiKey } from '../merchant-agent.js';

const configured = parseAiKey(process.env.AI_KEYS || '');
const testContext = {
  store: { display_name: 'Sayyer connection check' },
  summary: {},
  stats: {},
  products: [],
};
const prompt = 'Reply with exactly OK. This is a connectivity check; do not access or change any data.';
const checks = [
  ['Gemini', 'gemini'],
  ['Groq', 'groq'],
  ['OpenRouter', 'openrouter'],
  ['Hugging Face', 'huggingface'],
];
let failed = false;

for (const [label, provider] of checks) {
  const credentials = configured[provider];
  if (!credentials.length) {
    console.log(`${label}: SKIP (no matching name in AI_KEYS)`);
    failed = true;
    continue;
  }
  try {
    const result = await merchantAgentReply({
      AI_KEYS: JSON.stringify({ [provider]: credentials }),
    }, testContext, prompt);
    if (typeof result?.message !== 'string' || !result.message.trim()) throw new Error('no response');
    console.log(`${label}: PASS (received a response)`);
  } catch {
    console.log(`${label}: FAIL (no usable response)`);
    failed = true;
  }
}

if (!process.env.CF_API_TOKEN?.trim()) {
  console.log('Cloudflare Workers AI: SKIP (CF_API_TOKEN is not configured)');
  failed = true;
} else if (!process.env.CLOUDFLARE_ACCOUNT_ID?.trim()) {
  console.log('Cloudflare Workers AI: FAIL (account ID is not configured)');
  failed = true;
} else {
  try {
    const result = await merchantAgentReply({
      CF_API_TOKEN: process.env.CF_API_TOKEN,
      CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
    }, testContext, prompt);
    if (typeof result?.message !== 'string' || !result.message.trim()) throw new Error('no response');
    console.log('Cloudflare Workers AI: PASS (received a response)');
  } catch {
    console.log('Cloudflare Workers AI: FAIL (no usable response)');
    failed = true;
  }
}

if (failed) process.exitCode = 1;
