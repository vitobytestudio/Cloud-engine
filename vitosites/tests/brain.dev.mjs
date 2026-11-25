/* ═══ بوابة عقل الوكيل — أسطول AI_KEYS بالتناوب ودفتر الصحة (محاكاة كاملة بلا شبكة) ═══ */
"use strict";
import assert from "node:assert";

let passed = 0, total = 0;
const OK = (name, fn) => {
  total++;
  try { fn(); passed++; console.log("✓ " + name); }
  catch (e) { console.log("✗ " + name + " — " + String(e).slice(0, 140)); process.exitCode = 1; }
};

import { parseFleet, buildBrainPrompt, extractCopy, brainSite } from "./_brain.mjs";

/* ── KV مزيفة بحقول exp — تبريد وموت كالحي ── */
function fakeKV() {
  const m = new Map();
  return {
    async get(k) { const v = m.get(k); return v && v.exp > Date.now() ? v.v : null; },
    async put(k, v) { m.set(k, { v, exp: Date.now() + 86400_000 }); },
    size: () => m.size,
  };
}
const env = { AI_KEYS: "", CACHE_KV: fakeKV() };

OK("parseFleet — ماسح خام يلتقط gemini وgroq من نص عاري", () => {
  const t = parseFleet("مفاتيحي: AIzaSyABCDEF1234567890abcdefghij123 + gsk_abcdefghijklmnopqrstuvwx");
  assert.ok(t.some((x) => x.p === "gemini"));
  assert.ok(t.some((x) => x.p === "groq"));
  assert.ok(t[0].p === "gemini", "الترتيب: gemini أولاً");
});
OK("parseFleet — JSON بالتسميات: المفتاح الواحد لا يتكرر بأي اسم (الميت لا يكرر أخوته)", () => {
  const t = parseFleet(JSON.stringify({ GEMINI: "AIzaSyABCDEF1234567890abcdefghij123", groq: { name: "حساب1", key: "gsk_abcdefghijklmnopqrstuvwx" } }));
  const ids = t.map((x) => x.p + ":" + x.key + ":" + x.model);
  assert.strictEqual(new Set(ids).size, ids.length, "صفر تكرار بالمزود+المفتاح+النموذج");
  assert.ok(t.filter((x) => x.p === "gemini").length >= 8, "حساب × كل النماذج");
  assert.ok(t.some((x) => x.p === "groq"));
});
OK("parseFleet — فارغ أو قمامة → أسطول فارغ بلا انفجار", () => {
  assert.deepStrictEqual(parseFleet(undefined), []);
  assert.deepStrictEqual(parseFleet("not json {{{"), []);
});
OK("extractCopy — JSON بسور محاط بالحدود والثرثرة", () => {
  const c = extractCopy('تمام! إليك النصوص:\n```json\n{"tagline":"نصنع فيديو يبيع منتجك","about":"استوديو تصوير متخصص يصنع إعلانات تحوّل المشاهد إلى زبون، بخبرة عشر سنوات في السوق الجزائرية.","services":["تصوير إعلاني","بورتريه احترافي","مونتاج سينمائي"]}\n```');
  assert.strictEqual(c.tagline, "نصنع فيديو يبيع منتجك");
  assert.strictEqual(c.services.length, 3);
});
OK("extractCopy — حدوق أو نصوص مفقودة → null (يركب المبسط)", () => {
  assert.strictEqual(extractCopy("أهلاً وسهلاً بكم"), null);
  assert.strictEqual(extractCopy('{"tagline":"قصير","about":"ناقصة"}'), null);
  assert.strictEqual(extractCopy('{"tagline":"س","about":"نص قصير جداً","services":[]}'), null);
});
OK("buildBrainPrompt — قصير جوهري من كامل محادثة العميل بلغته", () => {
  const p = buildBrainPrompt(["user: I run Nabd Studio — product photography", "A: منتجات، بورتريه", "assistant: Love it! Why should clients choose you?"]);
  assert.ok(p.includes("Nabd") && p.includes("JSON") && p.includes("services"));
});
OK("buildBrainPrompt — سطر الأجوبة يُقص ويُقتصد (14 سطراً أخيراً)", () => {
  const lines = Array.from({ length: 30 }, (_, i) => "line-" + i);
  const p = buildBrainPrompt(lines);
  assert.ok(p.includes("line-29") && !p.includes("line-0"));
});

