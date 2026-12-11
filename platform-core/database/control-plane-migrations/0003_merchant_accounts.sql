-- Merchant sign-in credentials and privacy-preserving login throttling.
-- The merchant password is a slow salted hash, never a password or recoverable secret.
CREATE TABLE IF NOT EXISTS merchant_accounts (
  merchant_id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL UNIQUE REFERENCES stores(store_id) ON DELETE RESTRICT,
  password_salt TEXT NOT NULL CHECK (length(password_salt) BETWEEN 16 AND 64),
  password_hash TEXT NOT NULL CHECK (length(password_hash) BETWEEN 32 AND 128),
  password_iterations INTEGER NOT NULL CHECK (password_iterations BETWEEN 100000 AND 1000000),
  session_version INTEGER NOT NULL DEFAULT 1 CHECK (session_version > 0),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_login_at TEXT
);
CREATE INDEX IF NOT EXISTS merchant_accounts_store_active_idx ON merchant_accounts (store_id, active);

CREATE TABLE IF NOT EXISTS merchant_login_attempts (
  attempt_key TEXT PRIMARY KEY CHECK (length(attempt_key) BETWEEN 32 AND 128),
  window_started_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  blocked_until INTEGER
);
CREATE INDEX IF NOT EXISTS merchant_login_attempts_window_idx ON merchant_login_attempts (window_started_at);

INSERT OR IGNORE INTO schema_migrations (version) VALUES ('control-plane-0003');
