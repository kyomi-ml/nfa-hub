#!/usr/bin/env node
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { encryptBackup } from './backupcrypto.js';
import { db, getMeta, setMeta } from './db.js';
import { config, validTz, dayInTz } from './env.js';
import { loadRates, getRates, initRatesFromDb } from './rates.js';
import * as core from './core.js';
import { normalizeFilters, DEFAULT_FILTERS, derive, sortMatches, viewAccount } from './filters.js';
import { adminOverview } from './admin.js';
import { runtime, logLine } from './runtime.js';
import { onEvent, emitEvent } from './events.js';
import { checkSavedSearchAlerts } from './searchalerts.js';
const APP_VERSION = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(config.root, 'package.json'), 'utf8')).version || '0';
  } catch {
    return '0';
  }
})();
function parseSemver(v) {
  const m = String(v || '')
    .replace(/^v/, '')
    .match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/);
  if (!m) return null;
  return { nums: [+m[1], +m[2], +m[3]], pre: m[4] ? m[4].split('.') : [] };
}
function semverNewer(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return false;
  for (let i = 0; i < 3; i += 1) {
    if (pa.nums[i] !== pb.nums[i]) return pa.nums[i] > pb.nums[i];
  }
  if (!pa.pre.length && !pb.pre.length) return false;
  if (!pa.pre.length) return true;
  if (!pb.pre.length) return false;
  for (let i = 0; i < Math.max(pa.pre.length, pb.pre.length); i += 1) {
    const x = pa.pre[i],
      y = pb.pre[i];
    if (x === undefined) return false;
    if (y === undefined) return true;
    const nx = /^\d+$/.test(x),
      ny = /^\d+$/.test(y);
    if (nx && ny) {
      if (+x !== +y) return +x > +y;
    } else if (nx !== ny) return ny;
    else if (x !== y) return x > y;
  }
  return false;
}
async function checkForUpdates() {
  const repo = String(process.env.NFA_UPDATE_REPO || 'kyomi-ml/nfa-hub').trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return { ok: false, error: 'not_configured', message: 'Укажи NFA_UPDATE_REPO=owner/repo в .env' };
  try {
    const r = await fetch('https://api.github.com/repos/' + repo + '/releases/latest', {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'nfa-hub/' + APP_VERSION },
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) return { ok: false, error: 'http_' + r.status, message: 'GitHub ответил HTTP ' + r.status };
    const j = await r.json();
    const latest = String(j.tag_name || '').replace(/^v/, '');
    return {
      ok: true,
      current: APP_VERSION,
      latest,
      hasUpdate: semverNewer(latest, APP_VERSION),
      url: j.html_url || null,
      notes: String(j.body || '').slice(0, 1200),
      assets: (Array.isArray(j.assets) ? j.assets : []).map((a) => ({
        name: String(a.name || ''),
        url: String(a.browser_download_url || ''),
        size: Number(a.size) || 0,
      })),
    };
  } catch (e) {
    return { ok: false, error: 'network', message: e.message || 'Нет связи с GitHub' };
  }
}
import { addNotification, listNotifications, listRecentNotifications, notificationsUnread, markNotificationsRead } from './notifications.js';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function localUser() {
  let u = db.prepare('SELECT * FROM users WHERE id = 1').get();
  if (!u) {
    const now = Date.now();
    db.prepare('INSERT INTO users (id, username, tz, onboarded, is_admin, created_at) VALUES (1, ?, ?, 0, 1, ?)').run(
      'Локальный профиль',
      config.defaultTz,
      now
    );
    u = db.prepare('SELECT * FROM users WHERE id = 1').get();
    core.ensureDefaultPreset(1);
    logLine('[локально] создан локальный профиль');
  }
  if (!u.is_admin) {
    db.prepare('UPDATE users SET is_admin = 1 WHERE id = 1').run();
    u.is_admin = 1;
  }
  return u;
}
function isAdmin(user) {
  return Boolean(user && user.is_admin);
}
function userPublic(user) {
  return {
    id: user.id,
    username: 'Локальный профиль',
    tz: user.tz || config.defaultTz,
    onboarded: Boolean(user.onboarded),
    isAdmin: true,
    createdAt: user.created_at,
  };
}
function fail(res, status, error, message) {
  sendJson(res, status, { error, message: message || error });
}

async function readBody(req, limit = 2_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('Тело запроса слишком большое'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Некорректный JSON'));
      }
    });
    req.on('error', reject);
  });
}

async function sendJson(res, status, obj) {
  if (res.writableEnded) return;
  const body = Buffer.from(JSON.stringify(obj));
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}

function requireUser(req, res) {
  return localUser();
}
function requireAdmin(req, res) {
  return localUser();
}

// ---------- SSE (мгновенное обновление веб-панели после действий воркера) ----------
const sseClients = new Set();
onEvent((type, data) => {
  const frame = 'event: refresh\ndata: ' + JSON.stringify({ type, userId: data?.userId ?? null }) + '\n\n';
  for (const c of sseClients) {
    if (data?.userId && data.userId !== c.userId && !c.isAdmin) continue;
    try {
      c.res.write(frame);
    } catch {
      sseClients.delete(c);
    }
  }
});
setInterval(() => {
  for (const c of sseClients) {
    try {
      c.res.write(': ping\n\n');
    } catch {
      sseClients.delete(c);
    }
  }
}, 20_000).unref?.();

let sseIdleTimer = null;
let sawSse = false;
let shuttingDown = false;
function initiateShutdown(reason = 'api') {
  if (shuttingDown) return;
  shuttingDown = true;
  try {
    fs.writeFileSync(path.join(config.root, '.stop'), '1');
  } catch {
    /* ignore */
  }
  logLine('[shutdown] ' + reason);
  setTimeout(() => {
    try {
      server.close();
    } catch {
      /* ignore */
    }
    process.exit(0);
  }, 200);
}
function armSseIdleShutdown() {
  if (!config.autoStopOnTabClose) return;
  if (sseIdleTimer) clearTimeout(sseIdleTimer);
  sseIdleTimer = setTimeout(() => {
    sseIdleTimer = null;
    if (sawSse && sseClients.size === 0) {
      logLine('[auto] Все вкладки закрыты — останавливаю сервер.');
      initiateShutdown('last-tab-closed');
    }
  }, config.autoStopGraceMs);
  sseIdleTimer.unref?.();
}

function countNewSince(ms) {
  return db.prepare('SELECT COUNT(*) AS n FROM catalog WHERE added_at > 0 AND added_at >= ?').get(Date.now() - ms).n;
}
function countNewToday(tz = config.defaultTz) {
  const now = Date.now();
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(
      new Date(now)
    );
    const get = (type) => Number(parts.find((p) => p.type === type)?.value) || 0;
    const since = now - ((get('hour') % 24) * 3600 + get('minute') * 60 + get('second')) * 1000;
    return db.prepare('SELECT COUNT(*) AS n FROM catalog WHERE added_at > 0 AND added_at >= ?').get(since).n;
  } catch {
    return countNewSince(24 * 60 * 60_000);
  }
}

