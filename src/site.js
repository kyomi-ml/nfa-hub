import { config } from './env.js';

export class SiteError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'SiteError';
    this.status = status;
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class RateLimiter {
  constructor({ requestsPerMinute = 80, minIntervalMs = 120 } = {}) {
    this.limit = requestsPerMinute;
    this.minIntervalMs = minIntervalMs;
    this.stamps = [];
    this.last = -Infinity;
    this.blockedUntil = 0;
  }
  block(ms) {
    this.blockedUntil = Math.max(this.blockedUntil, Date.now() + ms);
  }
  async acquire() {
    for (;;) {
      const t = Date.now();
      while (this.stamps.length && t - this.stamps[0] >= 60000) this.stamps.shift();
      let wait = 0;
      if (this.blockedUntil > t) wait = Math.max(wait, this.blockedUntil - t);
      if (this.last + this.minIntervalMs > t) wait = Math.max(wait, this.last + this.minIntervalMs - t);
      if (this.stamps.length >= this.limit) wait = Math.max(wait, this.stamps[0] + 60000 - t);
      if (wait <= 0) {
        this.stamps.push(t);
        this.last = t;
        return;
      }
      await sleep(Math.ceil(wait) + 5);
    }
  }
}
export const limiter = new RateLimiter({ requestsPerMinute: config.ratePerMin, minIntervalMs: 120 });

function query(params) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) if (v !== null && v !== undefined && v !== '') q.set(k, String(v));
  return q.toString();
}

async function siteRequest(pathname, params = {}, { token = null, method = 'GET', body, timeoutMs = 25000, retries = 3 } = {}) {
  const url = new URL(pathname, config.baseUrl);
  const qs = query(params);
  if (qs) url.search = qs;
  let lastErr;
  for (let attempt = 0; attempt < retries; attempt += 1) {
    await limiter.acquire();
    let res;
    try {
      const headers = { accept: 'application/json', 'user-agent': 'nfa-hub/1.0' };
      if (token) headers.authorization = 'Bearer ' + token;
      if (body !== undefined) headers['content-type'] = 'application/json';
      res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      lastErr = new SiteError('Сеть: ' + (err?.message || err), 0);
      if (attempt < retries - 1) {
        await sleep(900 * (attempt + 1));
        continue;
      }
      break;
    }
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      /* non-json */
    }
    if (res.ok && data !== null) return data;
    if (res.ok && data === null) {
      if (text && /<(?:!doctype|html)/i.test(text.slice(0, 200))) {
        limiter.block(20000);
        lastErr = new SiteError('Сайт отдал HTML-челлендж', res.status);
        if (attempt < retries - 1) {
          await sleep(1500);
          continue;
        }
        break;
      }
      return text;
    }
    const message = data?.error || data?.message || 'HTTP ' + res.status;
    if (res.status === 429) {
      limiter.block(30000);
      lastErr = new SiteError(message, 429);
      await sleep(30000);
      continue;
    }
    if (res.status >= 500 && attempt < retries - 1) {
      lastErr = new SiteError(message, res.status);
      await sleep(1400 * (attempt + 1));
      continue;
    }
    const err = new SiteError(message, res.status);
    err.data = data;
    throw err;
  }
  throw lastErr || new SiteError('Запрос не удался', 0);
}

// ---------- каталог ----------
export const API_PAGE_CAP = 51;
const LIMIT = 48;
export const fetchCatalogPage = (params) => siteRequest('/api/accounts', { limit: LIMIT, sort: 'newest', ...params });
export async function fetchAccountDetail(id) {
  const j = await siteRequest(`/api/accounts/id/${encodeURIComponent(id)}`);
  return j?.account ?? j;
}

function push(map, raw) {
  const id = Number(raw?.id);
  if (Number.isFinite(id) && id > 0 && !map.has(id)) map.set(id, raw);
}

