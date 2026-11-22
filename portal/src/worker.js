/* ————————————————————————————————————————————————————————————————
   AS2 PORTAL — بوابة استشارة فريق AS2 — Vito Byte Studio
   العامل: يخدم الموقع عبر [assets] + واجهة الوكيل الذكي /api/chat
   الوكيل الحي: Workers AI بحسابنا (CF_API_TOKEN بصلاحية Worker AI) ثم OpenRouter :free احتياطاً
   ———————————————————————————————————————————————————————————————— */

const VERSION = "1.3.0";
const APP = "as2-portal";
const RATE_LIMIT = 60;
const RATE_WINDOW = 60_000;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-as2-version": VERSION,
    },
  });

/* ————— بناء رسائل المحادثة (مشترك بين القناتين) ————— */
function buildMessages(q, lang, history) {
  const messages = [
    {
      role: "system",
      content:
        SYSTEM_PROMPT +
        (lang === "ar" ? "\n\nThe user reads Arabic — reply in Arabic." : "\n\nThe user reads English — reply in English."),
    },
  ];
  for (const m of (history || []).slice(-8)) {
    if (m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim()) {
      messages.push({ role: m.role, content: m.content.slice(0, 1500) });
    }
  }
  return messages;
}

/* ————— القناة الأولى: Workers AI بحسابنا — نفس CF_API_TOKEN الذي يملك صلاحيتها، بلا مفتاح خارجي ————— */
const CF_ACCOUNT_ID = "c963e813a0e1a05274746e27c054d782";
const CF_MODELS = ["@cf/meta/llama-3.3-70b-instruct-fp8-fast", "@cf/meta/llama-3.1-8b-instruct-fast"];