// Небольшие настройки интерфейса хранятся на сервере, чтобы окно --app и вкладка браузера видели одно и то же.
function readUiPrefs() {
  try {
    const p = JSON.parse(getMeta('ui_prefs', '{}'));
    return p && typeof p === 'object' ? p : {};
  } catch {
    return {};
  }
}
function saveUiPrefs(patch) {
  const next = { ...readUiPrefs() };
  if (patch.lang === 'ru' || patch.lang === 'en') next.lang = patch.lang;
  if (typeof patch.quietHours === 'boolean') next.quietHours = patch.quietHours;
  if (Number.isFinite(Number(patch.snoozeUntil))) next.snoozeUntil = Math.max(0, Math.floor(Number(patch.snoozeUntil)));
  if (Number.isFinite(Number(patch.lastVisit))) next.lastVisit = Math.max(0, Math.floor(Number(patch.lastVisit)));
  if (Array.isArray(patch.savedSearches)) {
    next.savedSearches = patch.savedSearches.slice(0, 20).map((s) => ({
      label: String(s?.label ?? '').slice(0, 200),
      q: String(s?.q ?? '').slice(0, 200),
      sort: String(s?.sort ?? 'value').slice(0, 30),
    }));
  }
  setMeta('ui_prefs', JSON.stringify(next));
  return next;
}
function detailStats() {
  const total = core.catalogCount();
  const known = db.prepare('SELECT COUNT(*) AS n FROM catalog WHERE detail_at IS NOT NULL').get().n;
  const queued = db.prepare('SELECT COUNT(*) AS n FROM detail_queue').get().n;
  return { total, known, queued };
}
function healthPayload(tz = config.defaultTz) {
  const d = detailStats();
  return {
    paused: runtime.paused,
    scanning: Boolean(runtime.scanning),
    scanStartedAt: runtime.scanStartedAt || null,
    scanLog: runtime.logs.slice(-1)[0] || '',
    errorStreak: runtime.errorStreak || 0,
    lastError: runtime.lastError || '',
    lastErrorAt: runtime.lastErrorAt || null,
    lastSuccessAt: runtime.lastSuccessAt || null,
    lastPollAt: runtime.lastPollAt || null,
    lastPollAdded: runtime.lastPollAdded || 0,
    details: d,
    new5m: countNewSince(5 * 60_000),
    newHour: countNewSince(60 * 60_000),
    newToday: countNewToday(tz),
  };
}

// ---------- пользовательские API ----------
function statePayload(user) {
  const userRow = core.getUserById(user.id);
  let presets = core.listPresets(user.id);
  if (!presets.length) {
    core.ensureDefaultPreset(user.id);
    presets = core.listPresets(user.id);
  }
  const mapped = presets.map((p) => ({ id: p.id, name: p.name, filters: normalizeFilters(JSON.parse(p.filters)), active: p.id === userRow.active_preset_id }));
  const tz = userRow.tz || config.defaultTz;
  const matchCount = core.computeMatches(userRow).length;
  return {
    user: userPublic(userRow),
    presets: mapped,
    activePresetId: userRow.active_preset_id || null,
    counts: { catalog: core.catalogCount(), matches: matchCount, accounts: core.listNfaAccounts(user.id).length },
    marks: core.listMarks(),
    health: healthPayload(tz),
    notificationsUnread: notificationsUnread(),
    digest: {
      newToday: countNewToday(tz),
      newHour: countNewSince(3600_000),
      new5m: countNewSince(300_000),
      matches: matchCount,
      orders: db.prepare('SELECT COUNT(*) AS n FROM orders WHERE user_id = ?').get(user.id).n,
      dead: db.prepare("SELECT COUNT(*) AS n FROM order_items WHERE user_id = ? AND live_status = 'dead'").get(user.id).n,
      refunds: db.prepare("SELECT COUNT(*) AS n FROM refund_requests WHERE user_id = ? AND status = 'ok'").get(user.id).n,
    },
    defaultTz: config.defaultTz,
    serverTime: Date.now(),
    version: APP_VERSION,
    configFile: config.configFile,
    dataDir: config.dataDir,
    uiPrefs: readUiPrefs(),
  };
}

function afterFilterChange(user) {
  // Смена фильтра — это смена выборки, а не поток новых лотов: не шлём уведомление на каждый старый аккаунт.
  const { matches } = core.syncUserMatches(user.id, { announce: false });
  emitEvent('matches', { userId: user.id });
  return matches.length;
}

function matchesPayload(user) {
  const { matches: found } = core.syncUserMatches(user.id);
  const when = new Map(
    db
      .prepare('SELECT account_id, matched_at FROM user_matches WHERE user_id = ?')
      .all(user.id)
      .map((r) => [r.account_id, r.matched_at])
  );
  const matches = found.map((m) => ({ ...m, matchedAt: when.get(m.id) || null }));
  return { matches, count: matches.length, now: Date.now() };
}

