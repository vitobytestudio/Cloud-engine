-- Local-only synthetic shard registry seed; apply only with Wrangler's --local flag.
INSERT OR IGNORE INTO data_shards (shard_key, state, backend, binding_name)
VALUES ('tenant-shard-local-test', 'ready', 'd1', 'TENANT_DATA_DB');

INSERT OR IGNORE INTO data_shards (shard_key, state, backend, binding_name)
VALUES ('tenant-shard-local-test-02', 'ready', 'd1', 'TENANT_DATA_DB_02');
