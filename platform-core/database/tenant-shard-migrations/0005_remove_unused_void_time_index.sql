-- The compact-invoice chronology index is retained because it supports the
-- merchant's ordered invoice reads. This unused void-marker time index has no
-- reader; lookups use the composite primary key, so dropping it only avoids
-- index maintenance on returns/voids without changing read behavior.
DROP INDEX IF EXISTS tenant_invoice_voids_time_idx;
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('tenant-shard-0005');
