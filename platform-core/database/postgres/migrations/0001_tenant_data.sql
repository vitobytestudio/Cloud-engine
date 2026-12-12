-- PostgreSQL tenant-data schema for Sayyer; D1 remains the control plane.
-- Every tenant-owned relation is tenant-scoped; partitioned tables use tenant_id hash partitions.
CREATE TABLE IF NOT EXISTS tenant_data_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tenant_state (
  tenant_id TEXT PRIMARY KEY CHECK (length(tenant_id) BETWEEN 8 AND 64),
  revision BIGINT NOT NULL DEFAULT 0 CHECK (revision >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS products (
  tenant_id TEXT NOT NULL REFERENCES tenant_state(tenant_id) ON DELETE RESTRICT,
  product_id TEXT NOT NULL,
  sku TEXT,
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 500),
  unit_code TEXT NOT NULL DEFAULT 'unit' CHECK (length(unit_code) BETWEEN 1 AND 24),
  currency CHAR(3) NOT NULL DEFAULT 'DZD' CHECK (currency ~ '^[A-Z]{3}$'),
  retail_price_minor BIGINT NOT NULL CHECK (retail_price_minor >= 0),
  wholesale_price_minor BIGINT CHECK (wholesale_price_minor IS NULL OR wholesale_price_minor >= 0),
  cost_price_minor BIGINT CHECK (cost_price_minor IS NULL OR cost_price_minor >= 0),
  stock_on_hand BIGINT NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, product_id),
  UNIQUE (tenant_id, sku)
) PARTITION BY HASH (tenant_id);

CREATE TABLE IF NOT EXISTS sales (
  tenant_id TEXT NOT NULL REFERENCES tenant_state(tenant_id) ON DELETE RESTRICT,
  sale_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'voided')),
  customer_type TEXT NOT NULL DEFAULT 'retail' CHECK (customer_type IN ('retail', 'wholesale')),
  currency CHAR(3) NOT NULL DEFAULT 'DZD' CHECK (currency ~ '^[A-Z]{3}$'),
  occurred_at TIMESTAMPTZ NOT NULL,
  created_by TEXT,
  idempotency_key TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 16 AND 128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, sale_id),
  UNIQUE (tenant_id, idempotency_key)
) PARTITION BY HASH (tenant_id);

CREATE TABLE IF NOT EXISTS sale_items (
  tenant_id TEXT NOT NULL,
  sale_id TEXT NOT NULL,
  line_number INTEGER NOT NULL CHECK (line_number >= 0),
  product_id TEXT NOT NULL,
  product_name_snapshot TEXT NOT NULL CHECK (length(product_name_snapshot) BETWEEN 1 AND 120),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_minor BIGINT NOT NULL CHECK (unit_price_minor >= 0),
  unit_cost_minor BIGINT CHECK (unit_cost_minor IS NULL OR unit_cost_minor >= 0),
  PRIMARY KEY (tenant_id, sale_id, line_number),
  FOREIGN KEY (tenant_id, sale_id) REFERENCES sales(tenant_id, sale_id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, product_id) ON DELETE RESTRICT
) PARTITION BY HASH (tenant_id);

CREATE TABLE IF NOT EXISTS purchases (
  tenant_id TEXT NOT NULL REFERENCES tenant_state(tenant_id) ON DELETE RESTRICT,
  purchase_id TEXT NOT NULL,
  supplier_name TEXT NOT NULL CHECK (length(btrim(supplier_name)) BETWEEN 1 AND 160),
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('draft', 'received', 'voided')),
  currency CHAR(3) NOT NULL DEFAULT 'DZD' CHECK (currency ~ '^[A-Z]{3}$'),
  occurred_at TIMESTAMPTZ NOT NULL,
  created_by TEXT,
  idempotency_key TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 16 AND 128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, purchase_id),
  UNIQUE (tenant_id, idempotency_key)
) PARTITION BY HASH (tenant_id);

CREATE TABLE IF NOT EXISTS purchase_items (
  tenant_id TEXT NOT NULL,
  purchase_id TEXT NOT NULL,
  line_number INTEGER NOT NULL CHECK (line_number >= 0),
  product_id TEXT NOT NULL,
  product_name_snapshot TEXT NOT NULL CHECK (length(product_name_snapshot) BETWEEN 1 AND 120),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_cost_minor BIGINT NOT NULL CHECK (unit_cost_minor >= 0),
  PRIMARY KEY (tenant_id, purchase_id, line_number),
  FOREIGN KEY (tenant_id, purchase_id) REFERENCES purchases(tenant_id, purchase_id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, product_id) ON DELETE RESTRICT
) PARTITION BY HASH (tenant_id);

