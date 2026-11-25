/* ═══ VITOSITES — عقل الوكيل: أسطول المزودات المجانية بسلسلة التناوب ودفتر الصحة ═══
   الاصطلاح الملزم: كل المفاتيح من سر AI_KEYS (نفس مفاتيح نكسوس حرفياً) — لا سر جديد ولا --var */
import type { Env } from "./env";

type Provider = "gemini" | "groq" | "openrouter";
type Cred = { name: string; key: string };
type Target = { p: Provider; acct: string; key: string; model: string };

/* سياسة المالك المقفلة: لا انتقال لمزود تالٍ إلا بعد استنفاد كل نماذجه المجانية (كل حساب × كل نموذج) */
const GEMINI_MODELS = [
  "gemma-3-27b-it", "gemini-2.0-flash-lite", "gemini-2.0-flash", "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite", "gemini-3-flash-preview", "gemini-3.6-flash", "gemini-3.8-flash",
];
const GROQ_MODELS = ["openai/gpt-oss-20b", "openai/gpt-oss-120b", "qwen/qwen3.8-27b"];
const OPENROUTER_MODELS = [
  "openrouter/free", "openai/gpt-oss-120b:free", "openai/gpt-oss-20b:free", "google/gemma-3-27b-it:free",
  "qwen/qwen3-235b-a22b:free", "meta-llama/llama-3.3-70b-instruct:free",
];

export function parseFleet(raw: string | undefined): Target[] {
  if (!raw) return [];
  const out: Target[] = [];
  const seen = new Set<string>();
  const push = (p: Provider, cred: Cred, models: string[]) => {
    const k = (cred?.key || "").trim();
    if (!k || seen.has(`${p}:${k}`)) return;
    seen.add(`${p}:${k}`);
    for (const m of models) out.push({ p, acct: cred.name || p, key: k, model: m });
  };
  /* الماسح الخام أولاً: مفاتيح عارية أو قوائم نصية بأي صيغة */
  const grab = (re: RegExp, p: Provider, models: string[]) => {
    for (const m of raw.matchAll(new RegExp(re.source, "g"))) push(p, { name: "raw-" + m[0].slice(-6), key: m[0] }, models);
  };
  grab(/AIza[A-Za-z0-9_-]{30,}/, "gemini", GEMINI_MODELS);
  grab(/AQ[A-Za-z0-9._-]{30,}/, "gemini", GEMINI_MODELS);
  grab(/gsk_[A-Za-z0-9]{20,}/, "groq", GROQ_MODELS);
  grab(/sk-or-[A-Za-z0-9_-]{20,}/, "openrouter", OPENROUTER_MODELS);
  if (!out.some((t) => t.p === "openrouter")) {
    for (const m of raw.matchAll(/sk-[A-Za-z0-9_-]{30,}/g)) { push("openrouter", { name: "raw-" + m[0].slice(-6), key: m[0] }, OPENROUTER_MODELS); break; }
  }
  const creds = (v: unknown): Cred[] => {
    if (typeof v === "string") return [{ name: "acc", key: v }];
    if (Array.isArray(v)) return v.map((x) => (typeof x === "string" ? { name: "acc", key: x } : { name: String(x?.name ?? "acc"), key: String(x?.key ?? x?.api_token ?? x?.token ?? "") }));
    if (v && typeof v === "object") return [{ name: String((v as any).name ?? "acc"), key: String((v as any).key ?? (v as any).api_token ?? "") }];
    return [];
  };
  try {
    let j: any = JSON.parse(raw);
    if (typeof j === "string") j = { gemini: j };
    const flatKey = (base: string) => {
      for (const k of Object.keys(j)) {
        const kl = k.toLowerCase();
        if (kl.includes(base) && (kl.includes("key") || kl.includes("token")) && typeof j[k] === "string" && j[k].length > 10)
          return [{ name: k, key: j[k] }];
      }
      return [];
    };
    const all = (...cs: Cred[][]): Cred[] => cs.find((c) => c.length) ?? [];
    const gms = all(creds(j.gemini), creds(j.Gemini), creds(j.GEMINI), flatKey("gemini"), flatKey("google"));
    const gqs = all(creds(j.groq), creds(j.Groq), creds(j.GROQ), flatKey("groq"));
    const ors = all(creds(j.openrouter), creds(j.OpenRouter), creds(j.OPENROUTER), flatKey("openrouter"));
    for (const c of gms) push("gemini", c, GEMINI_MODELS);
    for (const c of gqs) push("groq", c, GROQ_MODELS);
    for (const c of ors) push("openrouter", c, OPENROUTER_MODELS);
    const scan = (v: unknown) => {
      if (typeof v === "string") {
        const k = v.trim();
        if (k.startsWith("AIza") && !out.some((t) => t.p === "gemini")) push("gemini", { name: "scan", key: k }, GEMINI_MODELS);
        else if (k.startsWith("gsk_") && !out.some((t) => t.p === "groq")) push("groq", { name: "scan", key: k }, GROQ_MODELS);
        else if (k.startsWith("sk-or-v1-") && !out.some((t) => t.p === "openrouter")) push("openrouter", { name: "scan", key: k }, OPENROUTER_MODELS);
      } else if (Array.isArray(v)) v.forEach(scan);
      else if (v && typeof v === "object") Object.values(v as Record<string, unknown>).forEach(scan);
    };
    scan(j);
  } catch {}
  return out;
}