async function fetchSlice(filters, log = () => {}) {
  const first = await fetchCatalogPage({ page: 1, ...filters });
  const firstList = Array.isArray(first?.accounts) ? first.accounts : null;
  if (!firstList) throw new SiteError('Ответ /api/accounts без accounts');
  const pages = Math.max(1, Number(first.pages) || 1);
  const total = Number(first.total) || 0;
  if (pages > API_PAGE_CAP) return { accounts: [], total, pages, complete: false };
  const map = new Map();
  for (const raw of firstList) push(map, raw);
  for (let p = 2; p <= pages; p += 1) {
    const d = await fetchCatalogPage({ page: p, ...filters });
    const arr = Array.isArray(d?.accounts) ? d.accounts : null;
    if (!arr) throw new SiteError('Ответ без accounts');
    for (const raw of arr) push(map, raw);
  }
  return { accounts: [...map.values()], total, pages, complete: map.size >= total };
}

async function fetchSliceLimited(filters) {
  const map = new Map();
  let total = 0;
  for (let p = 1; p <= API_PAGE_CAP; p += 1) {
    try {
      const d = await fetchCatalogPage({ page: p, ...filters });
      if (p === 1) total = Number(d?.total) || 0;
      const arr = Array.isArray(d?.accounts) ? d.accounts : [];
      if (!arr.length) break;
      for (const raw of arr) push(map, raw);
      if (p >= (Number(d?.pages) || 1)) break;
    } catch {
      break;
    }
  }
  return { accounts: [...map.values()], total };
}

// Полный каталог. API отдаёт не больше 51 страницы на один запрос (≈2448 позиций),
// поэтому режем выборку по цене, а если на одну цену приходится больше — ещё и по уровню / часам.
export async function fetchFullCatalog(log = () => {}) {
  const first = await fetchCatalogPage({ page: 1 });
  const firstList = Array.isArray(first?.accounts) ? first.accounts : null;
  if (!firstList) throw new SiteError('Ответ /api/accounts без accounts');
  const total0 = Number(first.total) || firstList.length;
  const pages0 = Math.max(1, Number(first.pages) || 1);
  if (pages0 <= API_PAGE_CAP) {
    const map = new Map();
    for (const r of firstList) push(map, r);
    for (let p = 2; p <= pages0; p += 1) {
      const d = await fetchCatalogPage({ page: p });
      const arr = d?.accounts || [];
      for (const r of arr) push(map, r);
      if (p % 10 === 0 || p === pages0) log(`каталог: страница ${p}/${pages0} · ${map.size}/${total0}`);
    }
    return { accounts: [...map.values()], total: total0, slices: 1, complete: true };
  }
  let priceLo = Number(first?.price_range?.min),
    priceHi = Number(first?.price_range?.max);
  if (!Number.isFinite(priceLo) || !Number.isFinite(priceHi) || priceHi < priceLo) {
    priceLo = 0;
    priceHi = 1_000_000;
  }
  const LEVEL_MAX = 100; // в каталоге максимальный уровень < 60; запас сверху
  const HOURS_MAX = 2_000_000; // часы с большим запасом
  log(`каталог ${total0} > лимита API — режу по цене ${priceLo}–${priceHi} ₽ (затем по уровню/часам, если нужно)`);
  const map = new Map();
  let slices = 0;
  let partial = 0;
  async function collect(pLo, pHi, lLo, lHi, hLo, hHi, depth = 0) {
    slices += 1;
    const filters = { min_price: pLo, max_price: pHi, min_level: lLo, max_level: lHi, min_hours: hLo, max_hours: hHi };
    const s = await fetchSlice(filters, log);
    if (s.complete) {
      for (const r of s.accounts) push(map, r);
      log(`срез ${pLo}–${pHi} ₽ · ур.${lLo}–${lHi}: ${s.accounts.length}/${s.total}`);
      return;
    }
    if (depth > 48) {
      partial += 1;
      const lim = await fetchSliceLimited(filters);
      for (const r of lim.accounts) push(map, r);
      log(`срез ${pLo}–${pHi} ₽ · ур.${lLo} · ч.${hLo}: предел глубины, беру ${lim.accounts.length}/${lim.total}`);
      return;
    }
    if (pLo < pHi) {
      const mid = Math.floor((pLo + pHi) / 2);
      await collect(pLo, mid, lLo, lHi, hLo, hHi, depth + 1);
      await collect(mid + 1, pHi, lLo, lHi, hLo, hHi, depth + 1);
      return;
    }
    if (lLo < lHi) {
      const mid = Math.floor((lLo + lHi) / 2);
      await collect(pLo, pHi, lLo, mid, hLo, hHi, depth + 1);
      await collect(pLo, pHi, mid + 1, lHi, hLo, hHi, depth + 1);
      return;
    }
    if (hLo < hHi) {
      // Округление вниз: иначе диапазон часов (дробный) не сойдётся к одному значению и упрётся в глубину.
      const mid = Math.floor((hLo + hHi) / 2);
      await collect(pLo, pHi, lLo, lHi, hLo, mid, depth + 1);
      await collect(pLo, pHi, lLo, lHi, mid + 1, hHi, depth + 1);
      return;
    }
    // Дальше делить нечем: берём максимум доступных страниц и предупреждаем.
    partial += 1;
    const lim = await fetchSliceLimited(filters);
    for (const r of lim.accounts) push(map, r);
    log(`срез ${pLo}–${pHi} ₽ · ур.${lLo} · ч.${hLo}: не помещается в лимит API (${lim.accounts.length}/${lim.total}), не могу разделить`);
  }
  await collect(priceLo, priceHi, 0, LEVEL_MAX, 0, HOURS_MAX);
  log(`каталог собран: ${map.size} из ${total0} (срезов ${slices}${partial ? ', неполных ' + partial : ''})`);
  // complete=false: часть срезов не поместилась в лимит API — такой каталог нельзя использовать для чистки.
  return { accounts: [...map.values()], total: total0, slices, complete: partial === 0 };
}

