-- Control-plane D1 schema: registry, trials, subscription periods and audit.
-- Never store admin passwords, TOTP seeds, plaintext payment references, or secrets here.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('control-plane-0001');
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('control-plane-0002');

CREATE TABLE IF NOT EXISTS admin_accounts (
  admin_id TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('owner', 'platform_admin', 'support')),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  session_version INTEGER NOT NULL DEFAULT 1 CHECK (session_version > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Store identifiers and shard assignments are operational metadata, not credentials.
INSERT OR IGNORE INTO admin_accounts (admin_id, role) VALUES ('platform-owner', 'owner');

CREATE TABLE IF NOT EXISTS stores (
  store_id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE CHECK (length(slug) BETWEEN 2 AND 63 AND slug NOT GLOB '*[^a-z0-9-]*' AND substr(slug, 1, 1) <> '-' AND substr(slug, -1, 1) <> '-'),
  display_name TEXT NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 100),
  theme TEXT NOT NULL DEFAULT 'orange' CHECK (theme IN ('orange', 'green')),
  owner_name_ciphertext TEXT,
  owner_contact_ciphertext TEXT,
  encryption_key_version INTEGER CHECK (encryption_key_version IS NULL OR encryption_key_version > 0),
  status TEXT NOT NULL CHECK (status IN ('trial', 'payment_pending', 'active', 'expired', 'suspended', 'cancelled')),
  trial_started_at TEXT NOT NULL,
  trial_ends_at TEXT NOT NULL,
  created_by_admin_id TEXT NOT NULL REFERENCES admin_accounts(admin_id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (trial_ends_at > trial_started_at),
  CHECK ((owner_name_ciphertext IS NULL AND owner_contact_ciphertext IS NULL AND encryption_key_version IS NULL)
      OR (encryption_key_version IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS stores_status_trial_idx ON stores (status, trial_ends_at);
CREATE INDEX IF NOT EXISTS stores_created_idx ON stores (created_at DESC, store_id);

-- Logical shard keys map tenant data to statically configured D1 bindings. The historical backend enum is retained for schema compatibility; the Worker only serves D1.
CREATE TABLE IF NOT EXISTS data_shards (
  shard_key TEXT PRIMARY KEY CHECK (length(shard_key) BETWEEN 1 AND 48),
  state TEXT NOT NULL CHECK (state IN ('ready', 'draining', 'disabled')),
  backend TEXT NOT NULL DEFAULT 'd1' CHECK (backend IN ('d1', 'postgres')),
  binding_name TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE TABLE IF NOT EXISTS store_shard_assignments (
  assignment_id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(store_id) ON DELETE RESTRICT,
  shard_key TEXT NOT NULL REFERENCES data_shards(shard_key) ON DELETE RESTRICT,
  assigned_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  retired_at TEXT,
  CHECK (retired_at IS NULL OR retired_at > assigned_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS store_one_current_shard_idx
  ON store_shard_assignments (store_id) WHERE retired_at IS NULL;
CREATE INDEX IF NOT EXISTS shard_assignments_current_idx
  ON store_shard_assignments (shard_key, store_id) WHERE retired_at IS NULL;

CREATE TABLE IF NOT EXISTS payment_verifications (
  verification_id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(store_id) ON DELETE RESTRICT,
  verified_by_admin_id TEXT NOT NULL REFERENCES admin_accounts(admin_id) ON DELETE RESTRICT,
  verified_at TEXT NOT NULL,
  reference_ciphertext TEXT,
  encryption_key_version INTEGER CHECK (encryption_key_version IS NULL OR encryption_key_version > 0),
  idempotency_key TEXT NOT NULL UNIQUE CHECK (length(idempotency_key) BETWEEN 16 AND 128),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (reference_ciphertext IS NULL OR encryption_key_version IS NOT NULL),
  UNIQUE (verification_id, store_id)
);
CREATE INDEX IF NOT EXISTS payment_verifications_store_idx
  ON payment_verifications (store_id, verified_at DESC);

CREATE TABLE IF NOT EXISTS subscriptions (
  subscription_id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(store_id) ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK (status IN ('active', 'expired', 'cancelled')),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  payment_verification_id TEXT,
  activated_by_admin_id TEXT NOT NULL REFERENCES admin_accounts(admin_id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (ends_at > starts_at),
  FOREIGN KEY (payment_verification_id, store_id)
    REFERENCES payment_verifications(verification_id, store_id) ON DELETE RESTRICT,
  CHECK ((status = 'active' AND payment_verification_id IS NOT NULL)
      OR status IN ('expired', 'cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_one_active_per_store_idx
  ON subscriptions (store_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS subscriptions_end_idx
  ON subscriptions (status, ends_at);

-- Metadata-only audit trail. Do not place business payloads, secrets, or plaintext PII here.
CREATE TABLE IF NOT EXISTS platform_audit_events (
  event_id TEXT PRIMARY KEY,
  actor_admin_id TEXT NOT NULL REFERENCES admin_accounts(admin_id) ON DELETE RESTRICT,
  store_id TEXT REFERENCES stores(store_id) ON DELETE RESTRICT,
  action TEXT NOT NULL CHECK (action IN (
    'store.created', 'store.status_changed', 'payment.verified',
    'subscription.activated', 'subscription.expired', 'admin.session_revoked'
  )),
  request_id TEXT NOT NULL CHECK (length(request_id) BETWEEN 8 AND 128),
  metadata_json TEXT NOT NULL DEFAULT '{}'
    CHECK (length(metadata_json) <= 2048 AND json_valid(metadata_json)),
  occurred_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS platform_audit_store_time_idx
  ON platform_audit_events (store_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS platform_audit_retention_idx
  ON platform_audit_events (occurred_at);

-- Login throttling stores a keyed/hash-derived IP identifier only, never raw IP or secret input.
CREATE TABLE IF NOT EXISTS admin_login_attempts (
  ip_fingerprint TEXT PRIMARY KEY CHECK (length(ip_fingerprint) BETWEEN 32 AND 128),
  window_started_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  blocked_until INTEGER
);
CREATE INDEX IF NOT EXISTS admin_login_attempts_window_idx
  ON admin_login_attempts (window_started_at);

-- Persist the highest accepted TOTP time step so one code cannot open multiple sessions.
CREATE TABLE IF NOT EXISTS admin_totp_counters (
  admin_id TEXT PRIMARY KEY REFERENCES admin_accounts(admin_id) ON DELETE RESTRICT,
  last_used_step INTEGER NOT NULL CHECK (last_used_step >= 0),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Merchant sign-in credentials and privacy-preserving login throttling.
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

-- Model health is metadata only; credential material is never stored here.
CREATE TABLE IF NOT EXISTS ai_model_health (
  target_fingerprint TEXT PRIMARY KEY CHECK (length(target_fingerprint) = 43),
  provider TEXT NOT NULL CHECK (provider IN ('gemini', 'groq', 'openrouter', 'huggingface', 'workers_ai')),
  model TEXT NOT NULL CHECK (length(model) BETWEEN 1 AND 160),
  cooldown_until INTEGER NOT NULL,
  failure_class TEXT NOT NULL CHECK (failure_class IN ('credential', 'quota', 'temporary')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS ai_model_health_cooldown_idx ON ai_model_health (cooldown_until);
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('control-plane-0004');

-- Metadata-only daily cap; prompts and AI responses are never stored here.
CREATE TABLE IF NOT EXISTS merchant_ai_daily_usage (
  store_id TEXT NOT NULL REFERENCES stores(store_id) ON DELETE RESTRICT,
  usage_date TEXT NOT NULL CHECK (usage_date = date(usage_date) AND usage_date GLOB '????-??-??'),
  messages_used INTEGER NOT NULL DEFAULT 0 CHECK (typeof(messages_used) = 'integer' AND messages_used BETWEEN 0 AND 250),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (store_id, usage_date)
);
CREATE INDEX IF NOT EXISTS merchant_ai_daily_usage_retention_idx
  ON merchant_ai_daily_usage (usage_date);
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('control-plane-0005');
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('control-plane-0006');
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('control-plane-0007');
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('control-plane-0008');

CREATE TABLE IF NOT EXISTS d1_write_budget (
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
INSERT OR IGNORE INTO d1_write_budget (budget_id, status, route_threshold, pause_threshold, daily_limit)
VALUES ('account', 'unknown', 60000, 75000, 100000);
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('control-plane-0009');
