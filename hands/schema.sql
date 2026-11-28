/* ─── مخزن الحالة — ذاكرة الوكلاء وحد المعدل (نمط D1 المجرب، بلا KV) ─── */
CREATE TABLE IF NOT EXISTS kv_state (
  k   TEXT PRIMARY KEY,
  v   TEXT NOT NULL,
  exp INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_kv_state_exp ON kv_state(exp);