function catalogPayload(user, url) {
  const q = String(url.searchParams.get('q') || '')
    .trim()
    .toLowerCase();
  const sort = String(url.searchParams.get('sort') || 'value');
  const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
  const limit = Math.min(120, Math.max(1, Number(url.searchParams.get('limit')) || 48));
  const rates = getRates();
  let rows = core.loadCatalog().map((raw) => ({ raw, _d: derive(raw, rates) }));
  if (q)
    rows = rows.filter(({ raw }) =>
      [String(raw.id), raw.persona_name || '', raw.country || '', raw.steam_guard || '', ...(raw.games || []).map((g) => g?.name || '')]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  const f = normalizeFilters({
    ...DEFAULT_FILTERS,
    withBalance: false,
    minBalanceUsd: null,
    maxRubPerUsd: null,
    noVac: false,
    sort: ['value', 'price_asc', 'price_desc', 'balance_desc', 'level_desc', 'hours_desc', 'discount_desc', 'newest'].includes(sort) ? sort : 'value',
  });
  rows = sortMatches(rows, f.sort);
  const total = rows.length;
  const slice = rows.slice((page - 1) * limit, page * limit);
  return { total, page, limit, pages: Math.max(1, Math.ceil(total / limit)), rows: slice.map((x) => viewAccount(x.raw, x._d, f)) };
}

function analyticsPayload(user) {
  const now = Date.now();
  const tz = user.tz || config.defaultTz;
  const rows = db.prepare('SELECT added_at FROM catalog WHERE added_at > 0 AND added_at >= ?').all(now - 30 * 86400_000);
  const hourFmt = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hour12: false });
  const hours = Array(24).fill(0);
  const dayMap = new Map();
  for (const r of rows) {
    const h = Number(hourFmt.format(new Date(r.added_at))) % 24;
    hours[h] += 1;
    const d = dayInTz(r.added_at, tz);
    dayMap.set(d, (dayMap.get(d) || 0) + 1);
  }
  const days = [];
  for (let i = 13; i >= 0; i -= 1) {
    const d = dayInTz(now - i * 86400_000, tz);
    days.push({ day: d, count: dayMap.get(d) || 0 });
  }
  const catalog = core.loadCatalog();
  const prices = catalog.map((r) => Number(r.price) || 0).filter(Boolean);
  const avgPrice = prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : null;
  const digest = {
    newToday: countNewToday(tz),
    newHour: countNewSince(3600_000),
    new5m: countNewSince(300_000),
    matches: core.computeMatches(user).length,
    orders: db.prepare('SELECT COUNT(*) AS n FROM orders WHERE user_id = ?').get(user.id).n,
    dead: db.prepare("SELECT COUNT(*) AS n FROM order_items WHERE user_id = ? AND live_status = 'dead'").get(user.id).n,
    refunds: db.prepare("SELECT COUNT(*) AS n FROM refund_requests WHERE user_id = ? AND status = 'ok'").get(user.id).n,
  };
  return {
    ok: true,
    hours: hours.map((count, hour) => ({ hour, count })),
    days,
    bestHours: hours
      .map((count, hour) => ({ hour, count }))
      .filter((x) => x.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 4),
    digest,
    avgPrice,
    catalog: catalog.length,
    observations: rows.length,
    now,
  };
}
// Значение для CSV: экранируем кавычки и не даём Excel принять текст за формулу.
function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
function checksumFor(text, fileName) {
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.trim().match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (m && path.basename(m[2]) === fileName) return m[1].toLowerCase();
  }
  return null;
}
async function downloadUpdate() {
  const info = await checkForUpdates();
  if (!info.ok) return info;
  if (!info.hasUpdate) return { ok: false, error: 'already_latest', message: 'Установлена последняя версия ' + APP_VERSION };
  const assets = Array.isArray(info.assets) ? info.assets : [];
  const msi = assets.find((a) => /\.msi$/i.test(a.name));
  const sums = assets.find((a) => /SHA256SUMS/i.test(a.name));
  if (!msi) return { ok: false, error: 'no_msi', message: 'В последнем релизе нет MSI-файла' };
  if (!sums) return { ok: false, error: 'no_checksum', message: 'В релизе нет SHA256SUMS.txt — скачивание отменено' };
  try {
    const r = await fetch(msi.url, { headers: { 'user-agent': 'nfa-hub/' + APP_VERSION }, signal: AbortSignal.timeout(180_000) });
    if (!r.ok) return { ok: false, error: 'download_' + r.status, message: 'Не удалось скачать MSI: HTTP ' + r.status };
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 300 * 1024 * 1024) return { ok: false, error: 'too_large', message: 'MSI больше 300 МБ — скачивание отменено' };
    const sr = await fetch(sums.url, { headers: { 'user-agent': 'nfa-hub/' + APP_VERSION }, signal: AbortSignal.timeout(30_000) });
    if (!sr.ok) return { ok: false, error: 'checksum_download', message: 'Не удалось скачать SHA256SUMS.txt' };
    const expected = checksumFor(await sr.text(), msi.name);
    const actual = createHash('sha256').update(buf).digest('hex');
    if (!expected || expected !== actual) return { ok: false, error: 'checksum_mismatch', message: 'SHA-256 не совпал — файл не сохранён' };
    const dir = path.join(config.dataDir, 'updates');
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, path.basename(msi.name));
    fs.writeFileSync(dest, buf);
    return { ok: true, name: path.basename(msi.name), path: dest, size: buf.length, sha256: actual, verified: true, latest: info.latest };
  } catch (e) {
    return { ok: false, error: 'network', message: e.message || 'Ошибка скачивания' };
  }
}
function installDownloadedUpdate(fileName) {
  const name = path.basename(String(fileName || ''));
  if (!/\.msi$/i.test(name)) return { ok: false, error: 'bad_name', message: 'Некорректное имя файла' };
  const file = path.join(config.dataDir, 'updates', name);
  if (!fs.existsSync(file)) return { ok: false, error: 'not_found', message: 'Файл обновления не найден — скачай его заново' };
  try {
    spawn('msiexec.exe', ['/i', file, '/qb', '/norestart'], { detached: true, stdio: 'ignore' }).unref();
  } catch (e) {
    return { ok: false, error: 'install_failed', message: e.message || 'Не удалось запустить установщик' };
  }
  setTimeout(() => initiateShutdown('update-install'), 500);
  return { ok: true, message: 'Установщик запущен. NFA Hub сейчас перезапустится.' };
}
async function handleApi(req, res, url) {
  const p = url.pathname;
  const method = req.method;
  if (method === 'GET' && p === '/api/health') return sendJson(res, 200, { ok: true, ts: Date.now(), local: true });

  const user = requireUser(req, res);
  if (!user) return;
  if (method === 'GET' && p === '/api/me') return sendJson(res, 200, statePayload(user));
  if (method === 'GET' && p === '/api/events') {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    res.write(': connected\n\n');
    const c = { res, userId: user.id, isAdmin: isAdmin(user) };
    sseClients.add(c);
    sawSse = true;
    if (sseIdleTimer) {
      clearTimeout(sseIdleTimer);
      sseIdleTimer = null;
    }
    req.on('close', () => {
      sseClients.delete(c);
      if (sawSse && sseClients.size === 0) armSseIdleShutdown();
    });
    return;
  }
  if (method === 'POST' && p === '/api/onboarding') {
    const b = await readBody(req);
    const p0 = core.ensureDefaultPreset(user.id);
    core.updatePresetRow(user.id, p0.id, { name: b.name || p0.name, filters: normalizeFilters(b.filters || {}) });
    core.setActivePreset(user.id, p0.id);
    db.prepare('UPDATE users SET onboarded = 1 WHERE id = ?').run(user.id);
    const cnt = afterFilterChange(core.getUserById(user.id));
    emitEvent('state', { userId: user.id });
    return sendJson(res, 200, { ok: true, matchesCount: cnt });
  }
  if (method === 'GET' && p === '/api/presets')
    return sendJson(res, 200, {
      presets: core
        .listPresets(user.id)
        .map((x) => ({ id: x.id, name: x.name, filters: normalizeFilters(JSON.parse(x.filters)), active: x.id === user.active_preset_id })),
    });
  if (method === 'POST' && p === '/api/presets') {
    const b = await readBody(req);
    const x = core.createPreset(user.id, b.name || 'Пресет', b.filters || {});
    return sendJson(res, 200, { ok: true, id: x.id });
  }
  const pm = p.match(/^\/api\/presets\/(\d+)$/);
  if (pm && method === 'PUT') {
    const b = await readBody(req);
    const x = core.updatePresetRow(user.id, Number(pm[1]), { name: b.name, filters: b.filters });
    if (!x) return fail(res, 404, 'not_found', 'Пресет не найден');
    let count = null;
    if (x.id === user.active_preset_id) count = afterFilterChange(user);
    return sendJson(res, 200, { ok: true, matchesCount: count });
  }
  if (pm && method === 'DELETE') {
    const wasActive = Number(user.active_preset_id) === Number(pm[1]);
    const ok = core.deletePresetRow(user.id, Number(pm[1]));
    if (!ok) return fail(res, 400, 'cannot_delete', 'Нельзя удалить последний пресет');
    if (wasActive) afterFilterChange(user);
    return sendJson(res, 200, { ok: true });
  }
  const pa = p.match(/^\/api\/presets\/(\d+)\/activate$/);
  if (pa && method === 'POST') {
    const x = core.setActivePreset(user.id, Number(pa[1]));
    if (!x) return fail(res, 404, 'not_found', 'Пресет не найден');
    const count = afterFilterChange(user);
    return sendJson(res, 200, { ok: true, matchesCount: count });
  }
  if (method === 'GET' && p === '/api/matches') return sendJson(res, 200, matchesPayload(user));
  if (method === 'GET' && p === '/api/catalog') return sendJson(res, 200, catalogPayload(user, url));
  if (method === 'GET' && p === '/api/analytics') return sendJson(res, 200, analyticsPayload(user));
  if (method === 'GET' && p === '/api/tray/notifications') {
    const latest = db.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM notifications').get().n;
    let text = 'latest\t' + latest + '\n';
    if (url.searchParams.has('after')) {
      const after = Number(url.searchParams.get('after')) || 0;
      for (const n of listNotifications({ after, limit: 30 }))
        text +=
          n.id +
          '\t' +
          n.kind +
          '\t' +
          String(n.title || '')
            .replace(/[\r\n\t]+/g, ' ')
            .slice(0, 300) +
          '\t' +
          String(n.body || '')
            .replace(/[\r\n\t]+/g, ' ')
            .slice(0, 500) +
          '\n';
    }
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(text);
  }
  if (method === 'GET' && p === '/api/notifications') {
    const limit = Number(url.searchParams.get('limit')) || 50;
    return sendJson(res, 200, {
      notifications:
        url.searchParams.get('tail') === '1' ? listRecentNotifications(limit) : listNotifications({ after: Number(url.searchParams.get('after')) || 0, limit }),
      unread: notificationsUnread(),
      latestId: db.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM notifications').get().n,
    });
  }
  if (method === 'POST' && p === '/api/notifications/read') {
    const b = await readBody(req);
    markNotificationsRead(b.upTo == null ? null : Number(b.upTo));
    return sendJson(res, 200, { ok: true });
  }
  if (method === 'GET' && p === '/api/watchlist') return sendJson(res, 200, { items: core.listWatchlist(user.id) });
  if (method === 'POST' && p === '/api/watchlist') {
    const b = await readBody(req);
    const r = core.addWatch(Number(b.accountId), { targetPrice: b.targetPrice ?? null, note: b.note || '' });
    if (!r.ok) return fail(res, 404, 'not_found', 'Аккаунт не найден в каталоге');
    emitEvent('state', { userId: user.id });
    return sendJson(res, 200, r);
  }
  const wm = p.match(/^\/api\/watchlist\/(\d+)$/);
  if (wm && method === 'DELETE') {
    core.removeWatch(Number(wm[1]));
    emitEvent('state', { userId: user.id });
    return sendJson(res, 200, { ok: true });
  }
  if (method === 'GET' && p === '/api/marks') return sendJson(res, 200, { marks: core.listMarks() });
  if (method === 'POST' && p === '/api/marks') {
    const b = await readBody(req);
    const marks = core.setMark(Number(b.accountId), b.state || null);
    emitEvent('state', { userId: user.id });
    return sendJson(res, 200, { ok: true, marks });
  }
  const ahm = p.match(/^\/api\/account-history\/(\d+)$/);
  if (ahm && method === 'GET') {
    const items = db
      .prepare('SELECT ts, price, usd, rubPerUsd FROM price_history WHERE account_id = ? ORDER BY ts DESC LIMIT 240')
      .all(Number(ahm[1]))
      .reverse();
    return sendJson(res, 200, { ok: true, items });
  }
  if (method === 'GET' && p === '/api/bonus/history') return sendJson(res, 200, core.bonusSummary(user.id));
  if (method === 'GET' && p === '/api/export/orders.csv') {
    const rows = db
      .prepare(
        'SELECT i.order_id, i.item_id, i.persona, i.price, i.status, i.live_status, i.refunded_at, i.warranty_at, i.note FROM order_items i WHERE i.user_id = ? ORDER BY i.id DESC'
      )
      .all(user.id);
    const csv = [
      'order_id,item_id,persona,price,status,live_status,refunded_at,warranty_at,note',
      ...rows.map((r) =>
        [r.order_id, r.item_id, r.persona, r.price, r.status, r.live_status, r.refunded_at, r.warranty_at ? new Date(r.warranty_at).toISOString() : '', r.note]
          .map(csvCell)
          .join(',')
      ),
    ].join('\n');
    res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="nfa-orders.csv"' });
    return res.end('\uFEFF' + csv);
  }
  if (method === 'GET' && p === '/api/export/refunds.csv') {
    const rows = db
      .prepare('SELECT order_id, item_id, status, created_at, updated_at, error FROM refund_requests WHERE user_id = ? ORDER BY id DESC')
      .all(user.id);
    const csv = [
      'order_id,item_id,status,created_at,updated_at,error',
      ...rows.map((r) => [r.order_id, r.item_id, r.status, r.created_at, r.updated_at, r.error].map(csvCell).join(',')),
    ].join('\n');
    res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="nfa-refunds.csv"' });
    return res.end('\uFEFF' + csv);
  }

  if (method === 'GET' && p === '/api/accounts') {
    const refusal = core.refundsTodayByAccount(user.id, user.tz || config.defaultTz);
    return sendJson(res, 200, { accounts: core.listNfaAccounts(user.id).map(core.publicAccount), refundsToday: Object.fromEntries(refusal.entries()) });
  }
  if (method === 'POST' && p === '/api/accounts') {
    const b = await readBody(req);
    try {
      const a = await core.addNfaAccount(user.id, b.token);
      return sendJson(res, 200, { ok: true, account: core.publicAccount(a) });
    } catch (e) {
      return fail(res, 400, 'token_failed', e.status === 401 ? 'Токен не подошёл: сайт ответил 401. Проверь user_token.' : e.message);
    }
  }
  const am = p.match(/^\/api\/accounts\/(\d+)$/);
  if (am && method === 'PATCH') {
    const b = await readBody(req);
    const a = core.updateNfaAccountPriority(user.id, Number(am[1]), b.priority);
    if (!a) return fail(res, 404, 'not_found', 'Аккаунт не найден');
    return sendJson(res, 200, { ok: true, account: core.publicAccount(a) });
  }
  if (am && method === 'DELETE') {
    if (!core.removeNfaAccount(user.id, Number(am[1]))) return fail(res, 404, 'not_found', 'Аккаунт не найден');
    return sendJson(res, 200, { ok: true });
  }
  const at = p.match(/^\/api\/accounts\/(\d+)\/token$/);
  if (at && method === 'POST') {
    const b = await readBody(req);
    try {
      const a = await core.updateNfaAccountToken(user.id, Number(at[1]), b.token);
      return sendJson(res, 200, { ok: true, account: core.publicAccount(a) });
    } catch (e) {
      return fail(res, 400, 'token_failed', e.status === 401 ? 'Токен не подошёл (401)' : e.message);
    }
  }
  if (method === 'POST' && p === '/api/accounts/refresh') {
    await core.refreshNfaAccounts(user.id, { log: logLine });
    return sendJson(res, 200, { ok: true, accounts: core.listNfaAccounts(user.id).map(core.publicAccount) });
  }
  if (method === 'POST' && p === '/api/accounts/bonus') {
    const r = await core.runBonusForUser(user.id, { log: logLine });
    await core.pollExtraRewards(user.id, { log: logLine });
    return sendJson(res, 200, { ok: true, ...r });
  }

  if (method === 'GET' && p === '/api/orders') {
    const v = core.listOrdersForUser(user.id);
    return sendJson(res, 200, { ...v, refunds: db.prepare('SELECT * FROM refund_requests WHERE user_id = ? ORDER BY id DESC LIMIT 20').all(user.id) });
  }
  if (method === 'POST' && p === '/api/orders/check') {
    if (!core.listNfaAccounts(user.id).length) return fail(res, 400, 'no_accounts', 'Сначала привяжи NFA-аккаунт');
    await core.checkOrdersForUser(user.id, { log: logLine });
    return sendJson(res, 200, { ok: true, ...core.listOrdersForUser(user.id) });
  }
  const orf = p.match(/^\/api\/orders\/(\d+)\/refund$/);
  if (orf && method === 'POST') {
    const r = await core.performRefund(user.id, Number(orf[1]));
    return sendJson(res, 200, r);
  }
  const oatt = p.match(/^\/api\/orders\/(\d+)\/attachments$/);
  if (oatt && method === 'POST') {
    const own = db.prepare('SELECT id FROM order_items WHERE id = ? AND user_id = ?').get(Number(oatt[1]), user.id);
    if (!own) return fail(res, 404, 'not_found', 'Позиция заказа не найдена');
    const b = await readBody(req, 8_000_000);
    const data = Buffer.from(String(b.data || ''), 'base64');
    if (!data.length) return fail(res, 400, 'empty_file', 'Пустой файл');
    if (data.length > 6_000_000) return fail(res, 400, 'too_large', 'Файл больше 6 МБ');
    if (!/^image\/(png|jpeg|webp|gif)$/i.test(String(b.mime || ''))) return fail(res, 400, 'bad_type', 'Можно прикреплять только PNG, JPEG, WebP или GIF');
    const info = db
      .prepare('INSERT INTO order_attachments (order_item_id, name, mime, data, created_at) VALUES (?,?,?,?,?)')
      .run(Number(oatt[1]), String(b.name || 'screenshot').slice(0, 200), String(b.mime), data, Date.now());
    return sendJson(res, 200, { ok: true, id: Number(info.lastInsertRowid) });
  }
  const att = p.match(/^\/api\/attachments\/(\d+)$/);
  if (att && method === 'GET') {
    const row = db
      .prepare('SELECT a.* FROM order_attachments a JOIN order_items i ON i.id = a.order_item_id WHERE a.id = ? AND i.user_id = ?')
      .get(Number(att[1]), user.id);
    if (!row) return fail(res, 404, 'not_found', 'Файл не найден');
    res.writeHead(200, { 'content-type': row.mime || 'application/octet-stream', 'content-disposition': 'inline; filename="screenshot"' });
    return res.end(row.data);
  }
  const oref = p.match(/^\/api\/orders\/(\d+)\/refresh$/);
  if (oref && method === 'POST') {
    const r = await core.refreshOneOrder(user.id, Number(oref[1]));
    return sendJson(res, 200, r);
  }
  const onote = p.match(/^\/api\/orders\/(\d+)\/note$/);
  if (onote && method === 'POST') {
    const b = await readBody(req);
    return sendJson(res, 200, core.setOrderNote(user.id, Number(onote[1]), b.note));
  }
  const ocand = p.match(/^\/api\/orders\/(\d+)\/replacement-candidates$/);
  if (ocand && method === 'GET') {
    const r = await core.getReplacementCandidates(user.id, Number(ocand[1]), String(url.searchParams.get('search') || ''));
    return sendJson(res, 200, r);
  }
  const orepl = p.match(/^\/api\/orders\/(\d+)\/replace$/);
  if (orepl && method === 'POST') {
    const b = await readBody(req);
    const r = await core.performReplacement(user.id, Number(orepl[1]), Number(b.accountId), b.note || '');
    return sendJson(res, 200, r);
  }
  if (method === 'POST' && p === '/api/scan') {
    runtime.scanRequested = true;
    emitEvent('state', { userId: user.id });
    return sendJson(res, 200, { ok: true });
  }
  if (method === 'POST' && p === '/api/shutdown') {
    if (!isAdmin(user)) return fail(res, 403, 'forbidden', 'Только для администратора');
    sendJson(res, 200, { ok: true, shutdown: true });
    setTimeout(() => initiateShutdown('api'), 50);
    return;
  }
  if (method === 'POST' && p === '/api/buy/preview') {
    const b = await readBody(req);
    const r = await core.previewBuyers(user.id, Number(b.accountId), { log: logLine });
    return sendJson(res, 200, r);
  }
  if (method === 'POST' && p === '/api/buy') {
    const b = await readBody(req);
    const r = await core.buyCatalogAccount(user.id, Number(b.accountId), {
      confirm: Boolean(b.confirm),
      confirmationToken: b.confirmationToken || null,
      buyerAccountId: b.buyerAccountId == null ? null : Number(b.buyerAccountId),
      log: logLine,
    });
    return sendJson(res, 200, r);
  }

  if (method === 'GET' && p === '/api/admin/overview') {
    if (!isAdmin(user)) return fail(res, 403, 'forbidden', 'Только для администратора');
    return sendJson(res, 200, {
      ...adminOverview(),
      runtime: {
        paused: runtime.paused,
        scanning: runtime.scanning,
        scanStartedAt: runtime.scanStartedAt,
        scanRequested: runtime.scanRequested,
        startedAt: runtime.startedAt,
        errorStreak: runtime.errorStreak,
        lastError: runtime.lastError,
        lastErrorAt: runtime.lastErrorAt,
      },
      meta: {
        lastFullScanAt: Number(getMeta('last_full_scan_at', 0)) || null,
        lastPollAt: Number(getMeta('last_poll_at', 0)) || null,
        lastScanMs: Number(getMeta('last_scan_ms', 0)) || null,
        deltaCursor: getMeta('delta_cursor', null),
        catalogTotal: Number(getMeta('catalog_last_total', 0)) || null,
        lastScanComplete: getMeta('last_scan_complete', null) === '1',
      },
      publicUrl: config.publicUrl,
      timezone: config.defaultTz,
      dataDir: config.dataDir,
      configFile: config.configFile,
      version: APP_VERSION,
      details: detailStats(),
      notificationsUnread: notificationsUnread(),
    });
  }
  if (method === 'POST' && p === '/api/admin/scan') {
    if (!isAdmin(user)) return fail(res, 403, 'forbidden', 'Только для администратора');
    runtime.scanRequested = true;
    emitEvent('state', { userId: user.id });
    return sendJson(res, 200, { ok: true });
  }
  if (method === 'POST' && p === '/api/admin/details') {
    if (!isAdmin(user)) return fail(res, 403, 'forbidden', 'Только для администратора');
    const n = await core.processDetailQueue(20, logLine);
    if (n) await core.recomputeMatches(logLine);
    return sendJson(res, 200, { ok: true, processed: n });
  }
  if (method === 'POST' && p === '/api/admin/pause') {
    if (!isAdmin(user)) return fail(res, 403, 'forbidden', 'Только для администратора');
    const b = await readBody(req);
    runtime.paused = b.paused !== undefined ? Boolean(b.paused) : !runtime.paused;
    if (!runtime.paused) {
      runtime.errorStreak = 0;
      runtime.lastError = '';
    }
    emitEvent('state', { userId: user.id });
    return sendJson(res, 200, { ok: true, paused: runtime.paused });
  }
  if (method === 'GET' && p === '/api/admin/logs/download') {
    if (!isAdmin(user)) return fail(res, 403, 'forbidden', 'Только для администратора');
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'content-disposition': 'attachment; filename="nfa-hub-logs.txt"' });
    return res.end('NFA Hub ' + APP_VERSION + '\nconfig: ' + config.configFile + '\ndata: ' + config.dataDir + '\n\n' + runtime.logs.join('\n'));
  }
  if (method === 'GET' && p === '/api/admin/logs') {
    if (!isAdmin(user)) return fail(res, 403, 'forbidden', 'Только для администратора');
    return sendJson(res, 200, { logs: runtime.logs.slice(-200) });
  }
  if (method === 'POST' && p === '/api/admin/maintenance') {
    if (!isAdmin(user)) return fail(res, 403, 'forbidden', 'Только для администратора');
    const now = Date.now();
    const n1 = db.prepare('DELETE FROM notifications WHERE created_at < ?').run(now - 90 * 86400_000).changes;
    const n2 = db.prepare('DELETE FROM price_history WHERE ts < ?').run(now - 90 * 86400_000).changes;
    const n3 = db.prepare('DELETE FROM order_attachments WHERE created_at < ?').run(now - 180 * 86400_000).changes;
    try {
      db.exec('VACUUM');
    } catch {
      /* ignore busy */
    }
    logLine('[maintenance] prune notifications=' + n1 + ' price_history=' + n2 + ' attachments=' + n3);
    return sendJson(res, 200, { ok: true, deleted: { notifications: n1, priceHistory: n2, attachments: n3 } });
  }
  if (method === 'GET' && p === '/api/admin/settings/export') {
    if (!isAdmin(user)) return fail(res, 403, 'forbidden', 'Только для администратора');
    const presets = core.listPresets(user.id).map((px) => ({ name: px.name, filters: JSON.parse(px.filters), active: px.id === user.active_preset_id }));
    const watch = db.prepare('SELECT account_id, target_price, note FROM watchlist').all();
    const payload = { app: 'nfa-hub', version: APP_VERSION, exportedAt: new Date().toISOString(), presets, marks: core.listMarks(), watchlist: watch };
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-disposition': 'attachment; filename="nfa-hub-settings.json"' });
    return res.end(JSON.stringify(payload, null, 2));
  }
  if (method === 'POST' && p === '/api/admin/settings/import') {
    if (!isAdmin(user)) return fail(res, 403, 'forbidden', 'Только для администратора');
    const b = await readBody(req);
    const data = b.settings && typeof b.settings === 'object' ? b.settings : b;
    let presets = 0,
      marks = 0,
      watchlist = 0,
      skippedWatchlist = 0;
    let activeName = null;
    for (const px of Array.isArray(data.presets) ? data.presets : []) {
      if (!px || !px.name) continue;
      const filters = normalizeFilters(px.filters || {});
      const existing = core.listPresets(user.id).find((x) => x.name === px.name);
      if (existing) core.updatePresetRow(user.id, existing.id, { name: px.name, filters });
      else core.createPreset(user.id, String(px.name).slice(0, 80), filters);
      presets += 1;
      if (px.active) activeName = px.name;
    }
    if (activeName) {
      const ap = core.listPresets(user.id).find((x) => x.name === activeName);
      if (ap) core.setActivePreset(user.id, ap.id);
    }
    if (data.marks && typeof data.marks === 'object')
      for (const [id, state] of Object.entries(data.marks)) {
        if (state) {
          core.setMark(Number(id), String(state));
          marks += 1;
        }
      }
    for (const w of Array.isArray(data.watchlist) ? data.watchlist : []) {
      const r = core.addWatch(Number(w.account_id), { targetPrice: w.target_price, note: w.note || '' });
      if (r.ok) watchlist += 1;
      else skippedWatchlist += 1;
    }
    afterFilterChange(core.getUserById(user.id));
    emitEvent('state', { userId: user.id });
    return sendJson(res, 200, { ok: true, imported: { presets, marks, watchlist, skippedWatchlist } });
  }
  if (method === 'GET' && p === '/api/admin/backups') {
    if (!isAdmin(user)) return fail(res, 403, 'forbidden', 'Только для администратора');
    return sendJson(res, 200, { backups: listBackups() });
  }
  if (method === 'POST' && p === '/api/admin/backup') {
    if (!isAdmin(user)) return fail(res, 403, 'forbidden', 'Только для администратора');
    return sendJson(res, 200, makeBackup());
  }
  if (method === 'GET' && p === '/api/update-check') {
    if (!isAdmin(user)) return fail(res, 403, 'forbidden', 'Только для администратора');
    return sendJson(res, 200, await checkForUpdates());
  }
  if (method === 'POST' && p === '/api/admin/update/download') {
    if (!isAdmin(user)) return fail(res, 403, 'forbidden', 'Только для администратора');
    return sendJson(res, 200, await downloadUpdate());
  }
  if (method === 'POST' && p === '/api/admin/update/install') {
    if (!isAdmin(user)) return fail(res, 403, 'forbidden', 'Только для администратора');
    const b = await readBody(req);
    const r = installDownloadedUpdate(b.name);
    if (!r.ok) return fail(res, 400, r.error, r.message);
    return sendJson(res, 200, r);
  }
  if (method === 'POST' && p === '/api/admin/restore') {
    if (!isAdmin(user)) return fail(res, 403, 'forbidden', 'Только для администратора');
    const b = await readBody(req);
    const name = String(b.name || '');
    if (!/^[\w.-]+\.sqlite(?:\.enc)?$/.test(name)) return fail(res, 400, 'bad_name', 'Некорректное имя бэкапа');
    if (!fs.existsSync(path.join(backupDir, name))) return fail(res, 404, 'not_found', 'Бэкап не найден');
    fs.writeFileSync(path.join(config.dataDir, 'restore.json'), JSON.stringify({ name, requestedAt: Date.now() }));
    sendJson(res, 200, { ok: true, restarting: true, message: 'Бэкап будет восстановлен при следующем запуске' });
    setTimeout(() => {
      try {
        fs.writeFileSync(path.join(config.root, '.stop'), '1');
      } catch {
        /* ignore */
      }
      try {
        server.close();
      } catch {
        /* ignore */
      }
      process.exit(0);
    }, 300);
    return;
  }
  const bk = p.match(/^\/api\/admin\/backups\/([\w.-]+\.sqlite(?:\.enc)?)$/);
  if (bk && method === 'GET') {
    if (!isAdmin(user)) return fail(res, 403, 'forbidden', 'Только для администратора');
    const f = path.join(backupDir, bk[1]);
    if (!fs.existsSync(f)) return fail(res, 404, 'not_found', 'Бэкап не найден');
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="' + bk[1] + '"' });
    return fs.createReadStream(f).pipe(res);
  }

  if (method === 'PATCH' && p === '/api/me/prefs') {
    const b = await readBody(req);
    return sendJson(res, 200, { ok: true, uiPrefs: saveUiPrefs(b || {}) });
  }
  if (method === 'PATCH' && p === '/api/me') {
    const b = await readBody(req);
    if (b.tz !== undefined) {
      if (!validTz(String(b.tz))) return fail(res, 400, 'bad_tz', 'Неизвестный часовой пояс');
      db.prepare('UPDATE users SET tz = ? WHERE id = ?').run(String(b.tz), user.id);
    }
    if (b.timezone !== undefined) {
      if (validTz(String(b.timezone))) db.prepare('UPDATE users SET tz = ? WHERE id = ?').run(String(b.timezone), user.id);
    }
    return sendJson(res, 200, statePayload(core.getUserById(user.id)));
  }
  return fail(res, 404, 'not_found', 'API не найден');
}

