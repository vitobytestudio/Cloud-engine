-- Non-login group role for the Worker. Create a separate LOGIN role in Supabase
-- and grant it membership in sayyer_app; never connect as the postgres owner.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sayyer_app') THEN
    CREATE ROLE sayyer_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO sayyer_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO sayyer_app;
REVOKE ALL ON tenant_data_migrations FROM sayyer_app;
