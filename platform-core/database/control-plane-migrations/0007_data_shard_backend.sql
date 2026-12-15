ALTER TABLE data_shards ADD COLUMN backend TEXT NOT NULL DEFAULT 'd1'
  CHECK (backend IN ('d1', 'postgres'));
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('control-plane-0007');
