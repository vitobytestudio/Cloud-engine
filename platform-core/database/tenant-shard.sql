-- Shared tenant-data D1 shard schema.
-- Every tenant-owned primary/foreign key includes tenant_id; all API queries must also bind it.
-- D1/database encryption at rest is not a substitute for authorization or field encryption.
CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('tenant-shard-0001');
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('tenant-shard-0002');
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('tenant-shard-0003');
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('tenant-shard-0004');
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('tenant-shard-0005');
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('tenant-shard-0006');
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('tenant-shard-0007');
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('tenant-shard-0008');
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('tenant-shard-0009');

CREATE TABLE IF NOT EXISTS tenant_state (
  tenant_id TEXT PRIMARY KEY CHECK (length(tenant_id) BETWEEN 8 AND 64),
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
  batch_write_token TEXT CHECK (batch_write_token IS NULL OR length(batch_write_token) BETWEEN 16 AND 128),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS merchant_action_receipts (
  tenant_id TEXT NOT NULL REFERENCES tenant_state(tenant_id) ON DELETE RESTRICT,
  action_id TEXT NOT NULL CHECK (length(action_id) BETWEEN 16 AND 128),
  payload_hash TEXT NOT NULL CHECK (length(payload_hash) = 64),
  response_json TEXT NOT NULL CHECK (json_valid(response_json)),
  applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (tenant_id, action_id)
);

CREATE TABLE IF NOT EXISTS products (
  tenant_id TEXT NOT NULL REFERENCES tenant_state(tenant_id) ON DELETE RESTRICT,
  product_id TEXT NOT NULL,
  sku TEXT,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 500),
  unit_code TEXT NOT NULL DEFAULT 'unit' CHECK (length(unit_code) BETWEEN 1 AND 24),
  currency TEXT NOT NULL DEFAULT 'DZD' CHECK (length(currency) = 3 AND currency = upper(currency)),
  retail_price_minor INTEGER NOT NULL CHECK (retail_price_minor >= 0),
  wholesale_price_minor INTEGER CHECK (wholesale_price_minor IS NULL OR wholesale_price_minor >= 0),
  cost_price_minor INTEGER CHECK (cost_price_minor IS NULL OR cost_price_minor >= 0),
  stock_on_hand INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (tenant_id, product_id),
  UNIQUE (tenant_id, sku)
);
CREATE INDEX IF NOT EXISTS products_tenant_active_name_idx
  ON products (tenant_id, active, name, product_id);

