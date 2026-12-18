-- Compact invoice payloads are write-heavy. Drop the nonessential chronology
-- index so each new payload updates only its primary and idempotency indexes.
-- The invoice list remains correctly ordered; SQLite sorts the bounded result.
DROP INDEX IF EXISTS tenant_invoice_batches_time_idx;
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('tenant-shard-0005');
