/* بوابة AS2 PORTAL — اختبارات الوكيل الحي والـ API (Node مباشرة على معالج العامل)
   السياسة: الوكيل الحي حصراً بنماذجنا المجانية — لا قاعدة معرفة إطلاقاً ولا نماذج مستخدمين */
import { readFileSync } from "node:fs";
import worker, { FREE_MODELS } from "../src/worker.js";

const env = {};
const ctx = { waitUntil() {}, passThroughOnException() {} };
const call = (path, init, e = env) => worker.fetch(new Request("https://portal.test" + path, init), e, ctx);

let pass = 0;
let fail = 0;
const G = (name, cond, extra) => {
  if (cond) {
    pass++;
    console.log("  ✓ " + name);
  } else {
    fail++;
    console.log("  ✗ " + name + (extra !== undefined ? " — " + JSON.stringify(extra).slice(0, 300) : ""));
  }
};

const j = async (r) => {
  try {
    return await r.json();
  } catch {
    return {};
  }
};

console.log("— الصحة —");
{
  const r = await call("/api/health");
  const d = await j(r);
  G("health 200", r.status === 200);
  G("ok:true", d.ok === true);
  G("app=as2-portal", d.app === "as2-portal");
  G("الوكيل الحي حصراً (agent=llm)", d.agent === "llm");
  G("سياسة النماذج المجانية", d.models === "free-tier");
  G("بلا قنوات → live:false", d.live === false && d.channels.workers_ai === false && d.channels.openrouter === false);
}
{
  const d = await j(await call("/api/health", undefined, { AI_TOKEN: "cf-tok" }));
  G("Workers AI متاح → live:true", d.live === true && d.channels.workers_ai === true);
  const d2 = await j(await call("/api/health", undefined, { OPENROUTER_API_KEY: "or-tok" }));
  G("OpenRouter احتياط → live:true", d2.live === true && d2.channels.openrouter === true);
}

console.log("— سلامة المصدر: لا قاعدة معرفة إطلاقاً —");
{
  const src = readFileSync(new URL("../src/worker.js", import.meta.url), "utf-8");
  G("لا kbAnswer", !src.includes("kbAnswer"));
  G("لا matchIntent", !src.includes("matchIntent"));
  G("لا كتلة KB", !src.includes("const KB ="));
  G("لا شرائح CHIP_IDS", !src.includes("CHIP_IDS"));
  G("رسالة العجز agent_unavailable", src.includes("agent_unavailable"));
  G("قناة Workers AI موجودة", src.includes("askWorkersAI") && src.includes("ai/run"));
  G("حساب كلاودفلير مثبت", src.includes("CF_ACCOUNT_ID"));
  G("OpenRouter احتياط بعد CF", src.indexOf("askWorkersAI") < src.indexOf("async function askLLM"));
  G("برومبت النبرة البشرية", src.includes("real human consultant"));
  G("لا نماذج مدفوعة بالقائمة", src.includes("free-tier"));
}

console.log("— سياسة النماذج المجانية —");
{
  G("قائمة مجانية ≥ 3", Array.isArray(FREE_MODELS) && FREE_MODELS.length >= 3, FREE_MODELS?.length);
  G("كلها :free بلا استثناء", FREE_MODELS.every((m) => m.endsWith(":free")), FREE_MODELS);
  G("لا تكرار", new Set(FREE_MODELS).size === FREE_MODELS.length);
}

console.log("— POST /api/chat — الوكيل الحي حصراً —");
{
  const r = await call("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ q: "مرحبا", lang: "ar" }) });
  const d = await j(r);
  G("بلا سر → 503 agent_unavailable", r.status === 503 && d.ok === false && d.error === "agent_unavailable");
}
{
  const r = await call("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ q: "hi", lang: "en", key: "sk-or-user-tried-key-drill" }) });
  const d = await j(r);
  G("مفتاح المستخدم يُتجاهل تماماً → 503", r.status === 503 && d.ok === false && d.error === "agent_unavailable");
  G("لا تسرّب مفتاح المستخدم أبداً", !JSON.stringify(d).includes("sk-or-user"));
}
{
  const r = await call("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ q: "hi", lang: "en" }) }, { AI_TOKEN: "cf-bogus-drill" });
  const d = await j(r);
  G("توكن CF زائف → عجز صادق 503", r.status === 503 && d.ok === false && d.error === "agent_unavailable");
  G("رمز الفشل يذكر القناة", typeof d.detail === "string" && d.detail.startsWith("cf:"));
}
{
  const r = await call("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({}) });
  G("بلا سؤال → 400", r.status === 400);
}
{
  const r = await call("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ q: "a".repeat(2500) }) });
  G("سؤال مفرط الطول → 413", r.status === 413);
}
{
  const r = await call("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ q: "مرحبا", lang: "ar", history: [{ role: "user", content: "سابق" }, { role: "hacker", content: "bad" }] }) });
  G("تاريخ مشوّه لا يكسر المسار", r.status === 503);
}
{
  const r = await call("/api/chat", { method: "DELETE" });
  G("طريقة غير مسموحة → 405", r.status === 405);
}
{
  const r = await call("/api/chat?q=test");
  G("GET أُلغي — لا قاعدة معرفة → 405", r.status === 405);
}
{
  const r = await call("/api/unknown");
  G("مسار مجهول → 404", r.status === 404);
}

console.log("— حد المعدل —");
{
  let got429 = false;
  for (let i = 0; i < 70; i++) {
    const r = await call("/api/chat?q=t" + i);
    if (r.status === 429) {
      got429 = true;
      break;
    }
  }
  G("تجاوز الحد → 429", got429);
}

console.log("\nالبوابة: نجح " + pass + " — فشل " + fail);
process.exit(fail ? 1 : 0);
