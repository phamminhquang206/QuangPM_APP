CREATE TABLE IF NOT EXISTS devices (
  endpoint TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  subscription TEXT NOT NULL,
  cursor_ms INTEGER NOT NULL,
  retry_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS devices_user ON devices(uid);
CREATE TABLE IF NOT EXISTS schedules (
  uid TEXT PRIMARY KEY,
  revision TEXT NOT NULL,
  tasks TEXT NOT NULL
);