const DAY_S = 86400;
const COOLDOWN_MS = 10 * 60_000;
const MODEL_DEAD_MS = 60 * 60_000;
const KEY_DEAD_MS = 24 * 60 * 60_000;
const CALL_TIMEOUT_MS = 15_000;
const BUDGET_MS = 22_000; /* سقف كلي لبناء النصوص — بعده تركيب مبسط فوراً (البناء لا يُعلَّق) */

async function healthy(env: Env, t: Target): Promise<boolean> {
  const cd = await env.CACHE_KV.get(`ai:cd:${t.p}:${t.acct}:${t.model}`);
  if (cd && Number(cd) > Date.now()) return false;
  const kd = await env.CACHE_KV.get(`ai:kd:${t.p}:${t.acct}`);
  if (kd && Number(kd) > Date.now()) return false;
  return true;
}
async function markFail(env: Env, t: Target, err: string): Promise<void> {
  /* التصنيف: 401/403 يبرّد الحساب كله يوماً — 404 نموذج ساعة — ضغط/خادم عشر دقائق — 599 مهلة/شبكة */
  if (/:(401|403)$/.test(err)) {
    await env.CACHE_KV.put(`ai:kd:${t.p}:${t.acct}`, String(Date.now() + KEY_DEAD_MS), { expirationTtl: DAY_S });
    return;
  }
  const ttl = /:404$/.test(err) ? MODEL_DEAD_MS : COOLDOWN_MS;
  await env.CACHE_KV.put(`ai:cd:${t.p}:${t.acct}:${t.model}`, String(Date.now() + ttl), { expirationTtl: DAY_S });
}

type Msg = { role: "user" | "assistant"; content: string };

async function callGemini(env: Env, t: Target, sys: string, msgs: Msg[], ms: number): Promise<string> {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${t.model}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": t.key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: sys }] },
      contents: msgs.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
      generationConfig: { maxOutputTokens: 600, temperature: 0.8 },
    }),
    signal: AbortSignal.timeout(ms),
  });
  if (!res.ok) throw new Error(`gemini:${res.status}`);
  const j = (await res.json()) as any;
  const text = j?.candidates?.[0]?.content?.parts?.map((p: any) => p.text).join("") ?? "";
  if (!text) throw new Error("gemini:empty");
  return text;
}

