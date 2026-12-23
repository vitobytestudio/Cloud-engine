ALTER TABLE data_shards ADD COLUMN binding_name TEXT;
UPDATE data_shards SET binding_name = 'TENANT_DATA_DB'
WHERE backend = 'd1' AND binding_name IS NULL;
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('control-plane-0008');