// ---------- статика ----------
async function serveStatic(req, res, url) {
  let rel;
  try {
    rel = decodeURIComponent(url.pathname);
  } catch {
    return fail(res, 400, 'bad_path', 'Плохой путь');
  }
  if (rel === '/' || rel === '') rel = '/index.html';
  let file = path.resolve(config.staticDir, '.' + rel);
  const inside = path.relative(config.staticDir, file);
  if (inside.startsWith('..') || path.isAbsolute(inside)) return fail(res, 403, 'forbidden', 'forbidden');
  let data;
  try {
    data = await fsp.readFile(file);
  } catch {
    if (path.extname(rel) === '') {
      try {
        file = path.join(config.staticDir, 'index.html');
        data = await fsp.readFile(file);
      } catch {
        return fail(res, 404, 'not_found', 'UI не собран');
      }
    } else return fail(res, 404, 'not_found', 'not found');
  }
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, {
    'content-type': MIME[ext] || 'application/octet-stream',
    'content-length': data.length,
    'cache-control': ext === '.html' ? 'no-cache' : rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  res.end(req.method === 'HEAD' ? undefined : data);
}

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: https:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'",
};
const LOCAL_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
// Защита от DNS rebinding: браузер может прийти на 127.0.0.1 с чужим Host (evil.example).
function hostAllowed(hostHeader) {
  let u;
  try {
    u = new URL('http://' + String(hostHeader || ''));
  } catch {
    return false;
  }
  if (String(u.port || '80') !== String(config.port)) return false;
  const hn = u.hostname.toLowerCase();
  return LOCAL_HOSTNAMES.has(hn) || String(config.host).toLowerCase() === hn;
}
const server = http.createServer(async (req, res) => {
  try {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    const url = new URL(req.url || '/', 'http://localhost');
    if (!config.allowLan && !hostAllowed(req.headers.host)) return fail(res, 403, 'bad_host', 'NFA Hub принимает запросы только по локальному адресу');
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const origin = req.headers.origin;
      if (origin) {
        let oh = '';
        try {
          oh = new URL(origin).host;
        } catch {
          /* ignore */
        }
        if (oh !== String(req.headers.host || '')) return fail(res, 403, 'bad_origin', 'Запрос с чужого Origin запрещён');
      }
    }
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (req.method === 'GET' || req.method === 'HEAD') return await serveStatic(req, res, url);
    return fail(res, 405, 'method', 'method not allowed');
  } catch (e) {
    if (!res.headersSent) {
      logLine(`[http] ${req.method} ${req.url}: ${e.message}`);
      sendJson(res, e.status === 400 ? 400 : 500, { error: 'server_error', message: e.message || 'Внутренняя ошибка' });
    } else
      try {
        res.end();
      } catch {
        /* ignore */
      }
  }
});
// ---------- воркеры: каталог, детали, бонусы, заказы ----------
let catalogBusy = false;
let adaptivePollMs = config.pollIntervalMs;

