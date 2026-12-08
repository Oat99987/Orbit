import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

export const DDL = `
CREATE TABLE IF NOT EXISTS guilds (
  id TEXT PRIMARY KEY,
  name TEXT,
  data TEXT NOT NULL,
  hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS cases (
  guild_id TEXT NOT NULL,
  id TEXT NOT NULL,
  user_id TEXT,
  moderator_id TEXT,
  action TEXT,
  reason TEXT,
  created_at INTEGER,
  expires_at INTEGER,
  active INTEGER DEFAULT 1,
  data TEXT,
  PRIMARY KEY (guild_id, id)
);
CREATE INDEX IF NOT EXISTS idx_cases_user ON cases (guild_id, user_id);

CREATE TABLE IF NOT EXISTS users (
  guild_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  xp INTEGER DEFAULT 0,
  level INTEGER DEFAULT 0,
  balance INTEGER DEFAULT 0,
  birthday TEXT,
  data TEXT,
  PRIMARY KEY (guild_id, user_id)
);

CREATE TABLE IF NOT EXISTS reminders (
  guild_id TEXT NOT NULL,
  id TEXT NOT NULL,
  user_id TEXT,
  channel_id TEXT,
  message TEXT,
  run_at INTEGER,
  dm INTEGER DEFAULT 1,
  status TEXT DEFAULT 'pending',
  data TEXT,
  PRIMARY KEY (guild_id, id)
);
CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders (run_at, status);

CREATE TABLE IF NOT EXISTS jobs (
  guild_id TEXT NOT NULL,
  id TEXT NOT NULL,
  type TEXT,
  status TEXT DEFAULT 'pending',
  run_at INTEGER,
  cron TEXT,
  payload TEXT,
  last_run INTEGER,
  last_error TEXT,
  data TEXT,
  PRIMARY KEY (guild_id, id)
);
CREATE INDEX IF NOT EXISTS idx_jobs_due ON jobs (run_at, status);

CREATE TABLE IF NOT EXISTS tickets (
  guild_id TEXT NOT NULL,
  id TEXT NOT NULL,
  channel_id TEXT,
  user_id TEXT,
  status TEXT,
  claimed_by TEXT,
  created_at INTEGER,
  closed_at INTEGER,
  data TEXT,
  PRIMARY KEY (guild_id, id)
);

CREATE TABLE IF NOT EXISTS backups (
  guild_id TEXT NOT NULL,
  id TEXT NOT NULL,
  file TEXT,
  kind TEXT,
  size INTEGER,
  created_at INTEGER,
  created_by TEXT,
  data TEXT,
  PRIMARY KEY (guild_id, id)
);

CREATE TABLE IF NOT EXISTS stats_daily (
  guild_id TEXT NOT NULL,
  day TEXT NOT NULL,
  messages INTEGER DEFAULT 0,
  joins INTEGER DEFAULT 0,
  leaves INTEGER DEFAULT 0,
  voice_minutes INTEGER DEFAULT 0,
  active_users INTEGER DEFAULT 0,
  PRIMARY KEY (guild_id, day)
);

CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT,
  type TEXT NOT NULL,
  detail TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_guild ON audit (guild_id, created_at);

CREATE TABLE IF NOT EXISTS integrity (
  guild_id TEXT PRIMARY KEY,
  checked_at INTEGER,
  status TEXT,
  detail TEXT
);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);
`;

export function openDatabase(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('busy_timeout = 5000');
  db.exec(DDL);
  return db;
}
