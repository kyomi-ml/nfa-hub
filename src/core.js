import crypto from 'node:crypto';
import { db, getMeta, setMeta, tx } from './db.js';
import { config, dayInTz } from './env.js';
import { getRates } from './rates.js';
import * as site from './site.js';
import { normalizeFilters, matchCatalog, derive, viewAccount, rankBuyers, DEFAULT_FILTERS } from './filters.js';
import { emitEvent } from './events.js';
import { protectToken, revealToken, isProtectedToken } from './secrets.js';
import { addNotification } from './notifications.js';

// Защита от двойного клика/двух вкладок: одновременно не больше одного запроса на лот/позицию.
const buyInFlight = new Set();
const refundInFlight = new Set();

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function esc(s) {
  return String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
}
export function fmtNum(n, d = 2) {
  const x = Number(n);
  if (!Number.isFinite(x)) return '—';
  return x.toLocaleString('ru-RU', { maximumFractionDigits: d, minimumFractionDigits: 0 });
}
// ---------------- users / presets ----------------
export function getUserById(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(Number(id)) || null;
}
export function listPresets(userId) {
  return db.prepare('SELECT * FROM presets WHERE user_id = ? ORDER BY id').all(userId);
}
export function getPreset(userId, id) {
  return db.prepare('SELECT * FROM presets WHERE id = ? AND user_id = ?').get(Number(id), userId) || null;
}
export function activePresetFor(user) {
  if (!user?.active_preset_id) return null;
  return getPreset(user.id, user.active_preset_id);
}
export function presetFilters(preset) {
  try {
    return normalizeFilters(JSON.parse(preset.filters));
  } catch {
    return normalizeFilters({});
  }
}
export function createPreset(userId, name, filters) {
  const now = Date.now();
  const info = db
    .prepare('INSERT INTO presets (user_id, name, filters, created_at, updated_at) VALUES (?,?,?,?,?)')
    .run(userId, String(name || 'Мои фильтры').slice(0, 60), JSON.stringify(normalizeFilters(filters)), now, now);
  return getPreset(userId, Number(info.lastInsertRowid));
}
export function updatePresetRow(userId, id, { name, filters }) {
  const p = getPreset(userId, id);
  if (!p) return null;
  const nextName = name !== undefined ? String(name).slice(0, 60) || p.name : p.name;
  const nextFilters = filters !== undefined ? JSON.stringify(normalizeFilters(filters)) : p.filters;
  db.prepare('UPDATE presets SET name = ?, filters = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(nextName, nextFilters, Date.now(), id, userId);
  return getPreset(userId, id);
}
export function ensureDefaultPreset(userId) {
  let p = db.prepare('SELECT * FROM presets WHERE user_id = ? ORDER BY id LIMIT 1').get(userId);
  if (!p) p = createPreset(userId, 'Мои фильтры', DEFAULT_FILTERS);
  return p;
}
export function setActivePreset(userId, presetId) {
  const p = getPreset(userId, presetId);
  if (!p) return null;
  db.prepare('UPDATE users SET active_preset_id = ? WHERE id = ?').run(presetId, userId);
  return p;
}
export function deletePresetRow(userId, id) {
  const p = getPreset(userId, id);
  if (!p) return false;
  const count = db.prepare('SELECT COUNT(*) AS n FROM presets WHERE user_id = ?').get(userId).n;
  if (count <= 1) return false;
  db.prepare('DELETE FROM presets WHERE id = ? AND user_id = ?').run(id, userId);
  const u = getUserById(userId);
  if (u?.active_preset_id === id) {
    const next = db.prepare('SELECT id FROM presets WHERE user_id = ? ORDER BY id LIMIT 1').get(userId);
    db.prepare('UPDATE users SET active_preset_id = ? WHERE id = ?').run(next?.id ?? null, userId);
  }
  return true;
}

// ---------------- каталог ----------------
let catalogCache = null;
export function invalidateCatalog() {
  catalogCache = null;
}
export function loadCatalog() {
  if (!catalogCache) {
    const rows = db.prepare('SELECT id, raw, country, steam_guard, detail_at FROM catalog').all();
    catalogCache = rows
      .map((r) => {
        try {
          const raw = JSON.parse(r.raw);
          if (r.country) raw.country = r.country;
          if (r.steam_guard) raw.steam_guard = r.steam_guard;
          raw._detail_at = r.detail_at || null;
          return raw;
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  }
  return catalogCache;
}
export function catalogCount() {
  return db.prepare('SELECT COUNT(*) AS n FROM catalog').get().n;
}
export function upsertCatalog(accounts, ts = Date.now(), { replace = false, initial = false } = {}) {
  let added = 0,
    updated = 0;
  const exists = db.prepare('SELECT raw FROM catalog WHERE id = ?');
  const upsert = db.prepare(
    'INSERT INTO catalog (id, raw, updated_at, added_at) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET raw = excluded.raw, updated_at = excluded.updated_at'
  );
  const hist = db.prepare('INSERT INTO price_history (account_id, ts, price, usd, rubPerUsd) VALUES (?,?,?,?,?)');
  const rates = getRates();
  tx(() => {
    for (const raw of accounts) {
      const id = Number(raw?.id);
      if (!Number.isFinite(id) || id <= 0) continue;
      const prev = exists.get(id);
      if (prev) updated += 1;
      else added += 1;
      upsert.run(id, JSON.stringify(raw), ts, prev ? null : initial ? 0 : ts);
      const d = derive(raw, rates);
      let changed = !prev;
      if (prev) {
        try {
          const pr = JSON.parse(prev.raw);
          const pd = derive(pr, rates);
          changed = Number(pr.price) !== Number(raw.price) || Math.abs(Number(pd.usd) - Number(d.usd)) > 0.004;
        } catch {
          changed = true;
        }
      }
      if (changed) hist.run(id, ts, Number(raw.price) || 0, d.usd, d.rubPerUsd);
    }
    if (replace) db.prepare('DELETE FROM catalog WHERE updated_at < ?').run(ts);
    if (replace) db.prepare('DELETE FROM price_history WHERE ts < ?').run(ts - 90 * 86400_000);
  });
  invalidateCatalog();
  return { added, updated };
}

export async function fullCatalogScan(log = console.log) {
  const started = Date.now();
  const wasEmpty = catalogCount() === 0;
  const { accounts, total, slices, complete } = await site.fetchFullCatalog(log);
  const ts = Date.now();
  // Неполный обход не должен удалять лоты, которых просто не было в полученных срезах.
  const { added, updated } = upsertCatalog(accounts, ts, { replace: complete, initial: wasEmpty });
  setMeta('last_full_scan_at', String(ts));
  setMeta('last_full_scan_at_ms', String(Date.now()));
  setMeta('last_scan_complete', complete ? '1' : '0');
  setMeta('catalog_last_total', String(total || accounts.length));
  setMeta('last_scan_ms', String(Date.now() - started));
  setMeta('delta_cursor', new Date(started - 60_000).toISOString());
  db.prepare('INSERT OR IGNORE INTO detail_queue (account_id, priority, added_at) SELECT id, 0, ? FROM catalog WHERE detail_at IS NULL').run(ts);
  db.prepare('DELETE FROM detail_queue WHERE account_id NOT IN (SELECT id FROM catalog)').run();
  if (!complete) log(`[scan] обход неполный (${slices} срезов) — отсутствующие в выдаче лоты не удаляю`);
  log(`[scan] каталог: ${accounts.length} из ${total}, +${added} новых, обновлено ${updated}, ${Math.round((Date.now() - started) / 1000)} c`);
  emitEvent('catalog', { count: accounts.length });
  return { accounts: accounts.length, total, added, updated, ts, slices, complete };
}

export async function pollNewListings(log = console.log) {
  const now = Date.now();
  const cursor = getMeta('delta_cursor') || new Date(now - 60_000).toISOString();
  const res = await site.fetchNewAccounts(cursor, log);
  if (res.overflow) return { overflow: true, added: 0, received: 0 };
  const { added, updated } = upsertCatalog(res.accounts, now, { replace: false });
  setMeta('delta_cursor', new Date(now - 60_000).toISOString());
  setMeta('last_poll_at', String(now));
  if (added > 0) emitEvent('catalog', { count: catalogCount(), added });
  return { overflow: false, received: res.accounts.length, added, updated };
}

export function enqueueDetail(accountId, priority = 10) {
  const need = db.prepare('SELECT 1 AS x FROM catalog WHERE id = ? AND detail_at IS NULL').get(Number(accountId));
  if (!need) return;
  db.prepare(
    'INSERT INTO detail_queue (account_id, priority, added_at) VALUES (?,?,?) ON CONFLICT(account_id) DO UPDATE SET priority = MAX(priority, excluded.priority)'
  ).run(Number(accountId), priority, Date.now());
}

// Подтягивает country/steam_guard по /api/accounts/id/<id> — для фильтров и красивых карточек.
export async function processDetailQueue(limit = 3, log = console.log) {
  const rows = db
    .prepare(
      'SELECT q.account_id FROM detail_queue q JOIN catalog c ON c.id = q.account_id WHERE c.detail_at IS NULL ORDER BY q.priority DESC, q.added_at ASC LIMIT ?'
    )
    .all(limit);
  let done = 0;
  for (const { account_id: id } of rows) {
    try {
      const d = await site.fetchAccountDetail(id);
      const guard = d?.steam_guard ?? null,
        country = d?.country ?? null;
      db.prepare('UPDATE catalog SET country = ?, steam_guard = ?, detail_at = ? WHERE id = ?').run(country, guard, Date.now(), id);
      db.prepare('DELETE FROM detail_queue WHERE account_id = ?').run(id);
      done += 1;
    } catch (e) {
      db.prepare('DELETE FROM detail_queue WHERE account_id = ?').run(id);
      log(`[detail] #${id}: ${e.message}`);
    }
  }
  if (done > 0) invalidateCatalog();
  return done;
}

// ---------------- матчи / уведомления ----------------
export function filtersForUser(user) {
  const p = activePresetFor(user);
  return p ? presetFilters(p) : normalizeFilters({});
}
export function computeMatches(user, filters = null) {
  const f = filters || filtersForUser(user);
  return matchCatalog(loadCatalog(), f, getRates(), Date.now());
}
export function syncUserMatches(userId, { announce = true } = {}) {
  const user = getUserById(userId);
  if (!user) return { matches: [], fresh: [] };
  const matches = computeMatches(user);
  const next = new Set(matches.map((m) => m.id));
  const prev = new Set(
    db
      .prepare('SELECT account_id FROM user_matches WHERE user_id = ?')
      .all(userId)
      .map((r) => r.account_id)
  );
  const now = Date.now();
  const fresh = [];
  tx(() => {
    const del = db.prepare('DELETE FROM user_matches WHERE user_id = ? AND account_id = ?');
    const ins = db.prepare('INSERT INTO user_matches (user_id, account_id, matched_at, notified_at) VALUES (?,?,?,NULL)');
    for (const id of prev) if (!next.has(id)) del.run(userId, id);
    for (const m of matches)
      if (!prev.has(m.id)) {
        ins.run(userId, m.id, now);
        fresh.push(m);
      }
  });
  for (const m of fresh) enqueueDetail(m.id, 10);
  if (announce)
    for (const m of fresh)
      addNotification(
        'match',
        'Новый подходящий аккаунт #' + m.id,
        (m.persona || '—') + ' · ' + fmtNum(m.price, 0) + ' ₽ · $' + fmtNum(m.usd, 2) + ' · ' + (m.rubPerUsd == null ? '—' : fmtNum(m.rubPerUsd, 1) + ' ₽/$'),
        { accountId: m.id }
      );
  return { matches, fresh };
}

// Новые совпадения не отправляются наружу: интерфейс сам обновляется по SSE и сравнивает список.
export function recomputeMatches(log = () => {}, onlyUserId = null) {
  try {
    checkWatchlist(log);
  } catch (e) {
    log('[watch] ' + e.message);
  }
  const users = onlyUserId
    ? [getUserById(onlyUserId)].filter(Boolean)
    : db.prepare('SELECT * FROM users WHERE onboarded = 1 AND active_preset_id IS NOT NULL').all();
  for (const u of users) {
    try {
      syncUserMatches(u.id);
      emitEvent('matches', { userId: u.id });
    } catch (e) {
      log(`[matches] user ${u.id}: ${e.message}`);
    }
  }
}

// ---------------- watchlist / метки ----------------
export function listMarks() {
  const out = {};
  for (const r of db.prepare('SELECT account_id, state FROM marks').all()) out[r.account_id] = r.state;
  return out;
}
export function setMark(accountId, state) {
  const id = Number(accountId);
  if (!state) db.prepare('DELETE FROM marks WHERE account_id = ?').run(id);
  else
    db.prepare(
      'INSERT INTO marks (account_id, state, updated_at) VALUES (?,?,?) ON CONFLICT(account_id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at'
    ).run(id, String(state), Date.now());
  return listMarks();
}
export function listWatchlist(userId) {
  const rows = db.prepare('SELECT * FROM watchlist ORDER BY created_at DESC').all();
  const byId = new Map(loadCatalog().map((r) => [Number(r.id), r]));
  const rates = getRates();
  const u = getUserById(userId) || null;
  const f = u ? filtersForUser(u) : normalizeFilters({});
  return rows.map((w) => {
    const raw = byId.get(Number(w.account_id));
    const watch = { target_price: w.target_price, note: w.note || '', last_price: w.last_price, last_balance: w.last_balance, created_at: w.created_at };
    if (!raw) return { id: w.account_id, missing: true, persona: '#' + w.account_id, watch };
    const d = derive(raw, rates);
    return { ...viewAccount(raw, d, f), watch, targetHit: w.target_price != null && Number(raw.price) <= Number(w.target_price) };
  });
}
export function addWatch(accountId, { targetPrice = null, note = '' } = {}) {
  const id = Number(accountId);
  const raw = loadCatalog().find((r) => Number(r.id) === id);
  if (!raw) return { ok: false, error: 'not_found' };
  const d = derive(raw, getRates());
  db.prepare(
    'INSERT INTO watchlist (account_id, target_price, note, last_price, last_balance, created_at, updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(account_id) DO UPDATE SET target_price = excluded.target_price, note = excluded.note, updated_at = excluded.updated_at'
  ).run(id, targetPrice === '' || targetPrice == null ? null : Number(targetPrice), String(note || ''), Number(raw.price) || 0, d.usd, Date.now(), Date.now());
  return { ok: true };
}
export function removeWatch(accountId) {
  db.prepare('DELETE FROM watchlist WHERE account_id = ?').run(Number(accountId));
  return { ok: true };
}
export function checkWatchlist(log = () => {}) {
  const rows = db.prepare('SELECT * FROM watchlist').all();
  if (!rows.length) return 0;
  const byId = new Map(loadCatalog().map((r) => [Number(r.id), r]));
  const rates = getRates();
  let sent = 0;
  for (const w of rows) {
    const raw = byId.get(Number(w.account_id));
    if (!raw) {
      if (w.last_price != null) {
        addNotification('watch', 'Аккаунт #' + w.account_id + ' пропал из каталога', 'Больше нет в текущем каталоге — возможно, куплен.', {
          accountId: Number(w.account_id),
        });
        sent += 1;
        db.prepare('UPDATE watchlist SET last_price = NULL, last_balance = NULL, updated_at = ? WHERE account_id = ?').run(Date.now(), w.account_id);
      }
      continue;
    }
    const d = derive(raw, rates);
    const price = Number(raw.price) || 0;
    const usd = d.usd || 0;
    if (w.last_price != null) {
      if (price < Number(w.last_price) - 0.001) {
        addNotification('watch', 'Цена снижена: #' + w.account_id, 'Было ' + fmtNum(w.last_price, 0) + ' ₽ → стало ' + fmtNum(price, 0) + ' ₽', {
          accountId: Number(w.account_id),
        });
        sent += 1;
      }
      if (w.target_price != null && price <= Number(w.target_price) && Number(w.last_price) > Number(w.target_price)) {
        addNotification('watch', 'Цель по цене достигнута: #' + w.account_id, 'Цена ' + fmtNum(price, 0) + ' ₽ ≤ цели ' + fmtNum(w.target_price, 0) + ' ₽', {
          accountId: Number(w.account_id),
        });
        sent += 1;
      }
      if (w.last_balance != null && usd > Number(w.last_balance) + 0.01) {
        addNotification('watch', 'Баланс вырос: #' + w.account_id, 'USD ' + fmtNum(w.last_balance, 2) + ' → ' + fmtNum(usd, 2), {
          accountId: Number(w.account_id),
        });
        sent += 1;
      }
    }
    db.prepare('UPDATE watchlist SET last_price = ?, last_balance = ?, updated_at = ? WHERE account_id = ?').run(price, usd, Date.now(), w.account_id);
  }
  return sent;
}

// ---------------- NFA-аккаунты пользователя ----------------
export function listNfaAccounts(userId) {
  const rows = db.prepare('SELECT * FROM nfa_accounts WHERE user_id = ? ORDER BY priority ASC, id ASC').all(userId);
  return rows.map((r) => {
    const plain = revealToken(r.token);
    if (plain && !isProtectedToken(r.token)) {
      try {
        db.prepare('UPDATE nfa_accounts SET token = ? WHERE id = ?').run(protectToken(plain), r.id);
      } catch {
        /* ignore */
      }
    }
    return { ...r, token: plain };
  });
}
export function publicAccount(a) {
  const { token, ...rest } = a;
  return { ...rest, token_tail: token ? String(token).slice(-6) : '' };
}
export function siteUsername(me) {
  const u = me?.user ?? me ?? {};
  return String(u.username || u.display_name || u.name || (u.email ? String(u.email).split('@')[0] : '') || '').trim();
}

export async function refreshNfaAccounts(userId, { log = () => {} } = {}) {
  const rows = listNfaAccounts(userId);
  for (const a of rows) {
    try {
      const me = await site.userMe(a.token);
      const username = siteUsername(me) || a.site_username || '';
      const email = String(me?.email || a.site_email || '');
      const balance = Number(me?.balance ?? 0) || 0;
      db.prepare(
        "UPDATE nfa_accounts SET site_username = ?, site_email = ?, balance = ?, token_invalid = 0, last_check_at = ?, last_error = '' WHERE id = ?"
      ).run(username, email, balance, Date.now(), a.id);
    } catch (e) {
      if (e.status === 401 || e.status === 403) {
        db.prepare('UPDATE nfa_accounts SET token_invalid = 1, last_error = ?, last_check_at = ? WHERE id = ?').run('Токен недействителен', Date.now(), a.id);
      } else {
        log(`[accounts] #${a.id}: ${e.message}`);
      }
    }
  }
  emitEvent('accounts', { userId });
  return listNfaAccounts(userId);
}

export async function addNfaAccount(userId, rawToken) {
  const token = String(rawToken || '').trim();
  if (!token || token.length < 20 || /\s/.test(token)) throw new Error('Похоже, это не user_token. Скопируйте значение user_token из localStorage сайта.');
  const allRows = db.prepare('SELECT id, user_id, token FROM nfa_accounts').all();
  const other = allRows.find((r) => revealToken(r.token) === token);
  if (other && other.user_id !== userId) throw new Error('Этот NFA-аккаунт уже привязан к другому профилю.');
  const me = await site.userMe(token); // бросит SiteError(401) если токен неверный
  const username = siteUsername(me) || 'NFA-аккаунт';
  const balance = Number(me?.balance ?? 0) || 0;
  const email = String(me?.email || '');
  if (other) {
    db.prepare('UPDATE nfa_accounts SET site_username = ?, site_email = ?, balance = ?, token_invalid = 0, last_check_at = ? WHERE id = ?').run(
      username,
      email,
      balance,
      Date.now(),
      other.id
    );
    const recExisting = db.prepare('SELECT * FROM nfa_accounts WHERE id = ?').get(other.id);
    return { ...recExisting, token };
  }
  const info = db
    .prepare('INSERT INTO nfa_accounts (user_id, token, site_username, site_email, balance, priority, added_at, last_check_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(userId, protectToken(token), username, email, balance, 100, Date.now(), Date.now());
  emitEvent('accounts', { userId });
  const rec = db.prepare('SELECT * FROM nfa_accounts WHERE id = ?').get(Number(info.lastInsertRowid));
  return { ...rec, token };
}

export async function updateNfaAccountToken(userId, id, rawToken) {
  const row = db.prepare('SELECT * FROM nfa_accounts WHERE id = ? AND user_id = ?').get(Number(id), userId);
  if (!row) throw new Error('Аккаунт не найден');
  const token = String(rawToken || '').trim();
  if (!token || token.length < 20 || /\s/.test(token)) throw new Error('Похоже, это не user_token.');
  const allRows = db.prepare('SELECT id, user_id, token FROM nfa_accounts').all();
  const other = allRows.find((r) => Number(r.id) !== Number(id) && revealToken(r.token) === token);
  if (other && other.user_id !== userId) throw new Error('Этот токен уже привязан к другому профилю.');
  const me = await site.userMe(token);
  db.prepare(
    "UPDATE nfa_accounts SET token = ?, site_username = ?, site_email = ?, balance = ?, token_invalid = 0, last_error = '', last_check_at = ? WHERE id = ?"
  ).run(
    protectToken(token),
    siteUsername(me) || row.site_username || 'NFA-аккаунт',
    String(me?.email || row.site_email || ''),
    Number(me?.balance ?? 0) || 0,
    Date.now(),
    id
  );
  const rec = db.prepare('SELECT * FROM nfa_accounts WHERE id = ?').get(id);
  return { ...rec, token };
}

export function updateNfaAccountPriority(userId, id, priority) {
  const p = Math.max(1, Math.min(999, Math.round(Number(priority) || 100)));
  db.prepare('UPDATE nfa_accounts SET priority = ? WHERE id = ? AND user_id = ?').run(p, Number(id), userId);
  const r = db.prepare('SELECT * FROM nfa_accounts WHERE id = ? AND user_id = ?').get(Number(id), userId) || null;
  return r ? { ...r, token: revealToken(r.token) } : null;
}
export function removeNfaAccount(userId, id) {
  const r = db.prepare('DELETE FROM nfa_accounts WHERE id = ? AND user_id = ?').run(Number(id), userId);
  return r.changes > 0;
}

// ---------------- ежедневный бонус ----------------
export async function runBonusForUser(userId, { log = () => {} } = {}) {
  const user = getUserById(userId);
  if (!user) return { claimed: 0, total: 0 };
  const accounts = listNfaAccounts(userId);
  let claimed = 0,
    total = 0;
  const today = dayInTz(Date.now(), user.tz || config.defaultTz);
  for (const a of accounts) {
    const name = a.site_username || 'NFA-аккаунт';
    try {
      const c = await site.getCommunity(a.token);
      const d = c?.daily_bonus;
      if (!d) continue;
      if (d.enabled === false) {
        db.prepare('UPDATE nfa_accounts SET bonus_status = ?, bonus_day = ? WHERE id = ?').run('disabled', today, a.id);
        continue;
      }
      if (d.claimed_today) {
        db.prepare('UPDATE nfa_accounts SET bonus_status = ?, bonus_day = ?, bonus_streak = ?, bonus_at = ? WHERE id = ?').run(
          'already-claimed',
          today,
          Number(d.streak || a.bonus_streak || 0),
          Date.now(),
          a.id
        );
        continue;
      }
      const res = await site.claimDailyBonus(a.token);
      if (res?.ok) {
        const amt = Number(res.amount || d.next_amount || 0);
        db.prepare('UPDATE nfa_accounts SET bonus_status = ?, bonus_day = ?, bonus_streak = ?, bonus_at = ?, token_invalid = 0 WHERE id = ?').run(
          'claimed',
          today,
          Number(res.streak || d.next_streak || 0),
          Date.now(),
          a.id
        );
        db.prepare('INSERT INTO bonus_log (user_id, nfa_account_id, amount, ok, message, ts) VALUES (?,?,?,?,?,?)').run(
          userId,
          a.id,
          amt,
          1,
          'claimed',
          Date.now()
        );
        claimed += 1;
        total += amt;
        emitEvent('bonus', { userId, accountId: a.id, amount: amt });
      } else {
        db.prepare('UPDATE nfa_accounts SET bonus_status = ?, bonus_day = ?, bonus_at = ? WHERE id = ?').run('claim-failed', today, Date.now(), a.id);
        db.prepare('INSERT INTO bonus_log (user_id, nfa_account_id, amount, ok, message, ts) VALUES (?,?,?,?,?,?)').run(
          userId,
          a.id,
          0,
          0,
          res?.message || 'claim failed',
          Date.now()
        );
        log(`[bonus] ${name}: ${res?.message || 'не удалось'}`);
      }
      await sleep(160);
    } catch (e) {
      if (e.status === 401 || e.status === 403) {
        db.prepare('UPDATE nfa_accounts SET token_invalid = 1, last_error = ?, bonus_status = ? WHERE id = ?').run(
          'Токен недействителен',
          'token-invalid',
          a.id
        );
      } else {
        log(`[bonus] ${name}: ${e.message}`);
        await sleep(300);
      }
    }
  }
  emitEvent('accounts', { userId });
  return { claimed, total };
}

// ---------------- покупка через внутренний checkout сайта (бесплатно, user_token) ----------------
export function refundsTodayByAccount(userId, tz = config.defaultTz) {
  const today = dayInTz(Date.now(), tz);
  const map = new Map();
  const set = new Set();
  try {
    const items = db
      .prepare('SELECT nfa_account_id, order_id, item_id, refunded_at FROM order_items WHERE user_id = ? AND refunded_at IS NOT NULL')
      .all(userId);
    for (const it of items) {
      const t = Date.parse(it.refunded_at);
      if (Number.isFinite(t) && dayInTz(t, tz) === today) {
        const k = `${it.nfa_account_id}:${it.item_id}`;
        if (!set.has(k)) {
          set.add(k);
          map.set(it.nfa_account_id, (map.get(it.nfa_account_id) || 0) + 1);
        }
      }
    }
    const reqs = db.prepare("SELECT nfa_account_id, item_id, created_at FROM refund_requests WHERE user_id = ? AND status IN ('ok','submitted')").all(userId);
    for (const q of reqs) {
      if (dayInTz(q.created_at, tz) === today) {
        const k = `${q.nfa_account_id}:${q.item_id}`;
        if (!set.has(k)) {
          set.add(k);
          map.set(q.nfa_account_id, (map.get(q.nfa_account_id) || 0) + 1);
        }
      }
    }
  } catch {
    /* таблицы могут быть пустыми */
  }
  return map;
}

function purchaseSnapshot(raw) {
  const games = Array.isArray(raw.games) ? raw.games.map((g) => ({ appid: g.appid, hours: g.hours, hours_2_weeks: g.hours_2_weeks })) : [];
  return {
    cs2: raw.cs2,
    dota: raw.dota,
    games,
    country: raw.country ?? null,
    wallet_currency: raw.wallet_currency ?? null,
    wallet_balance: raw.wallet_balance ?? null,
    persona_name: raw.persona_name,
    level: raw.level,
    game_count: raw.game_count,
    total_hours: raw.total_hours,
    last_online: raw.last_online,
    last_played: raw.last_played,
    cs2_prime: raw.cs2_prime,
    vac_banned: raw.vac_banned,
    community_banned: raw.community_banned,
    limited: raw.limited,
    lockdown: raw.lockdown,
    force_password_change: raw.force_password_change,
    parental_lock: raw.parental_lock,
    steam_guard: raw.steam_guard ?? null,
    has_payment_method: raw.has_payment_method,
  };
}

export async function previewBuyers(userId, accountId, { log = () => {} } = {}) {
  const raw = loadCatalog().find((r) => Number(r.id) === Number(accountId));
  if (!raw) return { ok: false, error: 'not_found', message: 'Аккаунт уже недоступен в каталоге.' };
  await refreshNfaAccounts(userId, { log });
  const user = getUserById(userId);
  const accounts = listNfaAccounts(userId).filter((a) => !a.token_invalid);
  if (!accounts.length) return { ok: false, error: 'no_buyer_accounts', message: 'Нет рабочих NFA-аккаунтов — добавь token в разделе NFA-аккаунты.' };
  const price = Number(raw.price) || 0;
  const refunds = refundsTodayByAccount(userId, user?.tz || config.defaultTz);
  const ranked = rankBuyers(accounts, price, refunds);
  const rank = new Map(ranked.map((a, i) => [Number(a.id), i]));
  const choices = accounts
    .map((a) => ({
      ...publicAccount(a),
      eligible: Number(a.balance) >= price,
      refundsToday: refunds.get(a.id) || 0,
      rank: rank.has(Number(a.id)) ? rank.get(Number(a.id)) : null,
    }))
    .sort((a, b) => (a.rank == null ? 999 : a.rank) - (b.rank == null ? 999 : b.rank) || Number(b.balance) - Number(a.balance));
  return { ok: true, accountId: Number(raw.id), price, choices, autoBuyerId: ranked[0]?.id || null, noFunds: !ranked.length };
}

export async function buyCatalogAccount(userId, accountId, opts = {}) {
  const flightKey = userId + ':' + accountId;
  if (buyInFlight.has(flightKey)) return { ok: false, error: 'in_flight', message: 'Покупка этого лота уже оформляется.' };
  buyInFlight.add(flightKey);
  try {
    return await buyCatalogAccountFlow(userId, accountId, opts);
  } finally {
    buyInFlight.delete(flightKey);
  }
}

async function buyCatalogAccountFlow(userId, accountId, { confirm = false, confirmationToken = null, buyerAccountId = null, log = () => {} } = {}) {
  const user = getUserById(userId);
  if (!user) return { ok: false, error: 'no_user' };
  const raw = loadCatalog().find((r) => Number(r.id) === Number(accountId));
  if (!raw) return { ok: false, error: 'not_found', message: 'Аккаунт уже недоступен в каталоге.' };
  await refreshNfaAccounts(userId, { log });
  const accounts = listNfaAccounts(userId).filter((a) => !a.token_invalid);
  if (!accounts.length) return { ok: false, error: 'no_buyer_accounts', message: 'Нет рабочих NFA-аккаунтов. Добавьте user_token в разделе NFA-аккаунты.' };
  const refundsToday = refundsTodayByAccount(userId, user.tz || config.defaultTz);
  const ranked = rankBuyers(accounts, Number(raw.price), refundsToday);
  let buyer;
  if (buyerAccountId != null) {
    buyer = accounts.find((a) => Number(a.id) === Number(buyerAccountId));
    if (!buyer) return { ok: false, error: 'buyer_not_found', message: 'Выбранный NFA-аккаунт не найден или токен недействителен.' };
    if (Number(buyer.balance) < Number(raw.price))
      return {
        ok: false,
        error: 'no_funds',
        price: Number(raw.price),
        maxBalance: Number(buyer.balance || 0),
        message: 'На выбранном аккаунте не хватает баланса: нужно ' + fmtNum(raw.price, 0) + ' ₽.',
      };
  } else if (!ranked.length) {
    const best = [...accounts].sort((a, b) => Number(b.balance) - Number(a.balance))[0];
    return {
      ok: false,
      error: 'no_funds',
      price: Number(raw.price),
      maxBalance: Number(best?.balance || 0),
      message: `Ни на одном привязанном аккаунте не хватает баланса: нужно ${fmtNum(raw.price, 0)} ₽, максимум ${fmtNum(best?.balance || 0, 0)} ₽.`,
    };
  } else buyer = ranked[0];
  const body = { account_ids: [Number(raw.id)], seen: { [raw.id]: purchaseSnapshot(raw) } };
  if (confirm) {
    body.confirm = true;
    if (confirmationToken) body.confirmation_token = confirmationToken;
  }
  try {
    const res = await site.createOrder(buyer.token, body);
    const orderId = res?.order_id ?? res?.orderId ?? res?.id ?? null;
    if (orderId) {
      try {
        await refreshOrdersForUser(userId, { log });
      } catch {
        /* ignore */
      }
    }
    emitEvent('purchase', { userId, orderId, accountId: raw.id });
    return {
      ok: true,
      orderId,
      orderUrl: orderId ? `${config.baseUrl}/dashboard/orders/${orderId}` : null,
      buyer: publicAccount(buyer),
      selection: {
        accountId: buyer.id,
        name: buyer.site_username,
        balance: buyer.balance,
        priority: buyer.priority,
        refundsToday: refundsToday.get(buyer.id) || 0,
      },
    };
  } catch (e) {
    const d = e.data || null;
    if (e.status === 409 && d?.requires_confirmation) {
      return {
        ok: false,
        requiresConfirmation: true,
        confirmationToken: d.confirmation_token || d.confirmationToken || null,
        playing: d.playing || [],
        restricted: d.restricted || [],
        changed: d.changed || [],
        buyer: publicAccount(buyer),
      };
    }
    log(`[buy] #${accountId}: ${e.message}`);
    return { ok: false, error: e.status === 401 ? 'token_invalid' : 'site_error', message: e.message || 'Сайт не принял заказ' };
  }
}
// ---------------- заказы / гарантия / возвраты ----------------
function toMs(v) {
  if (!v) return null;
  if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

export function listOrdersForUser(userId) {
  const orders = db
    .prepare(
      'SELECT id, user_id, nfa_account_id, order_id, status, total, created_at, updated_at FROM orders WHERE user_id = ? ORDER BY updated_at DESC, id DESC'
    )
    .all(userId);
  const items = db
    .prepare(
      'SELECT id, user_id, nfa_account_id, order_id, item_id, account_id, persona, price, status, live_status, checked_at, login, password, account_key, refunded_at, dead_notified_at, warranty_at, warranty_notified_at, note FROM order_items WHERE user_id = ? ORDER BY id DESC'
    )
    .all(userId);
  const attachments = db
    .prepare(
      'SELECT a.id, a.order_item_id, a.name, a.mime, a.created_at FROM order_attachments a JOIN order_items i ON i.id = a.order_item_id WHERE i.user_id = ? ORDER BY a.id DESC'
    )
    .all(userId);
  return { orders, items, attachments };
}

function upsertOrderForApi(userId, nfaId, o, detail) {
  const od = (detail && (detail.order || detail)) || o || {};
  const orderId = od.id ?? o?.id;
  if (orderId === undefined || orderId === null) return;
  const items = Array.isArray(od.items) ? od.items : Array.isArray(detail?.items) ? detail.items : Array.isArray(o?.items) ? o.items : [];
  const ts = Date.now();
  const orderStatus = od.status ?? o?.status ?? null;
  const total = Number(od.total ?? o?.total ?? 0) || null;
  const createdAt = toMs(od.created_at ?? o?.created_at) ?? ts;
  db.prepare(
    `INSERT INTO orders (user_id, nfa_account_id, order_id, status, total, created_at, updated_at, raw) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(nfa_account_id, order_id) DO UPDATE SET status = excluded.status, total = excluded.total, updated_at = excluded.updated_at, raw = excluded.raw`
  ).run(userId, nfaId, String(orderId), orderStatus, total, createdAt, ts, JSON.stringify(od));
  for (const it of items) {
    const itemId = it?.id ?? it?.item_id;
    if (itemId === undefined || itemId === null) continue;
    const warrantyAt = toMs(
      it?.warranty_expires_at ??
        it?.warranty_until ??
        it?.warranty_expires ??
        it?.warranty_end ??
        it?.guarantee_until ??
        od?.warranty_expires_at ??
        o?.warranty_expires_at ??
        null
    );
    db.prepare(
      `INSERT INTO order_items (user_id, nfa_account_id, order_id, item_id, account_id, persona, price, status, live_status, checked_at, login, password, account_key, refunded_at, warranty_at, note, raw) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(nfa_account_id, item_id) DO UPDATE SET order_id = excluded.order_id, account_id = excluded.account_id, persona = excluded.persona, price = excluded.price, status = excluded.status, live_status = excluded.live_status, checked_at = excluded.checked_at, login = COALESCE(excluded.login, order_items.login), password = COALESCE(excluded.password, order_items.password), account_key = COALESCE(excluded.account_key, order_items.account_key), refunded_at = excluded.refunded_at, warranty_at = COALESCE(excluded.warranty_at, order_items.warranty_at), raw = excluded.raw`
    ).run(
      userId,
      nfaId,
      String(orderId),
      String(itemId),
      it?.account_id ?? null,
      String(it?.persona_name ?? it?.bought_game ?? it?.name ?? ''),
      Number(it?.price ?? 0) || null,
      it?.status ?? orderStatus,
      it?.live_status ?? it?.check_status ?? null,
      toMs(it?.checked_at) ?? null,
      it?.login ?? it?.steam_login ?? null,
      it?.password ?? it?.steam_password ?? null,
      it?.account_key ?? it?.key ?? null,
      it?.refunded_at ?? null,
      warrantyAt,
      it?.note ?? null,
      JSON.stringify(it || {})
    );
  }
}

export async function refreshOrdersForUser(userId, { log = () => {}, details = true } = {}) {
  const accounts = listNfaAccounts(userId);
  for (const a of accounts) {
    try {
      const list = [];
      for (let pg = 1; pg <= 50; pg += 1) {
        let payload;
        try {
          payload = await site.getOrders(a.token, { page: pg, limit: 1000 });
        } catch (e) {
          if (pg === 1) payload = await site.getOrders(a.token);
          else break;
        }
        const arr = Array.isArray(payload?.orders) ? payload.orders : Array.isArray(payload) ? payload : [];
        list.push(...arr);
        if (pg >= (Number(payload?.pages) || 1)) break;
      }
      const sorted = [...list].sort((x, y) => Number(y.id || 0) - Number(x.id || 0));
      let detailCount = 0;
      for (const o of sorted) {
        let detail = null;
        if (details && detailCount < 25) {
          try {
            detail = await site.getOrderDetail(a.token, o.id);
            detailCount += 1;
          } catch {
            /* ignore */
          }
        }
        upsertOrderForApi(userId, a.id, o, detail);
      }
    } catch (e) {
      if (e.status === 401 || e.status === 403) {
        db.prepare('UPDATE nfa_accounts SET token_invalid = 1, last_error = ? WHERE id = ?').run('Токен недействителен', a.id);
      } else log(`[orders] ${a.site_username || a.id}: ${e.message}`);
    }
  }
  checkWarrantyAlerts(userId, log);
  return listOrdersForUser(userId);
}

export function checkWarrantyAlerts(userId, log = () => {}) {
  const now = Date.now();
  const rows = db
    .prepare(
      "SELECT * FROM order_items WHERE user_id = ? AND warranty_at IS NOT NULL AND warranty_at > ? AND warranty_at <= ? AND warranty_notified_at IS NULL AND (live_status IS NULL OR live_status != 'dead')"
    )
    // Ловим и недавно истёкшие гарантии: приложение могло быть закрыто в последний час.
    .all(userId, now - 24 * 60 * 60_000, now + 60 * 60_000);
  for (const r of rows) {
    const expired = r.warranty_at <= now;
    const mins = Math.max(0, Math.round(Math.abs(r.warranty_at - now) / 60000));
    addNotification(
      'warranty',
      (expired ? 'Гарантия истекла: заказ #' : 'Гарантия заканчивается: заказ #') + r.order_id,
      (r.persona || '—') + ' · ' + (expired ? 'истекла ' + mins + ' мин назад' : 'осталось ' + mins + ' мин'),
      { orderItemId: r.id }
    );
    db.prepare('UPDATE order_items SET warranty_notified_at = ? WHERE id = ?').run(now, r.id);
    log('[warranty] #' + r.id + (expired ? ' истекла' : ' скоро истекает'));
  }
  return rows.length;
}

export async function refreshOneOrder(userId, orderItemId) {
  const row = db
    .prepare(`SELECT i.*, a.token FROM order_items i JOIN nfa_accounts a ON a.id = i.nfa_account_id WHERE i.id = ? AND i.user_id = ?`)
    .get(Number(orderItemId), userId);
  if (!row) return { ok: false, error: 'Позиция заказа не найдена.' };
  try {
    const detail = await site.getOrderDetail(revealToken(row.token), row.order_id);
    upsertOrderForApi(userId, row.nfa_account_id, { id: row.order_id }, detail);
    checkWarrantyAlerts(userId);
    notifyOrderUpdates(userId);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message || 'Не удалось обновить заказ' };
  }
}

function normalizeCandidates(res) {
  const arr = Array.isArray(res) ? res : res?.accounts || res?.items || res?.candidates || res?.results || res?.data || [];
  return (Array.isArray(arr) ? arr : []).map((x) => ({
    accountId: x.account_id ?? x.accountId ?? x.id,
    persona: x.persona_name ?? x.persona ?? x.name ?? '',
    price: Number(x.price ?? 0),
    balance: Number(x.balance ?? x.wallet_balance ?? 0),
    level: x.level ?? null,
    raw: x,
  }));
}
export async function getReplacementCandidates(userId, orderItemId, search = '') {
  const row = db
    .prepare(`SELECT i.*, a.token FROM order_items i JOIN nfa_accounts a ON a.id = i.nfa_account_id WHERE i.id = ? AND i.user_id = ?`)
    .get(Number(orderItemId), userId);
  if (!row) return { ok: false, error: 'Позиция заказа не найдена.' };
  try {
    const res = await site.replacementCandidates(revealToken(row.token), row.item_id, search);
    return { ok: true, candidates: normalizeCandidates(res), raw: res };
  } catch (e) {
    return { ok: false, error: e.message || 'Не удалось получить кандидатов' };
  }
}
export async function performReplacement(userId, orderItemId, accountId, note = '') {
  const row = db
    .prepare(`SELECT i.*, a.token FROM order_items i JOIN nfa_accounts a ON a.id = i.nfa_account_id WHERE i.id = ? AND i.user_id = ?`)
    .get(Number(orderItemId), userId);
  if (!row) return { ok: false, error: 'Позиция заказа не найдена.' };
  try {
    const res = await site.replaceOrderItem(revealToken(row.token), row.item_id, Number(accountId), note);
    addNotification('order', 'Замена запрошена: позиция #' + row.item_id, 'Заказ #' + row.order_id + '. Замена отправлена на сайт.', { orderItemId: row.id });
    try {
      await refreshOneOrder(userId, row.id);
    } catch {
      /* ignore */
    }
    return { ok: true, result: res || null };
  } catch (e) {
    return { ok: false, error: e.message || 'Сайт не принял запрос на замену' };
  }
}
export function setOrderNote(userId, orderItemId, note) {
  db.prepare('UPDATE order_items SET note = ? WHERE id = ? AND user_id = ?').run(String(note || '').slice(0, 1000), Number(orderItemId), userId);
  return { ok: true };
}

export async function checkOrdersForUser(userId, { log = () => {} } = {}) {
  const accounts = listNfaAccounts(userId).filter((a) => !a.token_invalid);
  const pending = new Set();
  for (const a of accounts) {
    try {
      await site.startOrdersCheck(a.token);
      pending.add(a);
    } catch (e) {
      if (e.status === 401) db.prepare('UPDATE nfa_accounts SET token_invalid = 1, last_error = ? WHERE id = ?').run('Токен недействителен', a.id);
      else log(`[orders/check] ${a.site_username || a.id}: ${e.message}`);
    }
  }
  const deadline = Date.now() + 75_000;
  while (pending.size && Date.now() < deadline) {
    for (const a of [...pending]) {
      try {
        const st = await site.getOrdersCheck(a.token);
        if (!st?.running) pending.delete(a);
      } catch {
        pending.delete(a);
      }
    }
    if (pending.size) await sleep(2000);
  }
  await refreshOrdersForUser(userId, { log });
  notifyOrderUpdates(userId);
  return { ok: true, accounts: accounts.length };
}

export function notifyOrderUpdates(userId) {
  emitEvent('orders', { userId });
}

export async function performRefund(userId, orderItemId) {
  const user = getUserById(userId);
  if (!user) return { ok: false, error: 'no_user' };
  const row = db
    .prepare(`SELECT i.*, a.token, a.site_username FROM order_items i JOIN nfa_accounts a ON a.id = i.nfa_account_id WHERE i.id = ? AND i.user_id = ?`)
    .get(Number(orderItemId), userId);
  if (!row) return { ok: false, error: 'Позиция заказа не найдена.' };
  if (row.refunded_at) return { ok: false, error: 'Возврат уже оформлен.' };
  const flightKey = userId + ':' + row.id;
  if (refundInFlight.has(flightKey)) return { ok: false, error: 'in_flight', message: 'Возврат по этой позиции уже отправляется.' };
  refundInFlight.add(flightKey);
  const now = Date.now();
  try {
    try {
      const res = await site.refundOrderItem(revealToken(row.token), row.item_id);
      db.prepare(
        'INSERT INTO refund_requests (user_id, nfa_account_id, order_id, item_id, status, created_at, updated_at, error) VALUES (?,?,?,?,?,?,?,?)'
      ).run(userId, row.nfa_account_id, String(row.order_id), String(row.item_id), 'ok', now, now, '');
      db.prepare('UPDATE order_items SET dead_notified_at = COALESCE(dead_notified_at, ?) WHERE id = ?').run(now, row.id);
      try {
        await refreshOrdersForUser(userId, { log: () => {} });
      } catch {
        /* ignore */
      }
      return { ok: true, result: res || null };
    } catch (e) {
      db.prepare(
        'INSERT INTO refund_requests (user_id, nfa_account_id, order_id, item_id, status, created_at, updated_at, error) VALUES (?,?,?,?,?,?,?,?)'
      ).run(userId, row.nfa_account_id, String(row.order_id), String(row.item_id), 'failed', now, now, String(e.message || e));
      return { ok: false, error: e.message || 'Сайт не принял запрос возврата' };
    }
  } finally {
    refundInFlight.delete(flightKey);
  }
}
export function bonusSummary(userId) {
  const user = getUserById(userId);
  const tz = user?.tz || config.defaultTz;
  const all = db
    .prepare(
      'SELECT b.*, a.site_username FROM bonus_log b LEFT JOIN nfa_accounts a ON a.id = b.nfa_account_id WHERE b.user_id = ? ORDER BY b.ts DESC LIMIT 200'
    )
    .all(userId);
  const agg = db
    .prepare(
      'SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN ok = 1 THEN amount ELSE 0 END), 0) AS total, COALESCE(SUM(CASE WHEN ok = 1 THEN 1 ELSE 0 END), 0) AS ok FROM bonus_log WHERE user_id = ?'
    )
    .get(userId);
  const today = dayInTz(Date.now(), tz);
  let todayTotal = 0;
  const byDay = new Map();
  for (const r of all) {
    if (!r.ok) continue;
    const d = dayInTz(r.ts, tz);
    byDay.set(d, (byDay.get(d) || 0) + Number(r.amount || 0));
    if (d === today) todayTotal += Number(r.amount || 0);
  }
  return {
    logs: all.slice(0, 60),
    total: Number(agg.total || 0),
    claims: Number(agg.ok || 0),
    today: todayTotal,
    days: [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-14),
  };
}
export async function pollExtraRewards(userId, { log = () => {} } = {}) {
  const accounts = listNfaAccounts(userId).filter((a) => !a.token_invalid);
  for (const a of accounts) {
    const name = a.site_username || '#' + a.id;
    try {
      const r = await site.getReviewReward(a.token);
      const amount = Number(r?.amount) || 0;
      const key = 'xr_review_' + a.id;
      const prev = Number(getMeta(key, '0')) || 0;
      if (amount > 0 && amount !== prev)
        addNotification('reward', 'Награда за отзыв: ' + fmtNum(amount, 0) + ' ₽', name + ' · открой награды в личном кабинете nfaaccounts.com', {
          accountId: a.id,
        });
      setMeta(key, String(amount));
    } catch {
      /* 401 или эндпоинт недоступен */
    }
    try {
      const d = await site.getDraws(a.token);
      const draws = Array.isArray(d?.draws) ? d.draws : [];
      const sig = draws
        .map((x) => String(x.id ?? x.draw_id ?? JSON.stringify(x).slice(0, 60)))
        .sort()
        .join(',');
      const key = 'xr_draws_' + a.id;
      const prev = getMeta(key, '');
      if (d?.enabled && draws.length && sig !== prev) {
        const total = draws.reduce((s, x) => s + (Number(x.prize_total) || 0), 0);
        addNotification(
          'reward',
          'Доступны розыгрыши: ' + draws.length,
          name + (total ? ' · призовой фонд ' + fmtNum(total, 0) + ' ₽' : '') + ' · открой раздел розыгрышей на сайте',
          { accountId: a.id }
        );
        log('[rewards] ' + name + ': розыгрышей ' + draws.length);
      }
      setMeta(key, sig);
    } catch {
      /* ignore */
    }
  }
}
