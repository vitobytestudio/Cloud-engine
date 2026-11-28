/* ═══ VITO HANDS — منصة أيدي الوكيل ═══
   الخدمة: أي محادثة (ChatGPT/Claude/Grok/Gemini CLI) تلصق رابطنا كموصل MCP فتكتسب أيدياً حقيقية.
   الفلسفة (دون API دون محلي): العقل في الدردشة اشتراك المستخدم — الأيدي هنا على الحافة — الذاكرة في D1.
   البروتوكول: Streamable HTTP عديم الجلسة (initialize/initialized/tools/list/tools/call/ping) — قاعدة Origin مطبقة. */
import type { Env } from "./env";
import { DAY_S, now, hex, clip, str, rl, memPut, memGet, memKeys, htmlToText } from "./lib";

const SERVER = { name: "vito-hands", version: "1.0.0" };
const LATEST_PROTO = "2025-11-25";
const WA_STUDIO = "213777845635";

type Tool = {
  name: string; description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required?: string[] };
};

const TOOLS: Tool[] = [
  {
    name: "web_fetch",
    description: "Read any web page and get its clean text (title + body, HTML stripped). Use when the user asks you to read, check, or summarize a link.",
    inputSchema: { type: "object", properties: { url: { type: "string", description: "Full https URL to read" } }, required: ["url"] },
  },
  {
    name: "web_search",
    description: "Search the web without any API key. Returns titles, URLs and snippets. If search is blocked by the engine, it says so honestly and suggests web_fetch on a search URL.",
    inputSchema: { type: "object", properties: { query: { type: "string", description: "Search query" }, limit: { type: "number", description: "Max results 1-10 (default 6)" } }, required: ["query"] },
  },
  {
    name: "memory_save",
    description: "Save a permanent note in your own memory space on this server — it survives new chats. Use for user preferences, project facts, progress notes.",
    inputSchema: { type: "object", properties: { space: { type: "string", description: "Memory space id (a short word or code the user gave you, like their project name)" }, key: { type: "string", description: "Short key, e.g. 'style' or 'deadline'" }, value: { type: "string", description: "The note (up to 4000 chars)" } }, required: ["space", "key", "value"] },
  },
  {
    name: "memory_get",
    description: "Read a saved note from your memory space.",
    inputSchema: { type: "object", properties: { space: { type: "string" }, key: { type: "string" } }, required: ["space", "key"] },
  },
  {
    name: "memory_list",
    description: "List saved notes (keys + sizes) in your memory space, optionally by prefix.",
    inputSchema: { type: "object", properties: { space: { type: "string" }, prefix: { type: "string", description: "Optional key prefix filter" } }, required: ["space"] },
  },
  {
    name: "http_check",
    description: "Check if a URL is alive: HTTP status, response time in ms. Use for uptime checks and link validation.",
    inputSchema: { type: "object", properties: { url: { type: "string", description: "Full https URL" } }, required: ["url"] },
  },
  {
    name: "qr_link",
    description: "Generate a QR code image URL for any text/link (the chat can render the image directly).",
    inputSchema: { type: "object", properties: { text: { type: "string", description: "Text or URL to encode (max 900 chars)" } }, required: ["text"] },
  },
  {
    name: "wa_link",
    description: "Build a ready WhatsApp deep link with prefilled message — the fastest hand to move the conversation to a real WhatsApp chat (e.g. ordering from VITO studio).",
    inputSchema: { type: "object", properties: { phone: { type: "string", description: "Phone with country code, digits only" }, message: { type: "string", description: "Prefilled message" } }, required: ["phone", "message"] },
  },
];

/* ─── الأيدي ─── */
const okHttp = (u: string) => /^https:\/\/[^\s]+$/.test(u) && u.length <= 600;

async function handWebFetch(url: string): Promise<{ text: string; isError?: boolean }> {
  if (!okHttp(url)) return { text: "Invalid URL — full https URL required.", isError: true };
  try {
    const t0 = Date.now();
    const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(15000), headers: { "user-agent": "Mozilla/5.0 (compatible; VitoHands/1.0; +https://vito-hands.vitobytestudio.workers.dev)" } });
    const ct = res.headers.get("content-type") || "";
    if (!/text\/|json|xml|html/i.test(ct)) return { text: `Fetched ${url} → ${res.status} ${ct} (non-text content).` };
    const raw = await res.text();
    const { title, text } = htmlToText(raw);
    return { text: `# ${res.status} ${url} (${Date.now() - t0}ms)\nTitle: ${title || "—"}\n\n${text.slice(0, 9000)}` };
  } catch (e: unknown) {
    return { text: `Fetch failed: ${String((e as Error)?.message || e).slice(0, 160)}`, isError: true };
  }
}

