-- Encrypted customer receivables with append-only, idempotent partial payments.
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('tenant-shard-0008');

CREATE TABLE IF NOT EXISTS merchant_debts (
  tenant_id TEXT NOT NULL REFERENCES tenant_state(tenant_id) ON DELETE RESTRICT,
  debt_id TEXT NOT NULL CHECK (length(debt_id) BETWEEN 16 AND 64),
  request_id TEXT NOT NULL CHECK (length(request_id) BETWEEN 16 AND 128),
  request_hash TEXT NOT NULL CHECK (length(request_hash) = 64),
  debtor_name_ciphertext TEXT NOT NULL,
  debtor_phone_ciphertext TEXT,
  note_ciphertext TEXT,
  encryption_key_version INTEGER NOT NULL CHECK (encryption_key_version > 0),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0 AND amount_minor <= 100000000000),
  currency TEXT NOT NULL DEFAULT 'DZD' CHECK (currency = 'DZD'),
  due_at TEXT CHECK (due_at IS NULL OR (length(due_at) = 10 AND date(due_at) = due_at)),
  occurred_at TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (tenant_id, debt_id),
  UNIQUE (tenant_id, request_id),
  CHECK (length(debtor_name_ciphertext) >= 20),
  CHECK (debtor_phone_ciphertext IS NULL OR length(debtor_phone_ciphertext) >= 20),
  CHECK (note_ciphertext IS NULL OR length(note_ciphertext) >= 20)
);
CREATE INDEX IF NOT EXISTS merchant_debts_tenant_created_idx
  ON merchant_debts (tenant_id, occurred_at DESC, debt_id);
CREATE INDEX IF NOT EXISTS merchant_debts_tenant_due_idx
  ON merchant_debts (tenant_id, due_at, debt_id);

CREATE TABLE IF NOT EXISTS merchant_debt_payments (
  tenant_id TEXT NOT NULL,
  payment_id TEXT NOT NULL CHECK (length(payment_id) BETWEEN 16 AND 64),
  debt_id TEXT NOT NULL,
  request_id TEXT NOT NULL CHECK (length(request_id) BETWEEN 16 AND 128),
  request_hash TEXT NOT NULL CHECK (length(request_hash) = 64),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0 AND amount_minor <= 100000000000),
  received_at TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (tenant_id, payment_id),
  UNIQUE (tenant_id, request_id),
  FOREIGN KEY (tenant_id, debt_id) REFERENCES merchant_debts(tenant_id, debt_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS merchant_debt_payments_tenant_debt_idx
  ON merchant_debt_payments (tenant_id, debt_id, received_at DESC, payment_id);

CREATE TRIGGER IF NOT EXISTS merchant_debt_payment_balance_guard
BEFORE INSERT ON merchant_debt_payments
WHEN NOT EXISTS (
  SELECT 1 FROM merchant_debt_payments
  WHERE tenant_id = NEW.tenant_id AND request_id = NEW.request_id
) AND COALESCE((
  SELECT SUM(amount_minor) FROM merchant_debt_payments
  WHERE tenant_id = NEW.tenant_id AND debt_id = NEW.debt_id
), 0) + NEW.amount_minor > COALESCE((
  SELECT amount_minor FROM merchant_debts
  WHERE tenant_id = NEW.tenant_id AND debt_id = NEW.debt_id
), 0)
BEGIN
  SELECT RAISE(ABORT, 'debt_payment_exceeds_balance');
END;

CREATE TRIGGER IF NOT EXISTS merchant_debt_payments_no_update
BEFORE UPDATE ON merchant_debt_payments
BEGIN
  SELECT RAISE(ABORT, 'debt_payment_ledger_is_append_only');
END;
CREATE TRIGGER IF NOT EXISTS merchant_debt_payments_no_delete
BEFORE DELETE ON merchant_debt_payments
BEGIN
  SELECT RAISE(ABORT, 'debt_payment_ledger_is_append_only');
END;
CREATE TRIGGER IF NOT EXISTS merchant_debts_no_update
BEFORE UPDATE ON merchant_debts
BEGIN
  SELECT RAISE(ABORT, 'debt_records_are_immutable');
END;
CREATE TRIGGER IF NOT EXISTS merchant_debts_no_delete
BEFORE DELETE ON merchant_debts
BEGIN
  SELECT RAISE(ABORT, 'debt_records_are_retained');
END;
