-- Sayyer accesses tenant data only through the Worker-only Hyperdrive role.
-- Remove PostgREST client/service access to the public schema and keep the Worker
-- group role limited to the tenant relations that require row-level access.
REVOKE USAGE, CREATE ON SCHEMA public FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO sayyer_app;

DO $$
DECLARE
  relation_row RECORD;
BEGIN
  FOR relation_row IN
    SELECT c.oid::regclass AS relation_name,
           c.relname,
           c.relkind
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
  LOOP
    EXECUTE format(
      'REVOKE ALL PRIVILEGES ON TABLE %s FROM PUBLIC, anon, authenticated, service_role, sayyer_app',
      relation_row.relation_name
    );

    IF relation_row.relname = 'tenant_state'
      OR relation_row.relname ~ '^(products|sales|sale_items|purchases|purchase_items|inventory_movements|sync_receipts|tenant_audit_events)(_p[0-9]{2})?$'
    THEN
      EXECUTE format(
        'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %s TO sayyer_app',
        relation_row.relation_name
      );
    END IF;
  END LOOP;
END $$;