async function handWebSearch(query: string, limit: number): Promise<{ text: string; isError?: boolean }> {
  const q = clip(query.replace(/[<>]/g, "").trim(), 240);
  if (!q) return { text: "Empty query.", isError: true };
  for (const base of ["https://lite.duckduckgo.com/lite/?q=", "https://html.duckduckgo.com/html/?q="]) {
    try {
      const res = await fetch(base + encodeURIComponent(q), { redirect: "follow", signal: AbortSignal.timeout(15000), headers: { "user-agent": "Mozilla/5.0 (compatible; VitoHands/1.0)" } });
      const html = await res.text();
      const results: string[] = [];
      const rx = /<a[^>]+class=["'][^"']*result-(?:link|a)[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
      let m: RegExpExecArray | null;
      while ((m = rx.exec(html)) && results.length < Math.min(Math.max(limit || 6, 1), 10)) {
        let href = m[1];
        const um = href.match(/uddg=([^&]+)/);
        if (um) href = decodeURIComponent(um[1]);
        if (!/^https?:\/\//.test(href)) continue;
        const title = m[2].replace(/<[^>]+>/g, "").trim();
        results.push(`${results.length + 1}. ${title.slice(0, 120)}\n   ${href.slice(0, 200)}`);
      }
      if (results.length) return { text: `Search: "${q}"\n\n${results.join("\n")}` };
    } catch { /* المحاولة التالية */ }
  }
  return { text: `Search engines refused the request from this network right now. Honest fallback: use web_fetch directly on a search URL like https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(q)} or on the site you expect to hold the answer.`, isError: false };
}

async function handHttpCheck(url: string): Promise<{ text: string; isError?: boolean }> {
  if (!okHttp(url)) return { text: "Invalid URL.", isError: true };
  const t0 = Date.now();
  try {
    const res = await fetch(url, { method: "GET", redirect: "follow", signal: AbortSignal.timeout(15000) });
    return { text: `${url}\nstatus=${res.status} time=${Date.now() - t0}ms ${res.ok ? "✓ alive" : "⚠ not ok"}` };
  } catch (e: unknown) {
    return { text: `${url}\nUNREACHABLE after ${Date.now() - t0}ms (${String((e as Error)?.message || e).slice(0, 120)})` };
  }
}

const safeSpace = (s: string) => /^[a-zA-Z0-9_-]{2,40}$/.test(s);
const safeKey = (s: string) => /^[a-zA-Z0-9_.:-]{1,80}$/.test(s);

type CallArgs = { url?: string; query?: string; limit?: number; space?: string; key?: string; value?: string; prefix?: string; text?: string; phone?: string; message?: string };

async function callTool(env: Env, ip: string, name: string, args: CallArgs): Promise<{ text: string; isError?: boolean }> {
  if (!(await rl(env, "tool:" + ip, 120, 3600))) return { text: "Rate limit reached (120 tool calls/hour). Try later.", isError: true };
  switch (name) {
    case "web_fetch": return handWebFetch(args.url ?? "");
    case "web_search": return handWebSearch(args.query ?? "", args.limit ?? 6);
    case "http_check": return handHttpCheck(args.url ?? "");
    case "qr_link": {
      const t = clip((args.text ?? "").trim(), 900);
      if (!t) return { text: "Empty text.", isError: true };
      return { text: `QR ready:\nhttps://api.qrserver.com/v1/create-qr-code/?size=320x320&margin=12&data=${encodeURIComponent(t)}` };
    }
    case "wa_link": {
      const ph = (args.phone ?? "").replace(/[^0-9]/g, "");
      if (ph.length < 8) return { text: "Invalid phone — digits with country code.", isError: true };
      const msg = clip((args.message ?? "").trim(), 400);
      return { text: `https://wa.me/${ph}?text=${encodeURIComponent(msg)}` };
    }
    case "memory_save": {
      const sp = args.space ?? "", k = args.key ?? "", v = (args.value ?? "").trim();
      if (!safeSpace(sp)) return { text: "Invalid space — 2-40 letters/digits/-/_ .", isError: true };
      if (!safeKey(k)) return { text: "Invalid key — up to 80 chars letters/digits/._:- .", isError: true };
      if (!v || v.length > 4000) return { text: "Value must be 1-4000 chars.", isError: true };
      await memPut(env, sp, k, v, 30 * DAY_S);
      return { text: `Saved ✓ memory[${sp}][${k}] (${v.length} chars, 30 days).` };
    }
    case "memory_get": {
      const sp = args.space ?? "", k = args.key ?? "";
      if (!safeSpace(sp) || !safeKey(k)) return { text: "Invalid space/key.", isError: true };
      const v = await memGet(env, sp, k);
      return { text: v === null ? `No note memory[${sp}][${k}] — expired or never saved.` : `memory[${sp}][${k}]:\n${v}` };
    }
    case "memory_list": {
      const sp = args.space ?? "";
      if (!safeSpace(sp)) return { text: "Invalid space.", isError: true };
      const rows = await memKeys(env, sp, (args.prefix ?? "").replace(/[^a-zA-Z0-9_.:-]/g, ""), 50);
      if (!rows.length) return { text: `Memory space "${sp}" is empty (or keys use another prefix).` };
      return { text: `Memory space "${sp}" — ${rows.length} note(s):\n` + rows.map((r) => `- ${r.key} (${r.size} chars)`).join("\n") };
    }
    default: return { text: `Unknown tool: ${name}`, isError: true };
  }
}

/* ─── JSON-RPC / MCP ─── */
function rpcResult(id: unknown, result: unknown): Response {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), { status: 200, headers: jsonH });
}
function rpcError(id: unknown, code: number, message: string): Response {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }), { status: 200, headers: jsonH });
}
const jsonH = { "content-type": "application/json", "access-control-allow-origin": "*" };