/* ── محاكاة الأسطول الحي ── */
const run = async () => {
  /* استدعاء غيميني ناجح */
  let calls = 0;
  globalThis.fetch = async (url, init) => {
    calls++;
    if (String(url).includes("generativelanguage")) {
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"tagline":"قهوة الحي بأجمل جلسة","about":"مقهى عائلي يقدم أجمل القهوة والحلويات بجلسات هادئة وخدمة سريعة تجعلك تعود كل يوم.","services":["قهوة مختصة","حلويات شرقية","إفطار يومي"]}' }] } }] }) };
    }
    throw new Error("net");
  };
  const e1 = { AI_KEYS: "AIzaSyABCDEF1234567890abcdefghij123", CACHE_KV: fakeKV() };
  const r1 = await brainSite(e1, ["مقهى", "قهوة الحي", "قهوة، حلويات", "جلسات أجمل"]);
  OK("الأسطول يكتب نصوص الموقع فعلاً (gemini)", () => {
    assert.strictEqual(r1.brain, "ai");
    assert.strictEqual(r1.copy.tagline, "قهوة الحي بأجمل جلسة");
    assert.ok(calls === 1);
  });

  /* 401 يقتل الحساب كله — لا حرق باقي نماذجه */
  const kv2 = fakeKV();
  let calls2 = 0;
  globalThis.fetch = async () => { calls2++; return { ok: false, status: 401, json: async () => ({}) }; };
  const e2 = { AI_KEYS: "AIzaSyABCDEF1234567890abcdefghij123", CACHE_KV: kv2 };
  const r2 = await brainSite(e2, ["مقهى", "قهوة الحي", "قهوة", "جلسات"]);
  OK("مفتاح مرفوض 401 → الحساب كله يموت من أول نداء (8 نماذج لا تُحرق)", () => {
    assert.strictEqual(r2.brain, "fail");
    assert.strictEqual(calls2, 1, "نداء واحد فقط");
    assert.ok(kv2.size() >= 1, "دفتر الموت سُجّل");
  });

  /* مزود تالٍ يبرّد هدفاً هدفاً ثم يركب المبسط */
  let calls3 = 0;
  globalThis.fetch = async () => { calls3++; return { ok: false, status: 429, json: async () => ({}) }; };
  const e3 = { AI_KEYS: "AIzaSyABCDEF1234567890abcdefghij123 gsk_abcdefghijklmnopqrstuvwx", CACHE_KV: fakeKV() };
  const r3 = await brainSite(e3, ["مقهى", "قهوة الحي", "قهوة", "جلسات"]);
  OK("ضغط 429 → كل الأهداف تبرد → fail بلا انهيار (بناء لا يتعطل)", () => {
    assert.strictEqual(r3.brain, "fail");
    assert.strictEqual(r3.copy, null);
    assert.ok(calls3 >= 2, "جرب أكثر من هدف قبل الاستسلام: " + calls3);
  });

  /* بلا مفاتيح → تركيب مبسط فوراً */
  const r4 = await brainSite({ AI_KEYS: undefined, CACHE_KV: fakeKV() }, ["مقهى", "قهوة الحي", "قهوة", "جلسات"]);
  OK("بلا AI_KEYS → none فوراً (التركيب المبسط يشتغل)", () => {
    assert.strictEqual(r4.brain, "none");
    assert.strictEqual(r4.copy, null);
  });

  /* JSON مشوه من النموذج → fail وليس نصوصاً مشوهة */
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: "سأكتب لك النصوص فيما يلي بصيغة جميلة جداً" }] } }] }) });
  const r5 = await brainSite(e1, ["مقهى", "قهوة الحي", "قهوة", "جلسات"]);
  OK("رد بلا JSON → fail (لا نصوص مشوهة تُنشر)", () => {
    assert.strictEqual(r5.brain, "fail");
  });

  console.log(`\n═══ بوابة العقل: ${passed}/${total} ═══`);
  if (passed !== total) process.exit(1);
};
run().catch((e) => { console.log("✗ العقل انهار — " + String(e).slice(0, 200)); process.exit(1); });
