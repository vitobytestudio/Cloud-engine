# VITO HANDS — أعطِ محادثتك أيدٍ حقيقية

منصة MCP بعيدة: أي محادثة عادية (ChatGPT / Claude / Grok / Gemini CLI) تُلصق رابطنا كـ«موصل» فتكتسب أيدياً حقيقية — **دون API ودون تشغيل محلي** (أمر المالك). العقل عند المستخدم في دردشته — الأيدي هنا على حافة Cloudflare — الذاكرة في D1.

## الرابط بعد النشر
- المنصة: `https://vito-hands.vitobytestudio.workers.dev`
- نقطة MCP: `https://vito-hands.vitobytestudio.workers.dev/mcp`
- الصحة: `/health`

## الأيدي الثمانية
`web_fetch` قراءة صفحات نظيفة · `web_search` بحث بلا مفتاح بصدق · `memory_save/get/list` ذاكرة دائمة 30 يوماً على D1 · `http_check` فحص حياة · `qr_link` QR فوري · `wa_link` رابط واتساب معبأ.

## الربط لكل عميل
- **ChatGPT** ‏(Plus فأعلى): ‏Settings → ‏Connectors → ‏Create → الرابط + «Public endpoint» + الثقة.
- **Claude/Grok/Cursor**: موصل مخصص بعيد بنفس الرابط.
- **Gemini web لا يدعم MCP مخصصاً** (مؤكد) — البديل: `gemini mcp add hands --http-url <url>`.

## القوانين المطبقة (بحث docs/agent-hands-skills.md)
Streamable HTTP عديم الجلسة · قاعدة ‏Origin (متصل خادمي يُقبل، ‏Origin غريب ‏403) · المصافحة بإصدار العميل · ‏D1 حصراً (ذاكرة + حد معدل ‏UPSERT ذري — بلا ‏KV بلا ‏API) · الرد دائماً آمن حتى عند الفشل.

## الاختبار
- محلياً: `npm install && npx tsc --noEmit` + `npx wrangler d1 execute vito-hands-db --local -y --file schema.sql` + `npx wrangler dev` ثم ‏curl للمصافحة/القائمة/الذاكرة/‏Origin.
- ‏CI: بوابة بروتوكول كاملة قبل النشر + إنشاء القاعدة برمجياً + سكيما idempotent + نشر + **فحص ما بعد النشر** (صحة + مصافحة + قائمة أيدٍ من الحافة).
