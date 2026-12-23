ALTER TABLE stores ADD COLUMN theme TEXT NOT NULL DEFAULT 'orange'
  CHECK (theme IN ('orange', 'green'));
INSERT OR IGNORE INTO schema_migrations (version) VALUES ('control-plane-0006');
