-- Compact offline invoice batches for PostgreSQL-routed tenants.
-- This is additive: normalized legacy invoices remain readable and writable.
CREATE TABLE tenant_invoice_batches (
  tenant_id TEXT NOT NULL REFERENCES tenant_state(tenant_id) ON DELETE RESTRICT,
  batch_id TEXT NOT NULL CHECK (length(batch_id) BETWEEN 8 AND 128),
  request_id TEXT NOT NULL CHECK (length(request_id) BETWEEN 16 AND 128),
  request_hash TEXT NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  base_revision BIGINT NOT NULL CHECK (base_revision >= 0),
  resulting_revision BIGINT NOT NULL CHECK (resulting_revision = base_revision + 1),
  invoice_count INTEGER NOT NULL CHECK (invoice_count BETWEEN 1 AND 400),
  payload_json JSONB NOT NULL CHECK (jsonb_typeof(payload_json->'invoices') = 'array'),
  payload_bytes INTEGER NOT NULL CHECK (payload_bytes BETWEEN 1 AND 1000000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, batch_id),
  UNIQUE (tenant_id, request_id)
) PARTITION BY HASH (tenant_id);

CREATE TABLE tenant_invoice_voids (
  tenant_id TEXT NOT NULL REFERENCES tenant_state(tenant_id) ON DELETE RESTRICT,
  invoice_id TEXT NOT NULL CHECK (length(invoice_id) BETWEEN 8 AND 128),
  invoice_type TEXT NOT NULL CHECK (invoice_type IN ('sale', 'purchase')),
  request_id TEXT NOT NULL CHECK (length(request_id) BETWEEN 16 AND 128),
  actor_id TEXT NOT NULL,
  base_revision BIGINT NOT NULL CHECK (base_revision >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, invoice_id),
  UNIQUE (tenant_id, request_id)
) PARTITION BY HASH (tenant_id);

DO $$
DECLARE
  partition_number INTEGER;
  relation_name TEXT;
BEGIN
  FOREACH relation_name IN ARRAY ARRAY['tenant_invoice_batches', 'tenant_invoice_voids'] LOOP
    FOR partition_number IN 0..15 LOOP
      EXECUTE format(
        'CREATE TABLE %I PARTITION OF %I FOR VALUES WITH (MODULUS 16, REMAINDER %s)',
        relation_name || '_p' || lpad(partition_number::text, 2, '0'), relation_name, partition_number
      );
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', relation_name || '_p' || lpad(partition_number::text, 2, '0'));
      EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', relation_name || '_p' || lpad(partition_number::text, 2, '0'));
      EXECUTE format('GRANT SELECT, INSERT ON %I TO sayyer_app', relation_name || '_p' || lpad(partition_number::text, 2, '0'));
      EXECUTE format(
        'CREATE POLICY tenant_isolation ON %I USING (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')) WITH CHECK (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), ''''))',
        relation_name || '_p' || lpad(partition_number::text, 2, '0')
      );
    END LOOP;
  END LOOP;
END $$;

ALTER TABLE tenant_invoice_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_invoice_batches FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tenant_invoice_batches
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''))
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE tenant_invoice_voids ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_invoice_voids FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tenant_invoice_voids
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''))
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));

CREATE INDEX tenant_invoice_batches_time_idx ON tenant_invoice_batches (tenant_id, created_at DESC, batch_id);
CREATE INDEX tenant_invoice_voids_time_idx ON tenant_invoice_voids (tenant_id, created_at DESC);
GRANT SELECT, INSERT ON tenant_invoice_batches TO sayyer_app;
GRANT SELECT, INSERT ON tenant_invoice_voids TO sayyer_app;

ALTER TABLE tenant_audit_events DROP CONSTRAINT tenant_audit_events_action_check;
ALTER TABLE tenant_audit_events ADD CONSTRAINT tenant_audit_events_action_check CHECK (action IN (
  'product.created', 'product.updated', 'product.archived',
  'sale.created', 'sale.voided', 'purchase.created', 'purchase.voided',
  'inventory.adjusted', 'backup.restored', 'invoice_batch.committed'
));
INSERT INTO tenant_data_migrations (version) VALUES ('postgres-tenant-data-0004-invoice-batches')
ON CONFLICT (version) DO NOTHING;
