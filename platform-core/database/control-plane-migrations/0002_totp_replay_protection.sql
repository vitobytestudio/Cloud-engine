-- Prevent TOTP time-step replay from opening multiple sessions.
CREATE TABLE IF NOT EXISTS admin_totp_counters (
  admin_id TEXT PRIMARY KEY REFERENCES admin_accounts(admin_id) ON DELETE RESTRICT,
  last_used_step INTEGER NOT NULL CHECK (last_used_step >= 0),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('control-plane-0002');
