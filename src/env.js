import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWin = process.platform === 'win32';
const roamingBase = isWin ? process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming') : path.join(os.homedir(), '.config');
const localBase = isWin ? process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local') : path.join(os.homedir(), '.local', 'share');
export const CONFIG_DIR = process.env.NFA_CONFIG_DIR ? path.resolve(process.env.NFA_CONFIG_DIR) : path.join(roamingBase, 'NFAHub');
export const CONFIG_FILE = path.join(CONFIG_DIR, '.env');
const legacyFile = path.join(ROOT, '.env');
const exampleFile = path.join(ROOT, '.env.example');
// Пользовательские настройки живут в AppData, а не в папке с программой. Старый .env переносим автоматически.
try {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  if (!fs.existsSync(CONFIG_FILE)) {
    if (fs.existsSync(legacyFile)) fs.copyFileSync(legacyFile, CONFIG_FILE);
    else if (fs.existsSync(exampleFile)) fs.copyFileSync(exampleFile, CONFIG_FILE);
  }
} catch {
  /* read-only конфиг — просто читаем существующий файл ниже */
}
const envFile = fs.existsSync(CONFIG_FILE) ? CONFIG_FILE : legacyFile;
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let value = m[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}

const num = (name, fallback) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};
const port = num('PORT', 3000);
const host = process.env.HOST || '127.0.0.1';
const publicUrl = (process.env.PUBLIC_URL || `http://127.0.0.1:${port}`).replace(/\/+$/, '');
const defaultDataDir = isWin ? path.join(localBase, 'NFAHub', 'data') : path.join(ROOT, 'data');
const dataDir = process.env.DATA_DIR ? path.resolve(ROOT, process.env.DATA_DIR) : defaultDataDir;
export const config = {
  root: ROOT,
  dataDir,
  configDir: CONFIG_DIR,
  configFile: CONFIG_FILE,
  port,
  host,
  baseUrl: (process.env.NFA_BASE_URL || 'https://nfaaccounts.com').replace(/\/+$/, ''),
  publicUrl,
  fullScanIntervalMin: num('FULL_SCAN_INTERVAL_MIN', 10),
  pollIntervalMs: num('POLL_INTERVAL_MS', 5000),
  ratePerMin: num('RATE_LIMIT_PER_MIN', 80),
  defaultTz: process.env.DEFAULT_TZ || 'Europe/Moscow',
  bonusIntervalMin: num('BONUS_INTERVAL_MIN', 30),
  orderIntervalMin: num('ORDER_CHECK_INTERVAL_MIN', 30),
  detailPerMin: num('DETAIL_PER_MIN', 20),
  staticDir: path.join(ROOT, 'web', 'dist'),
  isProd: process.env.NODE_ENV === 'production',
  openBrowser: process.env.OPEN_BROWSER !== '0',
  autoStopOnTabClose: process.env.AUTO_STOP_ON_TAB_CLOSE !== '0',
  autoStopGraceMs: num('AUTO_STOP_GRACE_MS', 8000),
  allowLan: process.env.NFA_ALLOW_LAN === '1',
};

export function validTz(tz) {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}
export function dayInTz(ms, tz = config.defaultTz) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}
export function nowMs() {
  return Date.now();
}
