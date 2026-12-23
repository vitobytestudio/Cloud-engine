-- Additive compact storage for immutable offline invoice sync batches.
-- Legacy sales, purchases, item rows, and stock balances are preserved; new
-- batches use this table as the invoice source while retaining stock ledgers.
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('tenant-shard-0002');

CREATE TABLE IF NOT EXISTS tenant_invoice_batches (
  tenant_id TEXT NOT NULL REFERENCES tenant_state(tenant_id) ON DELETE RESTRICT,
  batch_id TEXT NOT NULL CHECK (length(batch_id) BETWEEN 8 AND 128),
  request_id TEXT NOT NULL CHECK (length(request_id) BETWEEN 16 AND 128),
  request_hash TEXT NOT NULL CHECK (length(request_hash) = 64),
  base_revision INTEGER NOT NULL CHECK (base_revision >= 0),
  invoice_count INTEGER NOT NULL CHECK (invoice_count BETWEEN 1 AND 400),
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  payload_bytes INTEGER NOT NULL CHECK (payload_bytes = length(CAST(payload_json AS BLOB)) AND payload_bytes <= 1000000),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (tenant_id, batch_id),
  UNIQUE (tenant_id, request_id)
);
CREATE INDEX IF NOT EXISTS tenant_invoice_batches_time_idx
  ON tenant_invoice_batches (tenant_id, created_at DESC, batch_id);
