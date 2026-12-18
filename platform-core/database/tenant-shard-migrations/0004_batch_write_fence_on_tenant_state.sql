-- Fold the compact-batch concurrency fence into the revision row. This removes
-- one durable guard-row write from every D1 invoice batch and return.
ALTER TABLE tenant_state ADD COLUMN batch_write_token TEXT
  CHECK (batch_write_token IS NULL OR length(batch_write_token) BETWEEN 16 AND 128);
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('tenant-shard-0004');
