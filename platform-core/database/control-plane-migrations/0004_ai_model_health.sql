-- Model health is metadata only; credential material is never stored in this table.
CREATE TABLE IF NOT EXISTS ai_model_health (
  target_fingerprint TEXT PRIMARY KEY CHECK (length(target_fingerprint) = 43),
  provider TEXT NOT NULL CHECK (provider IN ('gemini', 'groq', 'openrouter', 'huggingface', 'workers_ai')),
  model TEXT NOT NULL CHECK (length(model) BETWEEN 1 AND 160),
  cooldown_until INTEGER NOT NULL,
  failure_class TEXT NOT NULL CHECK (failure_class IN ('credential', 'quota', 'temporary')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS ai_model_health_cooldown_idx ON ai_model_health (cooldown_until);
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('control-plane-0004');