function checkBurst() {
  const n = countNewSince(5 * 60_000);
  if (n >= 12 && Date.now() - runtime.lastBurstAt > 10 * 60_000) {
    runtime.lastBurstAt = Date.now();
    addNotification('burst', 'Всплеск новых аккаунтов', 'За последние 5 минут: +' + n + '. Возможно, начался дроп.', { count: n });
    logLine('[burst] +' + n + ' за 5 минут');
    emitEvent('notifications', {});
  }
}

async function catalogLoop() {
  while (true) {
    const started = Date.now();
    try {
      if (!runtime.paused) {
        const last = Number(getMeta('last_full_scan_at', '0')) || 0;
        const due = !last || Date.now() - last >= config.fullScanIntervalMin * 60_000;
        if (runtime.scanRequested || due) {
          runtime.scanRequested = false;
          catalogBusy = true;
          runtime.scanning = true;
          runtime.scanStartedAt = Date.now();
          emitEvent('state', {});
          logLine('[scan] полный обход каталога…');
          try {
            await core.fullCatalogScan(logLine);
            runtime.errorStreak = 0;
            runtime.lastError = '';
            runtime.lastSuccessAt = Date.now();
            runtime.lastPollAt = Date.now();
            await core.recomputeMatches(logLine);
            checkSavedSearchAlerts();
          } finally {
            catalogBusy = false;
            runtime.scanning = false;
            runtime.scanStartedAt = null;
            emitEvent('state', {});
          }
          adaptivePollMs = Math.max(2500, Math.round(config.pollIntervalMs * 0.6));
        } else {
          const r = await core.pollNewListings(logLine);
          runtime.lastPollAt = Date.now();
          runtime.lastPollAdded = r.added || 0;
          if (r.overflow) {
            runtime.scanRequested = true;
            logLine('[poll] слишком большой хвост — нужен полный обход');
          } else if (r.added > 0) {
            logLine('[poll] новых аккаунтов: ' + r.added);
            await core.recomputeMatches(logLine);
            checkSavedSearchAlerts();
          }
          runtime.errorStreak = 0;
          runtime.lastError = '';
          runtime.lastSuccessAt = Date.now();
          adaptivePollMs = r.added > 0 ? Math.max(2500, Math.round(adaptivePollMs * 0.6)) : Math.min(30000, Math.round(adaptivePollMs * 1.4));
        }
        checkBurst();
      }
    } catch (e) {
      catalogBusy = false;
      runtime.scanning = false;
      runtime.scanStartedAt = null;
      runtime.errorStreak = (runtime.errorStreak || 0) + 1;
      runtime.lastError = e.message || String(e);
      runtime.lastErrorAt = Date.now();
      logLine('[worker] ' + (e.message || e));
      if (runtime.errorStreak >= 5 && !runtime.paused) {
        runtime.paused = true;
        addNotification('scanner', 'Сканер остановлен после 5 ошибок', String(e.message || e || ''), {});
        logLine('[scanner] 5 ошибок подряд — сканер на паузе. Нажми «Продолжить» в админке.');
        emitEvent('state', {});
      }
      await core.sleep(3000);
    }
    const elapsed = Date.now() - started;
    await core.sleep(Math.max(300, adaptivePollMs - elapsed));
  }
}

