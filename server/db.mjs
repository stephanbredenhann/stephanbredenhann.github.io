import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { DATA } from './config.mjs';

export const db = new DatabaseSync(join(DATA, 'site.db'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;');

// Append only. Each entry runs once, in order; user_version remembers how far we got.
const MIGRATIONS = [`
CREATE TABLE posts (
  id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft',
  published_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
) STRICT;
CREATE TABLE revisions (
  id INTEGER PRIMARY KEY, post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, ts INTEGER NOT NULL,
  title TEXT NOT NULL, body TEXT NOT NULL
) STRICT;
CREATE INDEX revisions_post ON revisions(post_id, ts);
CREATE TABLE media (
  file TEXT PRIMARY KEY, name TEXT NOT NULL, width INTEGER, height INTEGER, bytes INTEGER NOT NULL, created_at INTEGER NOT NULL
) STRICT;
CREATE TABLE redirects (
  path TEXT PRIMARY KEY, target TEXT NOT NULL, hits INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
) STRICT;
CREATE TABLE logins (token TEXT PRIMARY KEY, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL) STRICT;
CREATE TABLE salts (day INTEGER PRIMARY KEY, salt TEXT NOT NULL) STRICT;

CREATE TABLE sessions (
  id INTEGER PRIMARY KEY, visitor TEXT NOT NULL, started INTEGER NOT NULL, last INTEGER NOT NULL,
  channel TEXT NOT NULL, referrer TEXT, source TEXT, medium TEXT, campaign TEXT,
  country TEXT, lang TEXT, device TEXT, browser TEXT, os TEXT, screen INTEGER, theme TEXT
) STRICT;
CREATE INDEX sessions_started ON sessions(started);
CREATE INDEX sessions_visitor ON sessions(visitor, last);
CREATE TABLE views (
  id TEXT PRIMARY KEY, session INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE, ts INTEGER NOT NULL,
  path TEXT NOT NULL, engaged INTEGER NOT NULL DEFAULT 0, scroll INTEGER NOT NULL DEFAULT 0,
  lcp REAL, cls REAL, inp REAL, fcp REAL, ttfb REAL
) STRICT;
CREATE INDEX views_session ON views(session, ts);
CREATE INDEX views_path ON views(path, ts);
CREATE TABLE reading (
  view TEXT NOT NULL REFERENCES views(id) ON DELETE CASCADE, section TEXT NOT NULL, ms INTEGER NOT NULL,
  PRIMARY KEY (view, section)
) STRICT, WITHOUT ROWID;
CREATE TABLE events (
  id INTEGER PRIMARY KEY, view TEXT NOT NULL REFERENCES views(id) ON DELETE CASCADE,
  session INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE, ts INTEGER NOT NULL, name TEXT NOT NULL, detail TEXT
) STRICT;
CREATE INDEX events_session ON events(session);
CREATE INDEX events_view ON events(view);
CREATE TABLE clicks (
  id INTEGER PRIMARY KEY, view TEXT NOT NULL REFERENCES views(id) ON DELETE CASCADE, section TEXT NOT NULL,
  x INTEGER NOT NULL, y INTEGER NOT NULL, label TEXT
) STRICT;
CREATE INDEX clicks_view ON clicks(view);
CREATE TABLE hits (
  id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, path TEXT NOT NULL, status INTEGER NOT NULL, ms REAL NOT NULL,
  bot TEXT, kind TEXT, referrer TEXT
) STRICT;
CREATE INDEX hits_ts ON hits(ts);
`];

const { user_version: done } = db.prepare('PRAGMA user_version').get();
for (let i = done; i < MIGRATIONS.length; i++) {
    db.exec(`BEGIN; ${MIGRATIONS[i]} PRAGMA user_version = ${i + 1}; COMMIT;`);
}

const cache = new Map();
const statement = (sql) => {
    let s = cache.get(sql);
    if (!s) cache.set(sql, (s = db.prepare(sql)));
    return s;
};
export const all = (sql, ...args) => statement(sql).all(...args);
export const get = (sql, ...args) => statement(sql).get(...args);
export const run = (sql, ...args) => statement(sql).run(...args);
export function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
        const out = fn();
        db.exec('COMMIT');
        return out;
    } catch (e) {
        db.exec('ROLLBACK');
        throw e;
    }
}
