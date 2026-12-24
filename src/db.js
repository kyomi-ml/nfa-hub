import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './env.js';
import { decryptBackup } from './backupcrypto.js';

fs.mkdirSync(config.dataDir, { recursive: true });
const dbFile = path.join(config.dataDir, 'nfa-hub.sqlite');
// Восстановление из бэкапа применяется до открытия базы (запрос пишет админка при выключении).
const restoreRequest = path.join(config.dataDir, 'restore.json');
if (fs.existsSync(restoreRequest)) {
  try {
    const j = JSON.parse(fs.readFileSync(restoreRequest, 'utf8'));
    const name = path.basename(String(j?.name || ''));
    const src = path.join(config.dataDir, 'backups', name);
    if (/^[\w.-]+\.sqlite(?:\.enc)?$/.test(name) && fs.existsSync(src)) {
      let probeSrc = src;
      let tmp = null;
      if (name.endsWith('.enc')) {
        tmp = path.join(config.dataDir, 'restore-tmp.sqlite');
        fs.writeFileSync(tmp, decryptBackup(fs.readFileSync(src)));
        probeSrc = tmp;
      }
      try {
        const probe = new DatabaseSync(probeSrc, { readOnly: true });
        let ok = false;
        try {
          const row = probe.prepare('PRAGMA quick_check').get();
          ok = row && Object.values(row)[0] === 'ok';
        } finally {
          probe.close();
        }
        if (!ok) throw new Error('quick_check failed');
        fs.copyFileSync(probeSrc, dbFile);
      } finally {
        if (tmp) {
          try {
            fs.rmSync(tmp, { force: true });
          } catch {
            /* ignore */
          }
        }
      }
      for (const ext of ['-wal', '-shm']) {
        try {
          fs.rmSync(dbFile + ext, { force: true });
        } catch {
          /* ignore */
        }
      }
      fs.writeFileSync(path.join(config.dataDir, 'last-restore.json'), JSON.stringify({ name, restoredAt: Date.now() }));
    }
  } catch (e) {
    console.error('[restore] ' + (e?.message || e));
  } finally {
    try {
      fs.rmSync(restoreRequest, { force: true });
    } catch {
      /* ignore */
    }
  }
}
export const db = new DatabaseSync(dbFile);
db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT DEFAULT 'Локальный профиль',
  tz TEXT DEFAULT 'Europe/Moscow',
  onboarded INTEGER DEFAULT 0,
  is_admin INTEGER DEFAULT 1,
  active_preset_id INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS presets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  filters TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS nfa_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  token TEXT UNIQUE NOT NULL,
  site_username TEXT DEFAULT '',
  site_email TEXT DEFAULT '',
  balance REAL DEFAULT 0,
  priority INTEGER DEFAULT 100,
  added_at INTEGER NOT NULL,
  last_check_at INTEGER,
  token_invalid INTEGER DEFAULT 0,
  last_error TEXT DEFAULT '',
  bonus_day TEXT,
  bonus_status TEXT,
  bonus_at INTEGER,
  bonus_streak INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS catalog (
  id INTEGER PRIMARY KEY,
  raw TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  country TEXT,
  steam_guard TEXT,
  detail_at INTEGER
);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS user_matches (
  user_id INTEGER NOT NULL,
  account_id INTEGER NOT NULL,
  matched_at INTEGER NOT NULL,
  notified_at INTEGER,
  PRIMARY KEY (user_id, account_id)
);
CREATE TABLE IF NOT EXISTS detail_queue (
  account_id INTEGER PRIMARY KEY,
  priority INTEGER DEFAULT 0,
  added_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  nfa_account_id INTEGER NOT NULL,
  order_id TEXT NOT NULL,
  status TEXT,
  total REAL,
  created_at INTEGER,
  updated_at INTEGER,
  raw TEXT,
  UNIQUE(nfa_account_id, order_id)
);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  nfa_account_id INTEGER,
  order_id TEXT,
  item_id TEXT,
  account_id INTEGER,
  persona TEXT,
  price REAL,
  status TEXT,
  live_status TEXT,
  checked_at INTEGER,
  login TEXT,
  password TEXT,
  account_key TEXT,
  refunded_at TEXT,
  raw TEXT,
  UNIQUE(nfa_account_id, item_id)
);
CREATE TABLE IF NOT EXISTS refund_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  nfa_account_id INTEGER,
  order_id TEXT,
  item_id TEXT,
  status TEXT,
  created_at INTEGER,
  updated_at INTEGER,
  error TEXT
);
CREATE TABLE IF NOT EXISTS bonus_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  nfa_account_id INTEGER,
  amount REAL,
  ok INTEGER,
  message TEXT,
  ts INTEGER
);
`);

db.exec(`
CREATE TABLE IF NOT EXISTS price_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL,
  ts INTEGER NOT NULL,
  price REAL,
  usd REAL,
  rubPerUsd REAL
);
CREATE INDEX IF NOT EXISTS idx_ph_account_ts ON price_history(account_id, ts);
CREATE TABLE IF NOT EXISTS watchlist (
  account_id INTEGER PRIMARY KEY,
  target_price REAL,
  note TEXT DEFAULT '',
  last_price REAL,
  last_balance REAL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER
);
CREATE TABLE IF NOT EXISTS marks (
  account_id INTEGER PRIMARY KEY,
  state TEXT NOT NULL,
  updated_at INTEGER
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  title TEXT,
  body TEXT,
  data TEXT,
  created_at INTEGER NOT NULL,
  read_at INTEGER
);
`);

db.exec(`CREATE TABLE IF NOT EXISTS order_attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_item_id INTEGER NOT NULL,
  name TEXT,
  mime TEXT,
  data BLOB NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_oa_item ON order_attachments(order_item_id);
`);

export function getMeta(key, fallback = null) {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key);
  return row ? row.value : fallback;
}
export function setMeta(key, value) {
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
}
export function tx(fn) {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
// Заполняем недостающие колонки при обновлении старой БД.
function ensureColumn(table, col, def) {
  const cols = db
    .prepare(`PRAGMA table_info(${table})`)
    .all()
    .map((r) => r.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
ensureColumn('catalog', 'country', 'TEXT');
ensureColumn('catalog', 'steam_guard', 'TEXT');
ensureColumn('catalog', 'detail_at', 'INTEGER');
ensureColumn('users', 'active_preset_id', 'INTEGER');
ensureColumn('order_items', 'dead_notified_at', 'INTEGER');
ensureColumn('catalog', 'added_at', 'INTEGER');
ensureColumn('order_items', 'warranty_at', 'INTEGER');
ensureColumn('order_items', 'note', 'TEXT');
ensureColumn('order_items', 'warranty_notified_at', 'INTEGER');

// Версия схемы. Все изменения схемы идемпотентны (CREATE IF NOT EXISTS + ensureColumn);
// user_version фиксирует формат для будущих миграций и проверок совместимости.
const SCHEMA_VERSION = 2;
const uv = Number(db.prepare('PRAGMA user_version').get().user_version) || 0;
if (uv < SCHEMA_VERSION) db.exec('PRAGMA user_version = ' + SCHEMA_VERSION);