const backupDir = path.join(config.dataDir, 'backups');
function listBackups() {
  try {
    return fs
      .readdirSync(backupDir)
      .filter((n) => (n.endsWith('.sqlite') || n.endsWith('.sqlite.enc')) && !n.startsWith('tmp-'))
      .map((name) => {
        const st = fs.statSync(path.join(backupDir, name));
        return { name, size: st.size, mtime: st.mtimeMs };
      })
      .sort((a, b) => b.mtime - a.mtime);
  } catch {
    return [];
  }
}
function makeBackup() {
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
  const name = 'nfa-hub-' + stamp + '.sqlite.enc';
  const file = path.join(backupDir, name);
  const raw = path.join(backupDir, 'tmp-' + stamp + '.sqlite');
  db.exec("VACUUM INTO '" + raw.replace(/'/g, "''") + "'");
  try {
    fs.writeFileSync(file, encryptBackup(fs.readFileSync(raw)));
  } finally {
    try {
      fs.rmSync(raw, { force: true });
    } catch {
      /* ignore */
    }
  }
  const list = listBackups();
  for (const old of list.slice(14)) {
    try {
      fs.unlinkSync(path.join(backupDir, old.name));
    } catch {
      /* ignore */
    }
  }
  const size = fs.statSync(file).size;
  logLine('[backup] ' + name + ' (' + Math.round(size / 1024) + ' KB, AES-256-GCM)');
  return { ok: true, name, size };
}

let detailBusy = false;
async function detailLoop() {
  while (true) {
    await core.sleep(10_000);
    if (runtime.paused || catalogBusy || detailBusy) continue;
    detailBusy = true;
    try {
      const batch = Math.max(1, Math.round(config.detailPerMin / 6));
      const n = await core.processDetailQueue(batch, logLine);
      if (n > 0) await core.recomputeMatches(logLine);
    } catch (e) {
      logLine('[detail] ' + e.message);
    }
    detailBusy = false;
  }
}

let bonusBusy = false,
  lastBonusAt = 0;
async function bonusLoop() {
  while (true) {
    await core.sleep(30_000);
    if (runtime.paused || bonusBusy) continue;
    if (Date.now() - lastBonusAt < config.bonusIntervalMin * 60_000) continue;
    bonusBusy = true;
    lastBonusAt = Date.now();
    try {
      const ids = db
        .prepare('SELECT DISTINCT user_id FROM nfa_accounts')
        .all()
        .map((r) => r.user_id);
      for (const id of ids) {
        const u = core.getUserById(id);
        if (u) {
          await core.runBonusForUser(id, { log: logLine });
          await core.pollExtraRewards(id, { log: logLine });
        }
      }
    } catch (e) {
      logLine('[bonus] ' + e.message);
    }
    bonusBusy = false;
  }
}

let ordersBusy = false,
  lastOrdersAt = 0;
async function ordersLoop() {
  while (true) {
    await core.sleep(30_000);
    if (runtime.paused || ordersBusy) continue;
    if (Date.now() - lastOrdersAt < config.orderIntervalMin * 60_000) continue;
    ordersBusy = true;
    lastOrdersAt = Date.now();
    try {
      const ids = db
        .prepare('SELECT DISTINCT user_id FROM nfa_accounts')
        .all()
        .map((r) => r.user_id);
      for (const id of ids) {
        if (core.getUserById(id)) await core.checkOrdersForUser(id, { log: logLine });
      }
    } catch (e) {
      logLine('[orders] ' + e.message);
    }
    ordersBusy = false;
  }
}

function openBrowser(url) {
  try {
    if (process.platform === 'win32') spawn('cmd.exe', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    else if (process.platform === 'darwin') spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  } catch {
    /* ignore */
  }
}

async function main() {
  if (!['127.0.0.1', 'localhost', '::1'].includes(config.host) && !config.allowLan) {
    logLine('ОТКАЗ: HOST=' + config.host + ' не loopback, а авторизации нет. Установи HOST=127.0.0.1 или явно NFA_ALLOW_LAN=1 (на свой риск).');
    process.exitCode = 1;
    return;
  }
  initRatesFromDb();
  if (process.env.NFA_DISABLE_NETWORK !== '1') {
    await loadRates().catch((e) => logLine('[rates] ' + e.message));
    // loadRates сам не чаще раза в 12 часов; этот таймер просто регулярно даёт ему шанс.
    setInterval(() => loadRates().catch((e) => logLine('[rates] ' + e.message)), 60 * 60_000).unref?.();
  }
  localUser();
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      logLine(`Порт ${config.port} уже занят — похоже, NFA Hub уже запущен: ${config.publicUrl}`);
      logLine('Открываю существующий экземпляр. Если это другой сервис — измени PORT в .env.');
      if (config.openBrowser) openBrowser(config.publicUrl);
      setTimeout(() => process.exit(0), 500);
    } else {
      logLine('[http] ' + e.message);
    }
  });
  server.listen(config.port, config.host, () => {
    logLine(`NFA Hub: http://${config.host}:${config.port}`);
    logLine(`настройки: ${config.configFile}`);
    logLine(`каталог: ${core.catalogCount()} · локальный профиль · админка доступна`);
    if (!['127.0.0.1', 'localhost', '::1'].includes(config.host)) logLine('ВНИМАНИЕ: HOST не loopback — авторизации нет, доступ по сети открыт всем.');
    if (config.openBrowser) setTimeout(() => openBrowser(config.publicUrl), 700);
  });
  if (process.env.NFA_DISABLE_WORKERS === '1') {
    logLine('[workers] отключены (NFA_DISABLE_WORKERS=1) — тестовый/демо-режим');
  } else {
    setTimeout(() => {
      try {
        makeBackup();
      } catch (e) {
        logLine('[backup] ' + e.message);
      }
    }, 20_000).unref?.();
    setInterval(
      () => {
        try {
          makeBackup();
        } catch (e) {
          logLine('[backup] ' + e.message);
        }
      },
      24 * 60 * 60_000
    ).unref?.();
    catalogLoop().catch((e) => logLine('[worker] ' + e.message));
    detailLoop().catch((e) => logLine('[detail] ' + e.message));
    bonusLoop().catch((e) => logLine('[bonus] ' + e.message));
    ordersLoop().catch((e) => logLine('[orders] ' + e.message));
  }
}

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    logLine('Остановка…');
    try {
      server.close();
    } catch {
      /* ignore */
    }
    setTimeout(() => process.exit(0), 800).unref?.();
  });
}
process.on('unhandledRejection', (e) => logLine('[unhandled] ' + (e?.message || e)));

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