CREATE TABLE IF NOT EXISTS inventory_movements (
  tenant_id TEXT NOT NULL,
  movement_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  quantity_delta BIGINT NOT NULL CHECK (quantity_delta <> 0),
  reason TEXT NOT NULL CHECK (reason IN ('sale', 'purchase', 'manual_adjustment', 'stock_count', 'loss', 'return')),
  source_id TEXT,
  note_ciphertext TEXT,
  encryption_key_version INTEGER CHECK (encryption_key_version IS NULL OR encryption_key_version > 0),
  actor_id TEXT,
  occurred_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, movement_id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, product_id) ON DELETE RESTRICT,
  CHECK (note_ciphertext IS NULL OR encryption_key_version IS NOT NULL)
) PARTITION BY HASH (tenant_id);

CREATE TABLE IF NOT EXISTS sync_receipts (
  tenant_id TEXT NOT NULL REFERENCES tenant_state(tenant_id) ON DELETE RESTRICT,
  request_id TEXT NOT NULL CHECK (length(request_id) BETWEEN 16 AND 128),
  request_hash TEXT NOT NULL CHECK (length(request_hash) = 64),
  base_revision BIGINT NOT NULL CHECK (base_revision >= 0),
  resulting_revision BIGINT NOT NULL CHECK (resulting_revision >= base_revision),
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, request_id)
) PARTITION BY HASH (tenant_id);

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
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, event_id)
) PARTITION BY HASH (tenant_id);

DO $$
DECLARE
  partition_number INTEGER;
  relation_name TEXT;
  relation_names TEXT[] := ARRAY[
    'products', 'sales', 'sale_items', 'purchases', 'purchase_items',
    'inventory_movements', 'sync_receipts', 'tenant_audit_events'
  ];
BEGIN
  FOREACH relation_name IN ARRAY relation_names LOOP
    FOR partition_number IN 0..15 LOOP
      EXECUTE format(
        'CREATE TABLE IF NOT EXISTS %I PARTITION OF %I FOR VALUES WITH (MODULUS 16, REMAINDER %s)',
        relation_name || '_p' || lpad(partition_number::text, 2, '0'),
        relation_name,
        partition_number
      );
    END LOOP;
  END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS products_tenant_active_name_idx
  ON products (tenant_id, active, name, product_id);
CREATE INDEX IF NOT EXISTS sales_tenant_time_idx
  ON sales (tenant_id, occurred_at DESC, sale_id);
CREATE INDEX IF NOT EXISTS sale_items_tenant_product_idx
  ON sale_items (tenant_id, product_id, sale_id);
CREATE INDEX IF NOT EXISTS purchases_tenant_time_idx
  ON purchases (tenant_id, occurred_at DESC, purchase_id);
CREATE INDEX IF NOT EXISTS purchase_items_tenant_product_idx
  ON purchase_items (tenant_id, product_id, purchase_id);
CREATE INDEX IF NOT EXISTS inventory_tenant_product_time_idx
  ON inventory_movements (tenant_id, product_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS sync_receipts_retention_idx
  ON sync_receipts (tenant_id, applied_at);
CREATE INDEX IF NOT EXISTS tenant_audit_time_idx
  ON tenant_audit_events (tenant_id, occurred_at DESC);

-- The runtime role must not be a superuser or own these tables. Set app.tenant_id
-- with SET LOCAL inside every transaction; an absent tenant context matches no rows.
DO $$
DECLARE
  relation_name TEXT;
  partition_number INTEGER;
  relation_names TEXT[] := ARRAY[
    'tenant_state', 'products', 'sales', 'sale_items', 'purchases', 'purchase_items',
    'inventory_movements', 'sync_receipts', 'tenant_audit_events'
  ];
  partitioned_names TEXT[] := ARRAY[
    'products', 'sales', 'sale_items', 'purchases', 'purchase_items',
    'inventory_movements', 'sync_receipts', 'tenant_audit_events'
  ];
BEGIN
  FOREACH relation_name IN ARRAY relation_names LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', relation_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', relation_name);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')) WITH CHECK (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), ''''))',
      relation_name
    );
  END LOOP;
  FOREACH relation_name IN ARRAY partitioned_names LOOP
    FOR partition_number IN 0..15 LOOP
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', relation_name || '_p' || lpad(partition_number::text, 2, '0'));
      EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', relation_name || '_p' || lpad(partition_number::text, 2, '0'));
      EXECUTE format(
        'CREATE POLICY tenant_isolation ON %I USING (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')) WITH CHECK (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), ''''))',
        relation_name || '_p' || lpad(partition_number::text, 2, '0')
      );
    END LOOP;
  END LOOP;
END $$;

INSERT INTO tenant_data_migrations (version) VALUES ('postgres-tenant-data-0001')
ON CONFLICT (version) DO NOTHING;