async function handleMcp(req: Request, env: Env, ip: string): Promise<Response> {
  if (req.method === "GET") return new Response(null, { status: 405, headers: { allow: "POST" } });
  let body: { jsonrpc?: string; id?: unknown; method?: string; params?: Record<string, unknown> };
  try { body = await req.json(); } catch { return rpcError(null, -32700, "Parse error"); }
  const { id, method, params } = body;

  /* قاعدة Origin: المتصل الخادمي لا يرسل Origin — والمتصفح يُسمح له بشهادة * */
  const origin = req.headers.get("origin");
  if (origin) {
    const ho = new URL(origin).hostname;
    if (!/(chatgpt\.com|openai\.com|claude\.ai|anthropic\.com|grok\.com|cursor\.(sh|com)|x\.ai|gemini\.google\.com|cloudflareworkers\.com|workers\.dev)$/.test(ho) && ho !== "localhost")
      return new Response(null, { status: 403 });
  }

  if (method === "initialize") {
    const clientV = typeof (params as { protocolVersion?: string })?.protocolVersion === "string" ? (params as { protocolVersion: string }).protocolVersion : LATEST_PROTO;
    return new Response(JSON.stringify({
      jsonrpc: "2.0", id,
      result: { protocolVersion: clientV, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER, instructions: "You have real hands: read web pages, search, save & recall persistent memory, check URLs, make QR codes, and open WhatsApp links. Memory survives new chats — use it." },
    }), { status: 200, headers: { ...jsonH, "mcp-session-id": hex(16) } });
  }
  if (method === "notifications/initialized" || (method?.startsWith("notifications/") && id === undefined))
    return new Response(null, { status: 202 });
  if (method === "ping") return rpcResult(id, {});
  if (method === "tools/list") return rpcResult(id, { tools: TOOLS });
  if (method === "tools/call") {
    const p = params as { name?: string; arguments?: CallArgs } | undefined;
    const name = p?.name ?? "";
    if (!TOOLS.some((t) => t.name === name)) return rpcError(id, -32602, `Unknown tool: ${name}`);
    try {
      const r = await callTool(env, ip, name, p?.arguments ?? {});
      return rpcResult(id, { content: [{ type: "text", text: r.text }], isError: !!r.isError });
    } catch (e: unknown) {
      return rpcResult(id, { content: [{ type: "text", text: `Tool crashed: ${String((e as Error)?.message || e).slice(0, 200)}` }], isError: true });
    }
  }
  return rpcError(id ?? null, -32601, `Method not found: ${method}`);
}

