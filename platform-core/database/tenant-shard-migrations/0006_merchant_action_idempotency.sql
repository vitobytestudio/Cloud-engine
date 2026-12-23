-- Idempotent receipts for merchant actions queued while offline.
-- Receipts are committed in the same D1 batch as each action's business writes.
CREATE TABLE IF NOT EXISTS merchant_action_receipts (
  tenant_id TEXT NOT NULL REFERENCES tenant_state(tenant_id) ON DELETE RESTRICT,
  action_id TEXT NOT NULL CHECK (length(action_id) BETWEEN 16 AND 128),
  payload_hash TEXT NOT NULL CHECK (length(payload_hash) = 64),
  response_json TEXT NOT NULL CHECK (json_valid(response_json)),
  applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (tenant_id, action_id)
);
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('tenant-shard-0006');