async function callOpenAIish(env: Env, url: string, t: Target, sys: string, msgs: Msg[], ms: number): Promise<string> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${t.key}` },
    body: JSON.stringify({ model: t.model, messages: [{ role: "system", content: sys }, ...msgs], max_tokens: 600, temperature: 0.8 }),
    signal: AbortSignal.timeout(ms),
  });
  if (!res.ok) throw new Error(`${t.p}:${res.status}`);
  const j = (await res.json()) as any;
  const text = j?.choices?.[0]?.message?.content ?? "";
  if (!text) throw new Error(`${t.p}:empty`);
  return text;
}

/* ═══ برومبت الوكيل الدردِش — قصير جوهري (قاعدة المالك): يجيب بلغة الزائر، الإنجليزية افتراضية ═══ */
export const AGENT_SYS =
  "You are VITO's website-building agent — warm, world-class, brief (1-3 short sentences). " +
  "Reply in the visitor's language: English by default; if they write in Arabic, reply in warm simple Arabic. " +
  "Learn about their business naturally, then invite them to tap the \"Create my website\" button to pick a template. " +
  "Never invent prices or features. Never ask for passwords or payment details.";

export async function fleetChat(env: Env, sys: string, msgs: Msg[]): Promise<string | null> {
  const deadline = Date.now() + BUDGET_MS;
  for (const t of parseFleet(env.AI_KEYS)) {
    const remain = deadline - Date.now();
    if (remain < 3000) return null; /* لا حرق سقف البناء على مزود تالٍ */
    if (!(await healthy(env, t))) continue;
    try {
      const ms = Math.min(CALL_TIMEOUT_MS, remain);
      if (t.p === "gemini") return await callGemini(env, t, sys, msgs, ms);
      if (t.p === "groq") return await callOpenAIish(env, "https://api.groq.com/openai/v1/chat/completions", t, sys, msgs, ms);
      return await callOpenAIish(env, "https://openrouter.ai/api/v1/chat/completions", t, sys, msgs, ms);
    } catch (e) {
      const msg = String((e as Error)?.message || e);
      await markFail(env, t, /:(\d{3})$/.test(msg) ? msg : `${t.p}:599`);
    }
  }
  return null;
}

/* ═══ برومبت كتابة نصوص الموقع — قصير جوهري (قاعدة المالك): من كامل محادثة العميل، بلغته ═══ */
const BRAIN_SYS = "You write copy for world-class company websites - Linear/Superhuman calibre. Match the client's language (English by default; Arabic if they used Arabic). Hard rules: be concrete and specific; one clear value proposition; active voice; NEVER use cliches like 'passionate', 'we are the best', 'high quality', 'your trusted partner'; no filler words; tagline under 10 words stating exactly what they do and for whom; services are specific deliverables, not vague categories.";

export function buildBrainPrompt(transcript: string[]): string {
  const lines = transcript.filter(Boolean).slice(-14).map((l) => "- " + l.slice(0, 220)).join("\n");
  return `Conversation with a new client:\n${lines || "(silent client)"}\n\nWrite their website copy. Reply with JSON only, no text outside:\n{"tagline":"catchy line, max 12 words","about":"25-45 words about section highlighting what makes them special","services":["3-6 services, max 6 words each"]}`;
}

export type SiteCopy = { tagline: string; about: string; services: string[] };

export function extractCopy(text: string): SiteCopy | null {
  try {
    const cleaned = text.replace(/```[a-z]*\n?/gi, "").trim();
    const i = cleaned.indexOf("{"), j = cleaned.lastIndexOf("}");
    if (i < 0 || j <= i) return null;
    const o = JSON.parse(cleaned.slice(i, j + 1)) as { tagline?: unknown; about?: unknown; services?: unknown };
    const tagline = typeof o.tagline === "string" ? o.tagline.trim() : "";
    const about = typeof o.about === "string" ? o.about.trim() : "";
    const services = Array.isArray(o.services) ? o.services.filter((s) => typeof s === "string" && s.trim().length >= 2).map((s) => (s as string).trim()) : [];
    if (tagline.length < 3 || tagline.length > 160 || about.length < 10 || about.length > 600 || services.length < 1) return null;
    return { tagline, about, services: services.slice(0, 6) };
  } catch {
    return null;
  }
}

/* ذاكرة خادمية: كامل الدردشة الحرة يعيش في KV بمعرف الجلسة — العقل يقرأها كلها وقت البناء */
async function chatMemory(env: Env, sid: string): Promise<string[]> {
  if (!sid || !/^[0-9a-f]{8}$/.test(sid)) return [];
  const raw = await env.CACHE_KV.get("chat:" + sid);
  if (!raw) return [];
  try {
    const m = (JSON.parse(raw) as { msgs?: { role: string; content: string }[] }).msgs || [];
    return m.slice(-20).map((x) => (x.role === "assistant" ? "agent: " : "client: ") + String(x.content || "").slice(0, 240));
  } catch { return []; }
}

export async function brainSite(env: Env, answers: string[], sid = ""): Promise<{ copy: SiteCopy | null; brain: "ai" | "none" | "fail"; memory: number }> {
  const targets = parseFleet(env.AI_KEYS);
  if (!targets.length) return { copy: null, brain: "none", memory: 0 };
  const memory = await chatMemory(env, sid);
  const seen = new Set<string>();
  const transcript = [...memory, ...answers.map((a) => "client: " + a)].filter((l) => {
    const k = l.toLowerCase().trim();
    if (seen.has(k) || k.replace("client:", "").trim().length < 2) return false;
    seen.add(k); return true;
  });
  const text = await fleetChat(env, BRAIN_SYS, [{ role: "user", content: buildBrainPrompt(transcript) }]);
  if (!text) return { copy: null, brain: "fail", memory: memory.length };
  const copy = extractCopy(text);
  return { copy, brain: copy ? "ai" : "fail", memory: memory.length };
}
