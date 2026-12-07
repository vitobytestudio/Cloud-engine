/* ─── الخزينة — كل السجلات المالية تخزن نصاً مشفراً عمياء (AES-GCM من متصفح المالك) ─── */
CREATE TABLE IF NOT EXISTS kv_state (
  k   TEXT PRIMARY KEY,
  v   TEXT NOT NULL,
  exp INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_kv_state_exp ON kv_state(exp);
CREATE TABLE IF NOT EXISTS recs (
  id  TEXT PRIMARY KEY,
  ts  INTEGER NOT NULL,
  iv  TEXT NOT NULL,
  ct  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recs_ts ON recs(ts);
CREATE TABLE IF NOT EXISTS settings (
  k   TEXT PRIMARY KEY,
  v   TEXT NOT NULL
);
