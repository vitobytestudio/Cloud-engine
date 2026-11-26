-- ═══ VITOSITES — مخطط قاعدة فيتو سايت ═══
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  k0 TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sites (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,           -- الرابط العلني /s/{code} — يُشارك أثناء التجربة
  title TEXT NOT NULL DEFAULT '',
  template TEXT NOT NULL DEFAULT 'essential',
  data TEXT NOT NULL DEFAULT '{}',     -- JSON: tagline/about/services/contact/instagram/gallery/reels
  owner_user_id TEXT,                  -- NULL = زائر تجربة (عميل محتمل) — بعد الادّعاء يُربط بحسابه
  plan_id TEXT,                        -- NULL = بلا باقة | essential | pro | super
  plan_expires_at INTEGER,             -- انتهاء الاشتراك بالملّي — القفل الخادمي يحسم بهذا
  trial_started_at INTEGER,            -- لحظة بناء الموقع = بدء عدّاد التجربة (مرة واحدة حصراً)
  published INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_meta (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sites_owner ON sites(owner_user_id);

/* ─── مخزن الحالة على D1 — بديل KV (100 ألف كتابة يومياً بدل ألف، وحذف فوري متسق) ─── */
CREATE TABLE IF NOT EXISTS kv_state (
  k   TEXT PRIMARY KEY,
  v   TEXT NOT NULL,
  exp INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_kv_state_exp ON kv_state(exp);
/* ─── وسائط المواقع (بديل img: في KV) ─── */
CREATE TABLE IF NOT EXISTS kv_blob (
  k   TEXT PRIMARY KEY,
  b   BLOB NOT NULL,
  exp INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_kv_blob_exp ON kv_blob(exp);
