-- Add metadata-only audit records. Safe on initialized shards; no store data is rewritten.
CREATE TABLE IF NOT EXISTS audit_events (
  shop_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('state.patch', 'auth.pin_change')),
  request_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (shop_id, event_id)
);
CREATE INDEX IF NOT EXISTS audit_events_retention_idx
  ON audit_events (shop_id, created_at);