export async function fetchNewAccounts(iso, log = () => {}) {
  const map = new Map();
  let page = 1;
  let pages = 1;
  for (;;) {
    const d = await fetchCatalogPage({ page, listed_after: iso });
    const arr = Array.isArray(d?.accounts) ? d.accounts : [];
    if (page === 1) {
      pages = Math.max(1, Number(d?.pages) || 1);
      if (pages > API_PAGE_CAP) return { overflow: true, accounts: [] };
    }
    for (const r of arr) push(map, r);
    if (page >= pages) break;
    page += 1;
  }
  return { accounts: [...map.values()], total: map.size, overflow: false };
}

// ---------- user API (личный кабинет, бесплатный user_token) ----------
export const userRequest = (token, pathname, opts = {}) => siteRequest(pathname, opts.params || {}, { token, method: opts.method || 'GET', body: opts.body });
export async function userMe(token) {
  const j = await userRequest(token, '/api/user/me');
  return j?.user ?? j;
}
export const getCommunity = (token) => userRequest(token, '/api/community/me');
export const claimDailyBonus = (token) => userRequest(token, '/api/community/daily-bonus/claim', { method: 'POST', body: {} });
export const getOrders = (token, params = null) => userRequest(token, '/api/user/orders', params ? { params } : {});
export const getOrdersCheck = (token) => userRequest(token, '/api/user/orders/check');
export const startOrdersCheck = (token) => userRequest(token, '/api/user/orders/check', { method: 'POST', body: {} });
export const getOrderDetail = (token, orderId) => userRequest(token, `/api/user/orders/${encodeURIComponent(orderId)}`);
export const getReviewReward = (token) => userRequest(token, '/api/reviews/reward');
export const getDraws = (token) => userRequest(token, '/api/draws');
export const createOrder = (token, body) => userRequest(token, '/api/orders', { method: 'POST', body });
export const refundOrderItem = (token, itemId) =>
  userRequest(token, `/api/support/orders/items/${encodeURIComponent(itemId)}/refund`, { method: 'POST', body: {} });
export const replaceOrderItem = (token, itemId, accountId, note) =>
  userRequest(token, `/api/support/orders/items/${encodeURIComponent(itemId)}/replace`, { method: 'POST', body: { account_id: accountId, note: note || '' } });
export const replacementCandidates = (token, itemId, search = '') =>
  userRequest(token, `/api/support/orders/items/${encodeURIComponent(itemId)}/replacement-candidates`, { params: search ? { search } : {} });
