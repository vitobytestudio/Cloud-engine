-- Debt removal is an immutable void marker: preserve encrypted details and collection history.
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('tenant-shard-0009');

CREATE TABLE IF NOT EXISTS merchant_debt_voids (
  tenant_id TEXT NOT NULL,
  debt_id TEXT NOT NULL,
  request_id TEXT NOT NULL CHECK (length(request_id) BETWEEN 16 AND 128),
  request_hash TEXT NOT NULL CHECK (length(request_hash) = 64),
  actor_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (tenant_id, debt_id),
  UNIQUE (tenant_id, request_id),
  FOREIGN KEY (tenant_id, debt_id) REFERENCES merchant_debts(tenant_id, debt_id) ON DELETE RESTRICT
);

CREATE TRIGGER IF NOT EXISTS merchant_debt_payments_void_guard
BEFORE INSERT ON merchant_debt_payments
WHEN EXISTS (
  SELECT 1 FROM merchant_debt_voids
  WHERE tenant_id = NEW.tenant_id AND debt_id = NEW.debt_id
)
BEGIN
  SELECT RAISE(ABORT, 'debt_is_voided');
END;

CREATE TRIGGER IF NOT EXISTS merchant_debt_voids_no_update
BEFORE UPDATE ON merchant_debt_voids
BEGIN
  SELECT RAISE(ABORT, 'debt_void_ledger_is_append_only');
END;
CREATE TRIGGER IF NOT EXISTS merchant_debt_voids_no_delete
BEFORE DELETE ON merchant_debt_voids
BEGIN
  SELECT RAISE(ABORT, 'debt_void_ledger_is_append_only');
END;
