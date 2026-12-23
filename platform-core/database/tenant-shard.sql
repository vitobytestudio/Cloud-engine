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