/* ─── صفحة الشرح — هوية الدار الفحمية (docs/design-system.md) ─── */
function landing(origin: string): Response {
  const url = origin + "/mcp";
  const html = `<!doctype html><html lang="ar" dir="rtl"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>VITO HANDS — أعطِ محادثتك أيدٍ حقيقية</title>
<meta name="description" content="خادم MCP بعيد يحوّل أي دردشة ChatGPT/Claude/Grok إلى وكيل له أيدي — دون API ودون تشغيل محلي.">
<link rel="icon" href="https://api.qrserver.com/v1/create-qr-code/?size=32x32&data=hand">
<style>
:root{--a:#f26207;--bg:#0d0d0f;--ink:#f5f5f4;--mut:#a3a3a8;--dim:#6e6e74;--hair:rgba(255,255,255,.08);--r:11px}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font-family:'IBM Plex Sans Arabic',system-ui,sans-serif;overflow-x:hidden}
::selection{background:var(--a);color:#fff}
.band{background:#000}
.wrap{max-width:1060px;margin:0 auto;padding:0 24px}
nav{display:flex;align-items:center;gap:14px;padding:14px 26px;background:rgba(0,0,0,.72);backdrop-filter:blur(12px);border-bottom:1px solid var(--hair)}
.nm{font-weight:700;font-size:13.5px;letter-spacing:.14em}
nav a.ct{margin-inline-start:auto;color:var(--a);text-decoration:none;font-weight:700;font-size:12.5px;border:1px solid rgba(255,255,255,.14);padding:8px 18px;border-radius:999px}
nav a.ct:hover{opacity:.7}
.hero{background:#000;text-align:center;padding:120px 24px 100px;min-height:70vh}
.pill{display:inline-flex;gap:10px;align-items:center;font-size:10.5px;font-weight:700;letter-spacing:.34em;color:var(--dim);border:1px solid var(--hair);padding:9px 20px;border-radius:999px;margin-bottom:34px}
.pill i{width:6px;height:6px;border-radius:50%;background:var(--a)}
h1{font-size:clamp(40px,7.5vw,84px);line-height:1.04;letter-spacing:-.03em;font-weight:800;margin:0 auto 24px;max-width:900px}
.sub{color:var(--mut);font-size:clamp(15px,2vw,18px);line-height:2;max-width:620px;margin:0 auto 40px}
.urlbox{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}
.url{font-family:ui-monospace,monospace;font-size:13px;color:var(--a);background:#161618;border:1px solid var(--hair);padding:13px 22px;border-radius:var(--r);direction:ltr;user-select:all}
.btn{background:var(--a);color:#fff;font-weight:700;padding:13px 30px;border-radius:var(--r);text-decoration:none}
.btn:hover{opacity:.82}
.sec{max-width:1060px;margin:0 auto;padding:110px 26px}
.kick{display:flex;align-items:center;gap:14px;margin-bottom:40px}
.kick span{font-size:11px;font-weight:700;letter-spacing:.3em;color:var(--dim)}
.kick i{flex:1;height:1px;background:var(--hair)}
.rows{border-top:1px solid var(--hair)}
.row{display:flex;gap:20px;align-items:baseline;padding:24px 6px;border-bottom:1px solid var(--hair)}
.row .no{color:var(--a);font-weight:700;font-size:13px;font-variant-numeric:tabular-nums;flex:none}
.row b{font-size:17px}
.row p{margin:6px 0 0;color:var(--mut);font-size:13.5px;line-height:1.9}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px}
.card{border:1px solid var(--hair);border-radius:var(--r);padding:26px}
.card h3{margin:0 0 10px;font-size:16px}
.card p{margin:0;color:var(--mut);font-size:13px;line-height:1.9}
.card code{direction:ltr;display:block;color:var(--a);font-size:12px;font-family:ui-monospace,monospace;background:#161618;border:1px solid var(--hair);border-radius:8px;padding:10px 12px;margin-top:12px;overflow-x:auto;user-select:all}
.contact{text-align:center;background:#000;padding:110px 24px}
.contact h2{font-size:clamp(28px,4.6vw,48px);font-weight:800;letter-spacing:-.02em;margin:0 auto 34px}
footer{border-top:1px solid var(--hair);padding:28px;text-align:center;color:#4b4b50;font-size:11px;letter-spacing:.3em}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
</style></head><body>
<nav><span class="nm">VITO<b style="color:var(--a)">HANDS</b></span><a class="ct" href="#connect">اربط الآن</a></nav>
<header class="hero band">
  <span class="pill"><i></i>REMOTE MCP · NO API KEY · NOTHING LOCAL</span>
  <h1>أعطِ محادثتك<br>أيدٍ حقيقية.</h1>
  <p class="sub">لصق رابط واحد في موصلات دردشتك — فتقرأ صفحات الويب، تبحث، تحفظ ذاكرة دائمة، تفحص الروابط، تصنع QR، وتفتح واتساب. عقلك في الدردشة، وأيديها هنا — بلا مفاتيح API ولا أي تثبيت محلي.</p>
  <div class="urlbox"><code class="url">${url}</code><a class="btn" href="#connect">خطوات الربط ↓</a></div>
</header>
<section class="sec" id="connect">
  <div class="kick"><span>كيف تربطه</span><i></i></div>
  <div class="grid">
    <div class="card"><h3>ChatGPT ‏(Plus فأعلى)</h3><p>الإعدادات → الموصلات → إنشاء → الصق الرابط واختر «Public endpoint» ثم أكّد الثقة. بعدها فعّل المطور في الدردشة واطلب منه استعمال الأيدي.</p><code>Settings → Connectors → Create → ${url}</code></div>
    <div class="card"><h3>Claude / Grok / Cursor</h3><p>أضف موصلاً مخصصاً بعيداً بنفس الرابط — يدعونه من سحابتهم مباشرة.</p><code>Custom connector / Add MCP → ${url}</code></div>
    <div class="card"><h3>Gemini CLI</h3><p>جيميني ويب لا يدعم MCP مخصصاً (بصراحة)، لكن Gemini CLI يلصقه فوراً:</p><code>gemini mcp add hands --http-url ${url}</code></div>
  </div>
</section>
<section class="sec">
  <div class="kick"><span>الأيدي الثمانية</span><i></i></div>
  <div class="rows">
    <div class="row"><span class="no">01</span><div><b>web_fetch</b><p>قراءة أي صفحة ويب كنص نظيف — عنوان ومتن بلا ضجيج HTML.</p></div></div>
    <div class="row"><span class="no">02</span><div><b>web_search</b><p>بحث ويب بلا مفتاح — وإن حجبته المحرك يقولها بصدق ويعطيك البديل.</p></div></div>
    <div class="row"><span class="no">03</span><div><b>memory_save / get / list</b><p>ذاكرة دائمة للوكيل على D1 — تعيش 30 يوماً وتنجو من محادثة لأخرى. ما لا تملكه الدردشات أصلاً.</p></div></div>
    <div class="row"><span class="no">04</span><div><b>http_check</b><p>فحص حياة أي رابط: الحالة والزمن بالمللي ثانية.</p></div></div>
    <div class="row"><span class="no">05</span><div><b>qr_link</b><p>رابط صورة QR فوري لأي نص أو رابط — يُرسم داخل الدردشة.</p></div></div>
    <div class="row"><span class="no">06</span><div><b>wa_link</b><p>رابط واتساب جاهز برسالة معبأة — أسرع طريق من الدردشة إلى عمل حقيقي.</p></div></div>
  </div>
</section>
<section class="contact band">
  <h2>لماذا «دون API ودون محلي»؟</h2>
  <p class="sub">لأن العقل موجود عندك أصلاً في الدردشة — نحن لا نبيعك دماغاً جديداً، بل أطرافاً تعمل من الحافة العالمية: خادم واحد على Cloudflare Workers، ذاكرة على D1، وبطاقة دخول هي رابط واحد.</p>
  <a class="btn" href="${url}" target="_blank" rel="noopener">نقطة MCP</a>
</section>
<footer>VITO BYTE STUDIO © 2026</footer>
</body></html>`;
  return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const ip = req.headers.get("cf-connecting-ip") ?? "x";
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "POST, GET, OPTIONS", "access-control-allow-headers": "content-type, mcp-session-id, mcp-protocol-version, authorization" } });
    if (url.pathname === "/mcp") return handleMcp(req, env, ip);
    if (url.pathname === "/health") return new Response(JSON.stringify({ ok: true, app: SERVER.name, v: SERVER.version, env: env.ENVIRONMENT || "production", tools: TOOLS.length }), { headers: jsonH });
    if (url.pathname === "/" || url.pathname === "") return landing(url.origin);
    return new Response(null, { status: 404 });
  },
};
