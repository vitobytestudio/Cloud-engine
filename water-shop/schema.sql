CREATE TABLE IF NOT EXISTS app_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS auth_attempts (
  ip_hash TEXT PRIMARY KEY,
  window_started INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
);

-- Large app snapshots are stored as multiple rows to avoid a single-row limit.
CREATE TABLE IF NOT EXISTS app_state_pointer (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  generation TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_state_chunks (
  generation TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (generation, chunk_index)
);