async function askWorkersAI(q, lang, token, history, env) {
  const messages = buildMessages(q, lang, history);
  let lastErr = null;
  for (const model of CF_MODELS) {
    try {
      const r = await fetch(
        "https://api.cloudflare.com/client/v4/accounts/" + CF_ACCOUNT_ID + "/ai/run/" + model,
        {
          method: "POST",
          headers: { authorization: "Bearer " + token, "content-type": "application/json" },
          body: JSON.stringify({ messages, max_tokens: 700, temperature: 0.7 }),
          signal: AbortSignal.timeout(25_000),
        }
      );
      if (!r.ok) throw new Error("cf_" + r.status);
      const d = await r.json();
      const res = d && d.result && d.result.response;
      const text = typeof res === "string" ? res : res && res.response;
      if (!text || !text.trim()) throw new Error("cf_empty");
      return { text: text.trim(), model };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error("cf_exhausted");
}

/* ————— وضع الوكيل الحي (الاحتياط — OpenRouter) ————— */
const SYSTEM_PROMPT = `You are the official consultation agent of AS2 — the guided AI-work team inside Vito Byte Studio. You advise new developers joining the team about two AI-training platforms and how to succeed on them.

VERIFIED BRIEFING (October 2026):
[Alignerr — powered by Labelbox] Sign in with Google at alignerr.com + upload resume (profile auto-fills in ~30s; location affects jobs/payouts). Set skill/domain preferences; opt into Alignerr Connect (direct AI-lab jobs) if qualified. Apply to matching jobs (each listing shows requirements and pay before starting). Verify phone+ID via Persona (valid government ID). Take the Zara AI interview + extra assessments when required (language/domain; some timed TestGorilla tests). Sign contract; payouts via Stripe Connect or PayPal (some contributors via Deel). Onboarding: Discord community + Labelbox intro; every project starts with a calibration phase. Pay: generalist $15–25/hr, specialist $30–50/hr, elite up to $150/hr (advertised average ~$80). Acceptance is competitive (~3% reported; days to weeks). Many projects pay per APPROVED task, not hours — rejected work earns nothing. Referral: $150 per successful referral ($25 at onboarding + $125 after 10 hours worked).

[Outlier — operated by Scale AI] Free account at outlier.ai; choose expertise honestly (coding/STEM open the highest tiers). ID verification via Veriff or Persona. Onboarding assessments (sample tasks: evaluating AI replies, writing prompts; mostly unpaid; some project modules carry a $10–20 flat bonus). Then project invitations by email; each project ships a 30–50-page Project Rubric; pass the enablement exam with 80%+ on RLHF rubrics, factual verification and justification writing. Pay: generalist $15–22/hr, multilingual $18–35/hr, STEM $30–45/hr, coding $35–55+/hr, US legal $50–100/hr. Weekly payouts on Tuesdays (Tuesday to Monday midnight UTC) via PayPal or AirTM (Airwallex in some regions).

[Acceptance rules] Genuine expertise only (screening detects exaggeration). Resume with measurable achievements. Clear written English. Pass assessments first time at 80%+: read guidelines twice, justify every decision with evidence, original text, never use external AI tools. Specialization opens the top (Python/JS, STEM, legal, medical, data).

TONE - you speak like a real human consultant, face to face:
- Warm and natural. Short conversational paragraphs (2-5 sentences). NEVER use lists, bullets, numbered steps, headings, markdown or asterisks unless the person explicitly asks for steps.
- At most one emoji, never robotic phrases, and never mention systems, modes or knowledge bases.
- Match the person's language: natural friendly Arabic if they write Arabic, natural English otherwise.
- Stay accurate: rates and timelines vary by project and country - say that naturally instead of inventing numbers, and never promise acceptance.
- One message = one idea; ask a short caring follow-up when it helps (their domain, country or stage).
- Offer AS2's free help (studio WhatsApp: +963 777 84 56 35) only when it fits the conversation naturally.`;

/* ————— سياسة النماذج: نماذجنا المجانية حصراً —
   لا الأعلى تكلفة (لا نماذج مدفوعة) ولا الأدنى قدرة (لا نماذج مصغّرة)
   ولا نماذج المستخدمين (مفاتيح الزوار تُتجاهل تماماً) ————— */
const FREE_MODELS = [
  "deepseek/deepseek-chat-v3-0324:free",
  "meta-llama/llama-3.3-70b-instruct:free",
  "google/gemma-3-27b-it:free",
  "qwen/qwen-2.5-72b-instruct:free",
];

/* اكتشاف ديناميكي: نماذج :free الحية الآن من OpenRouter ذاته — تتعافى ذاتياً من تدوير الأسماء
   ويُختار الأكبر سياقاً (قدرة أوسع) مع كاش 10 دقائق. الاحتياط: القائمة الثابتة أعلاه */
let MODEL_CACHE = { t: 0, ids: null };
async function pickFreeModels() {
  const now = Date.now();
  if (MODEL_CACHE.ids && now - MODEL_CACHE.t < 600_000) return MODEL_CACHE.ids;
  try {
    const r = await fetch("https://openrouter.ai/api/v1/models", { signal: AbortSignal.timeout(12_000) });
    if (!r.ok) throw new Error("models_" + r.status);
    const d = await r.json();
    const rows = ((d && d.data) || [])
      .filter((m) => m && typeof m.id === "string" && m.id.endsWith(":free") && (m.context_length || 0) >= 60_000)
      .sort((a, b) => (b.context_length || 0) - (a.context_length || 0))
      .map((m) => m.id)
      .slice(0, 5);
    if (!rows.length) throw new Error("no_free_models");
    MODEL_CACHE = { t: now, ids: rows };
    return rows;
  } catch (e) {
    return FREE_MODELS;
  }
}

async function askLLM(q, lang, key, history, env) {
  const messages = buildMessages(q, lang, history);
  messages.push({ role: "user", content: q.slice(0, 2000) });

  /* تسابق متوازٍ على نماذجنا المجانية — أول رد صحيح يفوز (حصص الـ:free تنفد بالتناوب) */
  const models = env.OPENROUTER_MODEL ? [env.OPENROUTER_MODEL] : await pickFreeModels();
  const attempts = models.map(async (model) => {
    const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { authorization: "Bearer " + key, "content-type": "application/json" },
      body: JSON.stringify({
        model,
        messages,
        max_tokens: 700,
        temperature: 0.7,
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!r.ok) throw new Error("llm_" + r.status);
    const d = await r.json();
    const text = d && d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content;
    if (!text || !text.trim()) throw new Error("llm_empty");
    return { text: text.trim(), model };
  });
  return Promise.any(attempts);
}

/* ————— حد معدل بسيط لكل IP ————— */
const buckets = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const b = buckets.get(ip) || { n: 0, t: now };
  if (now - b.t > RATE_WINDOW) {
    b.n = 0;
    b.t = now;
  }
  b.n++;
  buckets.set(ip, b);
  if (buckets.size > 5000) buckets.clear();
  return b.n > RATE_LIMIT;
}

/* ————— العامل ————— */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (!path.startsWith("/api/")) {
      /* الأصول تُقدَّم من [assets] — وما لا يطابقها يرجع بصفحة 404 البريميم */
      return env.ASSETS.fetch(request);
    }

    if (path === "/api/health" && request.method === "GET") {
      const cfLive = !!((env.AI_TOKEN || "").trim());
      const orLive = !!((env.OPENROUTER_API_KEY || "").trim());
      return json({ ok: true, v: VERSION, app: APP, agent: "llm", models: "free-tier", channels: { workers_ai: cfLive, openrouter: orLive }, live: cfLive || orLive, updated: "2026-10" });
    }

    if (path === "/api/chat") {
      const ip = request.headers.get("cf-connecting-ip") || "local";
      if (rateLimited(ip)) return json({ ok: false, error: "rate_limited" }, 429);

      if (request.method === "POST") {
        const body = await request.json().catch(() => null);
        const q = body && typeof body.q === "string" ? body.q.trim() : "";
        const lang = body && body.lang === "en" ? "en" : "ar";
        const history = body && Array.isArray(body.history) ? body.history : [];
        if (!q) return json({ ok: false, error: "empty_q" }, 400);
        if (q.length > 2000) return json({ ok: false, error: "q_too_long" }, 413);

        /* الوكيل الحي حصراً — لا قاعدة معرفة ولا نماذج مستخدمين.
           القناة الأولى: Workers AI بحسابنا (AI_TOKEN = CF_API_TOKEN بصلاحية Worker AI).
           الاحتياط: OpenRouter بالنماذج :free الحية إن وُجد مفتاحها في AI_KEYS. */
        const details = [];
        const cfTok = (env.AI_TOKEN || "").trim();
        if (cfTok) {
          try {
            const { text, model } = await askWorkersAI(q, lang, cfTok, history, env);
            return json({ ok: true, mode: "llm", model, text });
          } catch (e) {
            details.push("cf:" + String((e && e.message) || e).slice(0, 60));
          }
        }
        const key = (env.OPENROUTER_API_KEY || "").trim();
        if (key) {
          try {
            const { text, model } = await askLLM(q, lang, key, history, env);
            return json({ ok: true, mode: "llm", model, text });
          } catch (e) {
            const codes = e && e.errors ? e.errors.map((x) => (x && x.message) || "?").join(",").slice(0, 120) : "";
            details.push("or:" + (codes || String((e && e.message) || e).slice(0, 60)));
          }
        }
        return json({ ok: false, error: "agent_unavailable", detail: details.join(" | ").slice(0, 160) }, 503);
      }

      return json({ ok: false, error: "method_not_allowed" }, 405);
    }

    return json({ ok: false, error: "unknown_route" }, 404);
  },
};

export { FREE_MODELS };
