-- Rolling account-wide D1 write guard. The scheduled read-only meter refreshes
-- this single control-plane record from D1 rows_written_24h metadata.
CREATE TABLE d1_write_budget (
  budget_id TEXT PRIMARY KEY CHECK (budget_id = 'account'),
  status TEXT NOT NULL CHECK (status IN ('normal', 'route_postgres', 'pause_d1', 'unknown')),
  rows_written_24h INTEGER CHECK (rows_written_24h IS NULL OR rows_written_24h >= 0),
  route_threshold INTEGER NOT NULL CHECK (route_threshold > 0),
  pause_threshold INTEGER NOT NULL CHECK (pause_threshold > route_threshold),
  daily_limit INTEGER NOT NULL CHECK (daily_limit > pause_threshold),
  source_database_count INTEGER NOT NULL DEFAULT 0 CHECK (source_database_count >= 0),
  sampled_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK ((status = 'unknown') OR (rows_written_24h IS NOT NULL AND sampled_at IS NOT NULL))
);
INSERT OR IGNORE INTO d1_write_budget
  (budget_id, status, route_threshold, pause_threshold, daily_limit)
VALUES ('account', 'unknown', 60000, 75000, 100000);
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('control-plane-0009');
