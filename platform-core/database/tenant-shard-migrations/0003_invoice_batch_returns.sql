-- Immutable return markers let old relational invoices and compact batch invoices
-- share one return workflow without rewriting either invoice representation.
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('tenant-shard-0003');

CREATE TABLE IF NOT EXISTS tenant_batch_write_guards (
  tenant_id TEXT PRIMARY KEY REFERENCES tenant_state(tenant_id) ON DELETE RESTRICT,
  write_token TEXT NOT NULL CHECK (length(write_token) BETWEEN 16 AND 128),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS tenant_invoice_voids (
  tenant_id TEXT NOT NULL REFERENCES tenant_state(tenant_id) ON DELETE RESTRICT,
  invoice_id TEXT NOT NULL CHECK (length(invoice_id) BETWEEN 8 AND 128),
  invoice_type TEXT NOT NULL CHECK (invoice_type IN ('sale', 'purchase')),
  request_id TEXT NOT NULL CHECK (length(request_id) BETWEEN 16 AND 128),
  actor_id TEXT NOT NULL,
  base_revision INTEGER NOT NULL CHECK (base_revision >= 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (tenant_id, invoice_id),
  UNIQUE (tenant_id, request_id)
);
CREATE INDEX IF NOT EXISTS tenant_invoice_voids_time_idx
  ON tenant_invoice_voids (tenant_id, created_at DESC);
