CREATE TABLE IF NOT EXISTS calendar_accounts (
  uid TEXT PRIMARY KEY,
  state TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 0,
  lease TEXT,
  until_ms INTEGER NOT NULL DEFAULT 0,
  next_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS calendar_due ON calendar_accounts(active,next_ms);
CREATE TABLE IF NOT EXISTS calendar_sessions (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  session TEXT NOT NULL,
  expires INTEGER NOT NULL,
  verifier TEXT,
  extra INTEGER NOT NULL,
  identity TEXT
);
CREATE INDEX IF NOT EXISTS calendar_expires ON calendar_sessions(expires);
