-- Shared D1 schema for multiple stores. Every tenant-owned row is keyed by shop_id.
CREATE TABLE IF NOT EXISTS store_meta (
  shop_id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL DEFAULT 0,
  write_token TEXT NOT NULL DEFAULT '',
  last_request_id TEXT NOT NULL DEFAULT '',
  state_bytes INTEGER NOT NULL DEFAULT 0,
  product_count INTEGER NOT NULL DEFAULT 0,
  sale_count INTEGER NOT NULL DEFAULT 0,
  purchase_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS store_profiles (
  shop_id TEXT PRIMARY KEY,
  shop_json TEXT NOT NULL,
  settings_json TEXT NOT NULL,
  payload_bytes INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS shop_records (
  shop_id TEXT NOT NULL,
  record_type TEXT NOT NULL CHECK (record_type IN ('product', 'sale', 'purchase')),
  record_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  data_json TEXT NOT NULL,
  byte_length INTEGER NOT NULL,
  PRIMARY KEY (shop_id, record_type, record_id)
);
CREATE INDEX IF NOT EXISTS shop_records_order_idx
  ON shop_records (shop_id, record_type);

CREATE TABLE IF NOT EXISTS auth_attempts (
  shop_id TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  window_started INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (shop_id, ip_hash)
);

CREATE TABLE IF NOT EXISTS auth_credentials (
  shop_id TEXT PRIMARY KEY,
  pin_salt TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  iterations INTEGER NOT NULL,
  session_version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Metadata-only audit trail; never store credentials, tokens, or business payloads here.
CREATE TABLE IF NOT EXISTS audit_events (
  shop_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('state.patch', 'auth.pin_change')),
  request_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (shop_id, event_id)
);
CREATE INDEX IF NOT EXISTS audit_events_retention_idx
  ON audit_events (shop_id, created_at);
