# سكيل «أيدي الوكيل» — بحث GitHub (2026-11)

المهمة: تحويل **محادثة عادية** في ChatGPT/Gemini إلى **وكيل له أيدي** — **دون API مدفوع ودون تشغيل محلي**.

## الخلاصة: النمط العالمي هو «خادم MCP بعيد على Edge»
المخ (النموذج) يعيش في تطبيق الدردشة اشتراك المستخدم — والأيدي تعيش في خادم MCP عام يعمل على Cloudflare Workers. لصق رابط واحد في إعدادات الموصلات = الوكيل يكتسب يديه. **صفر مفاتيح، صفر تثبيت محلي.**

## كيف يتصل كل عميل (من البحث الفعلي)
| العميل | الاتصال | ملاحظة |
|---|---|---|
| ChatGPT ‏(Plus/Pro/Team/Ent) | Settings → Connectors → Create → رابط عام Streamable HTTP | يعيّن «I trust this provider» |
| Claude / Grok / Cursor | موصل MCP بعيد مباشر | يدعمون Streamable HTTP وMCP Apps |
| Gemini ‏web | **لا يدعم MCP مخصصاً** (مؤكد من عدة مشاريع) | البديل: Gemini CLI أو عملاء يدعمونه |
| Gemini CLI / Enterprise | httpUrl أو OAuth custom connector | headers آمنة |

## قوانين البروتوكول المستخلصة (من المشاريع الأعلى جودة)
1. **Streamable HTTP عديم الجلسة** يكفي — POST ‏JSON-RPC يرد JSON واحد بلا Durable Objects ولا sessions؛ يعمل على خطة ‏Workers المجانية (‏~240KB bundle، بداية ‏~60ms).
2. **قاعدة Origin**: طلب بلا ‏Origin = متصل خادمي (‏Claude/ChatGPT يدعون من سحابتهم) → يُقبل؛ ‏Origin غريب → ‏403.
3. الإصداران الحيان: ‏2025-11-25 (initialize من الأغلب) و‏2026-07-28 (‏server/discover) — أجب بإصدار العميل.
4. ‏initialize ‏+ ‏notifications/initialized ‏+ ‏tools/list ‏+ ‏tools/call ‏+ ‏ping هي الحد الأدنى الكامل للوكيل العملي.
5. ‏MCP Apps (نتائج مرسومة داخل الدردشة) لدى Claude/ChatGPT — وبديل نصي للبقية.
6. **النجاح بلا مفاتيح**: أدوات قراءة نظيفة — جلب صفحات وتنظيفها، بحث، فحص روابط، QR، ذاكرة، روابط واتساب — كلها بدون API keys (عشرات الأمثلة في القوائم).

## المشاريع المرجعية
- cloudflare/ai (قوالب remote-mcp authless) — النمط الرسمي
- johnplev2-ctrl/giannis-builds-mcp — عديم الجلسة + Origin rule + QA حي بالـcurl
- dannwaneri/mcp-server-worker — HTTP adapter بلا SDK ثقيلة
- Tuanphong3108/github — OAuth لأنماط Gemini المتقدمة
- القوائم: jacobpmiller/awesome-mcp-servers، suicuLsi/awesome-remote-mcp-servers، elfbrg/awesome-mcp-servers-1

## تصميم منصتنا — VITO HANDS
- عقل المستخدم في الدردشة؛ **أيدينا**: `web_fetch` (قراءة صفحات نظيفة) + `web_search` (بدون مفاتيح، برسائل صادقة عند الحجب) + `memory_save/get/list` (**ذاكرة دائمة في D1 — ما لا تملكه الدردشات!**) + `http_check` + `qr_link` + `wa_link` (جسر الطلب لاستوديو VITO).
- هوية فحمية/برتقالية بنظام docs/design-system.md — صفحة شرح بالعربية والإنجليزية بخطوات الاتصال لكل عميل.
- ‏D1 حصراً (‏kv_state للذاكرة وحد المعدل — سكيل فيتوسايتس) — **بلا KV ولا API ولا محلي**.
- ‏CI: نشر + فحص صحة + **دخان بروتوكول MCP فعلي بالـcurl** (initialize → tools/list → tools/call).
