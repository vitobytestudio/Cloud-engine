-- One UTC-day counter per merchant store; do not retain prompt or completion content here.
CREATE TABLE IF NOT EXISTS merchant_ai_daily_usage (
  store_id TEXT NOT NULL REFERENCES stores(store_id) ON DELETE RESTRICT,
  usage_date TEXT NOT NULL CHECK (usage_date = date(usage_date) AND usage_date GLOB '????-??-??'),
  messages_used INTEGER NOT NULL DEFAULT 0 CHECK (typeof(messages_used) = 'integer' AND messages_used BETWEEN 0 AND 250),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (store_id, usage_date)
);
CREATE INDEX IF NOT EXISTS merchant_ai_daily_usage_retention_idx
  ON merchant_ai_daily_usage (usage_date);
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('control-plane-0005');
