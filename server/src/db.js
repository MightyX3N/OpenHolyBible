import fs from 'node:fs';
import path from 'node:path';
import { openDatabase } from './sqlite.js';

export const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const db = await openDatabase(path.join(DATA_DIR, 'openholybible.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

const MIGRATIONS = [
  `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    email TEXT,
    password_hash TEXT,
    pin_hash TEXT,
    role TEXT NOT NULL DEFAULT 'reader',
    status TEXT NOT NULL DEFAULT 'active',
    parent_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    is_child INTEGER NOT NULL DEFAULT 0,
    avatar_color TEXT NOT NULL DEFAULT '#7A2E24',
    language TEXT NOT NULL DEFAULT 'en',
    created_at INTEGER NOT NULL,
    last_active INTEGER
  );

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE invites (
    code TEXT PRIMARY KEY,
    role TEXT NOT NULL DEFAULT 'reader',
    uses_left INTEGER,
    expires_at INTEGER,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE groups (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    builtin INTEGER NOT NULL DEFAULT 0,
    buyable INTEGER NOT NULL DEFAULT 0,
    curated_only INTEGER NOT NULL DEFAULT 0,
    ai_style TEXT NOT NULL DEFAULT 'normal',
    limits TEXT NOT NULL DEFAULT '{}',
    features TEXT NOT NULL DEFAULT '{}',
    access_link TEXT NOT NULL DEFAULT '',
    priority INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE user_groups (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, group_id)
  );

  CREATE TABLE translations (
    id TEXT PRIMARY KEY,
    source TEXT NOT NULL,
    source_id TEXT,
    name TEXT NOT NULL,
    short_name TEXT NOT NULL,
    language TEXT NOT NULL,
    language_name TEXT NOT NULL DEFAULT '',
    direction TEXT NOT NULL DEFAULT 'ltr',
    license TEXT NOT NULL DEFAULT '{}',
    license_url TEXT,
    license_notice TEXT,
    status TEXT NOT NULL DEFAULT 'ready',
    error TEXT,
    owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    visibility TEXT NOT NULL DEFAULT 'server',
    ai_check TEXT,
    ai_check_note TEXT,
    rights_confirmed INTEGER NOT NULL DEFAULT 0,
    coverage TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE translation_groups (
    translation_id TEXT NOT NULL REFERENCES translations(id) ON DELETE CASCADE,
    group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    PRIMARY KEY (translation_id, group_id)
  );

  CREATE TABLE books (
    translation_id TEXT NOT NULL REFERENCES translations(id) ON DELETE CASCADE,
    book_id TEXT NOT NULL,
    name TEXT NOT NULL,
    ord INTEGER NOT NULL,
    chapters INTEGER NOT NULL,
    PRIMARY KEY (translation_id, book_id)
  );

  CREATE TABLE verses (
    translation_id TEXT NOT NULL REFERENCES translations(id) ON DELETE CASCADE,
    book_id TEXT NOT NULL,
    chapter INTEGER NOT NULL,
    verse INTEGER NOT NULL,
    text TEXT NOT NULL,
    heading TEXT,
    para INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (translation_id, book_id, chapter, verse)
  ) WITHOUT ROWID;

  CREATE TABLE progress (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    translation_id TEXT,
    book_id TEXT,
    chapter INTEGER,
    verse INTEGER,
    updated_at INTEGER
  );

  CREATE TABLE bookmarks (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    translation_id TEXT NOT NULL,
    book_id TEXT NOT NULL,
    chapter INTEGER NOT NULL,
    verse INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE user_settings (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, json TEXT NOT NULL DEFAULT '{}');

  CREATE TABLE usage (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    ai_questions INTEGER NOT NULL DEFAULT 0,
    voice_seconds REAL NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, day)
  );

  CREATE TABLE api_keys (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    prefix TEXT NOT NULL,
    scopes TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL,
    last_used INTEGER
  );

  CREATE TABLE webhooks (
    id INTEGER PRIMARY KEY,
    url TEXT NOT NULL,
    events TEXT NOT NULL DEFAULT '[]',
    secret TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE webhook_deliveries (
    id INTEGER PRIMARY KEY,
    webhook_id INTEGER NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
    event TEXT NOT NULL,
    payload TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    response_code INTEGER,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE audio_cache (
    key TEXT PRIMARY KEY,
    translation_id TEXT NOT NULL,
    voice TEXT NOT NULL,
    book_id TEXT NOT NULL,
    chapter INTEGER NOT NULL,
    verse INTEGER NOT NULL,
    file TEXT NOT NULL,
    bytes INTEGER NOT NULL,
    seconds REAL NOT NULL DEFAULT 0,
    keep INTEGER NOT NULL DEFAULT 0,
    last_played INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX audio_cache_lru ON audio_cache(keep, last_played);

  CREATE TABLE audio_jobs (
    id INTEGER PRIMARY KEY,
    translation_id TEXT NOT NULL,
    voice TEXT NOT NULL,
    scope TEXT NOT NULL,
    keep INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'queued',
    done INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL DEFAULT 0,
    current TEXT,
    error TEXT,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE recordings_downloaded (
    recording_id TEXT NOT NULL,
    book_id TEXT NOT NULL,
    chapter INTEGER NOT NULL,
    file TEXT NOT NULL,
    bytes INTEGER NOT NULL,
    PRIMARY KEY (recording_id, book_id, chapter)
  );

  CREATE TABLE api_cache (key TEXT PRIMARY KEY, body TEXT NOT NULL, fetched_at INTEGER NOT NULL);
  `,
  `ALTER TABLE bookmarks ADD COLUMN color TEXT;`,
  `ALTER TABLE translations ADD COLUMN kind TEXT NOT NULL DEFAULT 'bible';`,
  `ALTER TABLE translations ADD COLUMN split_version INTEGER NOT NULL DEFAULT 0;`,
  `CREATE TABLE chapter_docs (
    translation_id TEXT NOT NULL, book_id TEXT NOT NULL, chapter INTEGER NOT NULL,
    title TEXT, level INTEGER NOT NULL DEFAULT 0,
    blocks TEXT NOT NULL, notes TEXT, timings TEXT,
    PRIMARY KEY (translation_id, book_id, chapter)) WITHOUT ROWID;
   ALTER TABLE translations ADD COLUMN content_version INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE translations ADD COLUMN author TEXT;
   ALTER TABLE translations ADD COLUMN cover TEXT;
   ALTER TABLE translations ADD COLUMN format TEXT;`,
  // which shelf of the library a book stands on: 'bibles' or 'books' (empty: from its kind)
  `ALTER TABLE translations ADD COLUMN shelf TEXT;`,
  // where each reader is in each Bible or book (progress keeps only the last place overall)
  `CREATE TABLE reading_places (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, translation_id TEXT NOT NULL,
    book_id TEXT NOT NULL, chapter INTEGER NOT NULL, verse INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, translation_id)) WITHOUT ROWID;
   INSERT OR IGNORE INTO reading_places SELECT user_id, translation_id, book_id, chapter, verse, updated_at FROM progress;`,
  // an account holds profiles: profiles have parent_id = the account; kids are looked after by one of its profiles.
  // A session belongs to the account that logged in and shows one of its profiles; "choose" = ask who is reading.
  `ALTER TABLE users ADD COLUMN managed_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
   ALTER TABLE sessions ADD COLUMN account_id INTEGER REFERENCES users(id) ON DELETE CASCADE;
   ALTER TABLE sessions ADD COLUMN choose INTEGER NOT NULL DEFAULT 0;
   UPDATE users SET managed_by = parent_id WHERE is_child = 1;`,
  // syncing with the apps: when a bookmark last changed, and which were removed
  `ALTER TABLE bookmarks ADD COLUMN updated_at INTEGER;
   UPDATE bookmarks SET updated_at = created_at;
   CREATE TABLE bookmark_removed (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, translation_id TEXT NOT NULL,
     book_id TEXT NOT NULL, chapter INTEGER NOT NULL, verse INTEGER NOT NULL, at INTEGER NOT NULL,
     PRIMARY KEY (user_id, translation_id, book_id, chapter, verse)) WITHOUT ROWID;
   ALTER TABLE user_settings ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;`,
  // AI explanations are kept: the same question about the same verses in the same language is answered from here
  `CREATE TABLE ai_answers (key TEXT PRIMARY KEY, body TEXT NOT NULL, at INTEGER NOT NULL);`,
  // the book's ISBN and what Open Library knows about it
  `ALTER TABLE translations ADD COLUMN isbn TEXT;
   ALTER TABLE translations ADD COLUMN publisher TEXT;
   ALTER TABLE translations ADD COLUMN published TEXT;
   ALTER TABLE translations ADD COLUMN isbn_info TEXT;`,
];

db.exec('CREATE TABLE IF NOT EXISTS _migrations (n INTEGER PRIMARY KEY)');
const done = new Set(db.prepare('SELECT n FROM _migrations').all().map((r) => r.n));
MIGRATIONS.forEach((sql, i) => {
  if (done.has(i)) return;
  db.transaction(() => {
    db.exec(sql);
    db.prepare('INSERT INTO _migrations (n) VALUES (?)').run(i);
  })();
});

export const now = () => Date.now();

export function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? JSON.parse(row.value) : fallback;
}

export function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
}

export function json(s, fallback) {
  try { return JSON.parse(s); } catch { return fallback; }
}
