-- Local-only synthetic shard registry seed; apply only with Wrangler's --local flag.
INSERT OR IGNORE INTO data_shards (shard_key, state, backend)
VALUES ('tenant-shard-local-test', 'ready', 'd1');
