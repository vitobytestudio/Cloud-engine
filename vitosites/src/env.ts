export type Env = {
  DB: D1Database;
  /* KV تراثي — قراءة الصور القديمة فقط؛ كل الحالة والوسائط الجديدة في D1 (سكيل تخفيض الاستهلاك) */
  CACHE_KV?: KVNamespace;
  ASSETS: Fetcher;
  ENVIRONMENT?: string;
  /* مدة التجربة الحية بالدقائق — قرار المالك 10 */
  TRIAL_MINUTES?: string;
  /* واتساب الاستوديو لشاشة الدفع */
  VITO_WA?: string;
  /* إعداد اللوحة السرية — توكن المالك ونافذة فتحه */
  ADMIN_SETUP_TOKEN?: string;
  ADMIN_SETUP_WINDOW_END?: string;
  /* حزمة مفاهيم المزودين (المرحلة 3 — عقل الوكيل الحقيقي) */
  AI_KEYS?: string;
};
