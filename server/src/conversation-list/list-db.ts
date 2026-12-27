import { chmodSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const SCHEMA_VERSION = '1';

const SCHEMA = `
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE macs (
  mac TEXT PRIMARY KEY, label TEXT,
  last_good TEXT, last_try TEXT, why_failed TEXT, newest TEXT
);
-- What was read from each file, so a second run reads only what changed. A file that has gone stays, marked gone.
CREATE TABLE files (
  host TEXT NOT NULL, place TEXT NOT NULL, rel TEXT NOT NULL,
  size INTEGER NOT NULL, mtime_ms REAL NOT NULL, gone INTEGER NOT NULL DEFAULT 0,
  seen TEXT NOT NULL, facts TEXT,
  PRIMARY KEY (host, place, rel)
) WITHOUT ROWID;
CREATE TABLE conversations (
  mac TEXT NOT NULL, session_id TEXT NOT NULL,
  project_dir TEXT, project TEXT,
  name TEXT, name_source TEXT,
  started TEXT NOT NULL, last_active TEXT NOT NULL,
  first_day TEXT NOT NULL, last_day TEXT NOT NULL, days_active INTEGER NOT NULL,
  kind TEXT NOT NULL, files INTEGER NOT NULL, bytes INTEGER NOT NULL,
  places TEXT NOT NULL,
  PRIMARY KEY (mac, session_id)
) WITHOUT ROWID;
CREATE TABLE conversation_days (
  mac TEXT NOT NULL, session_id TEXT NOT NULL, day TEXT NOT NULL,
  PRIMARY KEY (mac, session_id, day)
) WITHOUT ROWID;
CREATE INDEX conversation_days_by_day ON conversation_days (day, mac);
CREATE INDEX conversations_by_last ON conversations (last_active);
`;

/** A new, empty list file beside the old one. Folder 700, file 600. */
export function createListFile(path: string): DatabaseSync {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  chmodSync(dirname(path), 0o700);
  rmSync(path, { force: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = DELETE');
  db.exec(SCHEMA);
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run('schema', SCHEMA_VERSION);
  chmodSync(path, 0o600);
  return db;
}

/** The finished new file takes the old one's place in one step; a run that stops before this leaves the old list whole. */
export function swapIn(newPath: string, path: string): void {
  chmodSync(newPath, 0o600);
  renameSync(newPath, path);
}

export function openForRefresh(path: string): DatabaseSync | null {
  return existsSync(path) ? new DatabaseSync(path, { readOnly: true }) : null;
}

/** The server's own door: it can look and never change. */
export function openReadOnly(path: string): DatabaseSync | null {
  if (!existsSync(path)) return null;
  const db = new DatabaseSync(path, { readOnly: true });
  db.exec('PRAGMA query_only = ON');
  return db;
}