CREATE TABLE IF NOT EXISTS sales (
  tenant_id TEXT NOT NULL REFERENCES tenant_state(tenant_id) ON DELETE RESTRICT,
  sale_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'voided')),
  customer_type TEXT NOT NULL DEFAULT 'retail' CHECK (customer_type IN ('retail', 'wholesale')),
  currency TEXT NOT NULL DEFAULT 'DZD' CHECK (length(currency) = 3 AND currency = upper(currency)),
  occurred_at TEXT NOT NULL,
  created_by TEXT,
  idempotency_key TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 16 AND 128),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (tenant_id, sale_id),
  UNIQUE (tenant_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS sales_tenant_time_idx
  ON sales (tenant_id, occurred_at DESC, sale_id);

CREATE TABLE IF NOT EXISTS sale_items (
  tenant_id TEXT NOT NULL,
  sale_id TEXT NOT NULL,
  line_number INTEGER NOT NULL CHECK (line_number >= 0),
  product_id TEXT NOT NULL,
  product_name_snapshot TEXT NOT NULL CHECK (length(product_name_snapshot) BETWEEN 1 AND 120),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_minor INTEGER NOT NULL CHECK (unit_price_minor >= 0),
  unit_cost_minor INTEGER CHECK (unit_cost_minor IS NULL OR unit_cost_minor >= 0),
  PRIMARY KEY (tenant_id, sale_id, line_number),
  FOREIGN KEY (tenant_id, sale_id) REFERENCES sales(tenant_id, sale_id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, product_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS sale_items_tenant_product_idx
  ON sale_items (tenant_id, product_id, sale_id);

CREATE TABLE IF NOT EXISTS purchases (
  tenant_id TEXT NOT NULL REFERENCES tenant_state(tenant_id) ON DELETE RESTRICT,
  purchase_id TEXT NOT NULL,
  supplier_name TEXT NOT NULL CHECK (length(trim(supplier_name)) BETWEEN 1 AND 160),
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('draft', 'received', 'voided')),
  currency TEXT NOT NULL DEFAULT 'DZD' CHECK (length(currency) = 3 AND currency = upper(currency)),
  occurred_at TEXT NOT NULL,
  created_by TEXT,
  idempotency_key TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 16 AND 128),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (tenant_id, purchase_id),
  UNIQUE (tenant_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS purchases_tenant_time_idx
  ON purchases (tenant_id, occurred_at DESC, purchase_id);

CREATE TABLE IF NOT EXISTS purchase_items (
  tenant_id TEXT NOT NULL,
  purchase_id TEXT NOT NULL,
  line_number INTEGER NOT NULL CHECK (line_number >= 0),
  product_id TEXT NOT NULL,
  product_name_snapshot TEXT NOT NULL CHECK (length(product_name_snapshot) BETWEEN 1 AND 120),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_cost_minor INTEGER NOT NULL CHECK (unit_cost_minor >= 0),
  PRIMARY KEY (tenant_id, purchase_id, line_number),
  FOREIGN KEY (tenant_id, purchase_id) REFERENCES purchases(tenant_id, purchase_id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, product_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS purchase_items_tenant_product_idx
  ON purchase_items (tenant_id, product_id, purchase_id);

-- Append-only quantity ledger. Update the product balance and append a movement in one transaction.
CREATE TABLE IF NOT EXISTS inventory_movements (
  tenant_id TEXT NOT NULL,
  movement_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  quantity_delta INTEGER NOT NULL CHECK (quantity_delta <> 0),
  reason TEXT NOT NULL CHECK (reason IN ('sale', 'purchase', 'manual_adjustment', 'stock_count', 'loss', 'return')),
  source_id TEXT,
  note_ciphertext TEXT,
  encryption_key_version INTEGER CHECK (encryption_key_version IS NULL OR encryption_key_version > 0),
  actor_id TEXT,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (tenant_id, movement_id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, product_id) ON DELETE RESTRICT,
  CHECK (note_ciphertext IS NULL OR encryption_key_version IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS inventory_tenant_product_time_idx
  ON inventory_movements (tenant_id, product_id, occurred_at DESC);

-- Offline retries are idempotent; a request id is unique within one tenant only.
CREATE TABLE IF NOT EXISTS sync_receipts (
  tenant_id TEXT NOT NULL REFERENCES tenant_state(tenant_id) ON DELETE RESTRICT,
  request_id TEXT NOT NULL CHECK (length(request_id) BETWEEN 16 AND 128),
  request_hash TEXT NOT NULL CHECK (length(request_hash) = 64),
  base_revision INTEGER NOT NULL CHECK (base_revision >= 0),
  resulting_revision INTEGER NOT NULL CHECK (resulting_revision >= base_revision),
  applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (tenant_id, request_id)
);
CREATE INDEX IF NOT EXISTS sync_receipts_retention_idx
  ON sync_receipts (tenant_id, applied_at);

-- Business-content-free audit record; do not persist raw request bodies.
CREATE TABLE IF NOT EXISTS tenant_audit_events (
  tenant_id TEXT NOT NULL REFERENCES tenant_state(tenant_id) ON DELETE RESTRICT,
  event_id TEXT NOT NULL,
  actor_id TEXT,
  action TEXT NOT NULL CHECK (action IN (
    'product.created', 'product.updated', 'product.archived',
    'sale.created', 'sale.voided', 'purchase.created', 'purchase.voided',
    'inventory.adjusted', 'backup.restored'
  )),
  request_id TEXT,
  occurred_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (tenant_id, event_id)
);
CREATE INDEX IF NOT EXISTS tenant_audit_time_idx
  ON tenant_audit_events (tenant_id, occurred_at DESC);


-- Immutable compact payloads for bounded offline invoice synchronization batches.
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

CREATE TABLE IF NOT EXISTS tenant_invoice_number_counters (
  tenant_id TEXT NOT NULL REFERENCES tenant_state(tenant_id) ON DELETE RESTRICT,
  invoice_year INTEGER NOT NULL CHECK (invoice_year BETWEEN 1 AND 9999),
  last_sequence INTEGER NOT NULL CHECK (last_sequence >= 1),
  PRIMARY KEY (tenant_id, invoice_year)
);

CREATE TABLE IF NOT EXISTS tenant_invoice_numbers (
  tenant_id TEXT NOT NULL REFERENCES tenant_state(tenant_id) ON DELETE RESTRICT,
  invoice_id TEXT NOT NULL CHECK (length(invoice_id) BETWEEN 1 AND 128),
  invoice_type TEXT NOT NULL CHECK (invoice_type IN ('sale', 'purchase')),
  invoice_year INTEGER NOT NULL CHECK (invoice_year BETWEEN 1 AND 9999),
  sequence_number INTEGER NOT NULL CHECK (sequence_number >= 1),
  invoice_number TEXT NOT NULL,
  PRIMARY KEY (tenant_id, invoice_id),
  UNIQUE (tenant_id, invoice_year, sequence_number),
  UNIQUE (tenant_id, invoice_number)
);
CREATE INDEX IF NOT EXISTS tenant_invoice_numbers_year_idx
  ON tenant_invoice_numbers (tenant_id, invoice_year, sequence_number);

CREATE TRIGGER IF NOT EXISTS tenant_invoice_number_after_sale_insert
AFTER INSERT ON sales
BEGIN
  INSERT INTO tenant_invoice_number_counters (tenant_id, invoice_year, last_sequence)
  VALUES (NEW.tenant_id, CAST(strftime('%Y', NEW.occurred_at, '+1 hour') AS INTEGER), 1)
  ON CONFLICT (tenant_id, invoice_year) DO UPDATE SET last_sequence = last_sequence + 1;
  INSERT INTO tenant_invoice_numbers
    (tenant_id, invoice_id, invoice_type, invoice_year, sequence_number, invoice_number)
  SELECT NEW.tenant_id, NEW.sale_id, 'sale', c.invoice_year, c.last_sequence,
    printf('%03d/%04d', c.last_sequence, c.invoice_year)
  FROM tenant_invoice_number_counters c
  WHERE c.tenant_id = NEW.tenant_id
    AND c.invoice_year = CAST(strftime('%Y', NEW.occurred_at, '+1 hour') AS INTEGER);
END;

CREATE TRIGGER IF NOT EXISTS tenant_invoice_number_after_purchase_insert
AFTER INSERT ON purchases
BEGIN
  INSERT INTO tenant_invoice_number_counters (tenant_id, invoice_year, last_sequence)
  VALUES (NEW.tenant_id, CAST(strftime('%Y', NEW.occurred_at, '+1 hour') AS INTEGER), 1)
  ON CONFLICT (tenant_id, invoice_year) DO UPDATE SET last_sequence = last_sequence + 1;
  INSERT INTO tenant_invoice_numbers
    (tenant_id, invoice_id, invoice_type, invoice_year, sequence_number, invoice_number)
  SELECT NEW.tenant_id, NEW.purchase_id, 'purchase', c.invoice_year, c.last_sequence,
    printf('%03d/%04d', c.last_sequence, c.invoice_year)
  FROM tenant_invoice_number_counters c
  WHERE c.tenant_id = NEW.tenant_id
    AND c.invoice_year = CAST(strftime('%Y', NEW.occurred_at, '+1 hour') AS INTEGER);
END;

CREATE TRIGGER IF NOT EXISTS tenant_invoice_number_after_batch_insert
AFTER INSERT ON tenant_invoice_batches
BEGIN
  INSERT INTO tenant_invoice_number_counters (tenant_id, invoice_year, last_sequence)
  SELECT NEW.tenant_id,
    CAST(strftime('%Y', json_extract(i.value, '$.occurredAt'), '+1 hour') AS INTEGER), COUNT(*)
  FROM json_each(NEW.payload_json, '$.invoices') i
  WHERE json_extract(i.value, '$.type') IN ('sale', 'purchase')
  GROUP BY CAST(strftime('%Y', json_extract(i.value, '$.occurredAt'), '+1 hour') AS INTEGER)
  ON CONFLICT (tenant_id, invoice_year) DO UPDATE
    SET last_sequence = last_sequence + excluded.last_sequence;

  INSERT INTO tenant_invoice_numbers
    (tenant_id, invoice_id, invoice_type, invoice_year, sequence_number, invoice_number)
  SELECT NEW.tenant_id, ranked.invoice_id, ranked.invoice_type, ranked.invoice_year,
    counters.last_sequence - yearly.invoice_count + ranked.row_number,
    printf('%03d/%04d', counters.last_sequence - yearly.invoice_count + ranked.row_number, ranked.invoice_year)
  FROM (
    SELECT json_extract(i.value, '$.invoiceId') AS invoice_id,
      json_extract(i.value, '$.type') AS invoice_type,
      CAST(strftime('%Y', json_extract(i.value, '$.occurredAt'), '+1 hour') AS INTEGER) AS invoice_year,
      ROW_NUMBER() OVER (
        PARTITION BY CAST(strftime('%Y', json_extract(i.value, '$.occurredAt'), '+1 hour') AS INTEGER)
        ORDER BY CAST(i.key AS INTEGER)
      ) AS row_number
    FROM json_each(NEW.payload_json, '$.invoices') i
    WHERE json_extract(i.value, '$.type') IN ('sale', 'purchase')
  ) ranked
  JOIN (
    SELECT CAST(strftime('%Y', json_extract(i.value, '$.occurredAt'), '+1 hour') AS INTEGER) AS invoice_year,
      COUNT(*) AS invoice_count
    FROM json_each(NEW.payload_json, '$.invoices') i
    WHERE json_extract(i.value, '$.type') IN ('sale', 'purchase')
    GROUP BY CAST(strftime('%Y', json_extract(i.value, '$.occurredAt'), '+1 hour') AS INTEGER)
  ) yearly ON yearly.invoice_year = ranked.invoice_year
  JOIN tenant_invoice_number_counters counters
    ON counters.tenant_id = NEW.tenant_id AND counters.invoice_year = ranked.invoice_year;
END;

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
