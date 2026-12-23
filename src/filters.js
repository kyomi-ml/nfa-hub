// Единый вид фильтра: всё, что можно вычислить из списка каталога (и detail-полей country/guard).
// Фильтр применяется локально ПОСЛЕ полного сбора каталога.
export const DEFAULT_FILTERS = {
  q: '',
  minPrice: null,
  maxPrice: null,
  minBalanceUsd: 2,
  maxBalanceUsd: null,
  minRubPerUsd: null,
  maxRubPerUsd: 20,
  hotRubPerUsd: 5,
  minLevel: null,
  maxLevel: null,
  minHours: null,
  maxHours: null,
  minGameCount: null,
  maxGameCount: null,
  withBalance: true,
  guard: null,
  country: [],
  noVac: false,
  noCommunityBan: false,
  noTradeBan: false,
  noLimited: false,
  cs2Prime: false,
  hasKnife: false,
  withInventory: false,
  hasPayment: null,
  minInventoryValue: null,
  maxInventoryValue: null,
  minDiscount: null,
  wallets: [],
  minOfflineDays: null,
  games: [],
  excludeGames: [],
  minElo: null,
  minMedals: null,
  sort: 'value',
};

const NUM_FIELDS = [
  'minPrice',
  'maxPrice',
  'minBalanceUsd',
  'maxBalanceUsd',
  'minRubPerUsd',
  'maxRubPerUsd',
  'hotRubPerUsd',
  'minLevel',
  'maxLevel',
  'minHours',
  'maxHours',
  'minGameCount',
  'maxGameCount',
  'minInventoryValue',
  'maxInventoryValue',
  'minDiscount',
  'minOfflineDays',
  'minElo',
  'minMedals',
];
const BOOL_FIELDS = ['withBalance', 'noVac', 'noCommunityBan', 'noTradeBan', 'noLimited', 'cs2Prime', 'hasKnife', 'withInventory'];
const SORTS = ['value', 'score', 'price_asc', 'price_desc', 'balance_desc', 'level_desc', 'hours_desc', 'discount_desc', 'newest'];

function list(v) {
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  return String(v || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}

export function normalizeFilters(input = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const f = { ...DEFAULT_FILTERS };
  for (const k of NUM_FIELDS)
    if (src[k] !== undefined) {
      const n = Number(src[k]);
      f[k] = src[k] === null || src[k] === '' || !Number.isFinite(n) ? null : n;
    }
  for (const k of BOOL_FIELDS) if (src[k] !== undefined) f[k] = Boolean(src[k]);
  f.q = String(src.q || '').trim();
  f.guard = src.guard === 'linked' || src.guard === 'unlinked' ? src.guard : null;
  f.hasPayment = src.hasPayment === true ? true : src.hasPayment === false ? false : null;
  f.country = list(src.country).map((x) => x.toUpperCase());
  f.wallets = list(src.wallets).map((x) => x.toUpperCase());
  f.games = list(src.games);
  f.excludeGames = list(src.excludeGames);
  f.sort = SORTS.includes(src.sort) ? src.sort : 'value';
  if (f.maxRubPerUsd !== null && f.maxRubPerUsd <= 0) f.maxRubPerUsd = null;
  if (f.minBalanceUsd !== null && f.minBalanceUsd < 0) f.minBalanceUsd = 0;
  return f;
}

export function derive(raw, rates) {
  const price = Number(raw.price);
  const cur = raw.wallet_currency ? String(raw.wallet_currency).toUpperCase() : null;
  const bal = raw.wallet_balance === null || raw.wallet_balance === undefined || raw.wallet_balance === '' ? null : Number(raw.wallet_balance);
  const rate = cur ? Number(rates?.[cur]) : NaN;
  const usd = bal !== null && Number.isFinite(bal) && Number.isFinite(rate) && rate > 0 ? bal / rate : cur === 'USD' && Number.isFinite(bal) ? bal : null;
  const rubPerUsd = usd !== null && usd > 0 && Number.isFinite(price) ? price / usd : null;
  const rub = Number(rates?.RUB);
  const rubValue = usd !== null && Number.isFinite(rub) ? usd * rub : null;
  const profitRub = rubValue !== null && Number.isFinite(price) ? rubValue - price : null;
  const roiPercent = profitRub !== null && price > 0 ? (profitRub / price) * 100 : null;
  return { price, usd, rubPerUsd, rubValue, profitRub, roiPercent, walletCurrency: cur, walletBalance: bal };
}

function gameNames(raw) {
  return Array.isArray(raw.games) ? raw.games.map((g) => String(g?.name || '').toLowerCase()).filter(Boolean) : [];
}
function hasGame(raw, needle) {
  const n = String(needle).trim().toLowerCase();
  if (!n) return false;
  return (Array.isArray(raw.games) ? raw.games : []).some(
    (g) =>
      String(g.appid) === n ||
      String(g.name || '')
        .toLowerCase()
        .includes(n)
  );
}
function ageDays(iso, now) {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? (now - t) / 86400000 : null;
}

export function matchesFilters(raw, f, rates, now = Date.now()) {
  const d = derive(raw, rates);
  const g = (x) => x !== null && x !== undefined && Number.isFinite(Number(x));
  if (f.withBalance && !(d.usd !== null && d.usd > 0)) return false;
  if (g(f.minPrice) && !(d.price >= f.minPrice)) return false;
  if (g(f.maxPrice) && !(d.price <= f.maxPrice)) return false;
  if (g(f.minBalanceUsd) && !(d.usd !== null && d.usd >= f.minBalanceUsd)) return false;
  if (g(f.maxBalanceUsd) && !(d.usd !== null && d.usd <= f.maxBalanceUsd)) return false;
  if (g(f.maxRubPerUsd) && !(d.rubPerUsd !== null && d.rubPerUsd <= f.maxRubPerUsd)) return false;
  if (g(f.minRubPerUsd) && !(d.rubPerUsd !== null && d.rubPerUsd >= f.minRubPerUsd)) return false;
  if (g(f.minLevel) && !(Number(raw.level) >= f.minLevel)) return false;
  if (g(f.maxLevel) && !(Number(raw.level) <= f.maxLevel)) return false;
  if (g(f.minHours) && !(Number(raw.total_hours) >= f.minHours)) return false;
  if (g(f.maxHours) && !(Number(raw.total_hours) <= f.maxHours)) return false;
  if (g(f.minGameCount) && !(Number(raw.game_count) >= f.minGameCount)) return false;
  if (g(f.maxGameCount) && !(Number(raw.game_count) <= f.maxGameCount)) return false;
  if (g(f.minInventoryValue) && !(Number(raw.inventory_value) >= f.minInventoryValue)) return false;
  if (g(f.maxInventoryValue) && !(Number(raw.inventory_value) <= f.maxInventoryValue)) return false;
  if (g(f.minDiscount) && !(Number(raw.discount_percent) >= f.minDiscount)) return false;
  if (g(f.minElo) && !(Number(raw.cs2?.premier_rating) >= f.minElo)) return false;
  if (g(f.minMedals) && !(Number(raw.cs2?.medals) >= f.minMedals)) return false;
  if (g(f.minOfflineDays)) {
    const days = ageDays(raw.last_online, now);
    if (days === null || days < f.minOfflineDays) return false;
  }
  if (f.noVac && raw.vac_banned) return false;
  if (f.noCommunityBan && raw.community_banned) return false;
  if (f.noTradeBan && raw.trade_ban) return false;
  if (f.noLimited && raw.limited) return false;
  if (f.cs2Prime && !raw.cs2_prime) return false;
  if (f.hasKnife && !raw.has_knife) return false;
  if (f.withInventory && !(Number(raw.inventory_count) > 0 || Number(raw.inventory_value) > 0)) return false;
  if (f.hasPayment === true && !raw.has_payment_method) return false;
  if (f.hasPayment === false && raw.has_payment_method) return false;
  if (f.wallets.length && !(d.walletCurrency && f.wallets.includes(d.walletCurrency))) return false;
  if (f.guard) {
    const gv = raw.steam_guard;
    if (!gv) return false; // детали ещё не загружены — не считаем ни linked, ни unlinked
    const linked = gv !== 'email' && gv !== 'none';
    if (f.guard === 'linked' && !linked) return false;
    if (f.guard === 'unlinked' && linked) return false;
  }
  if (f.country.length && !(raw.country && f.country.includes(String(raw.country).toUpperCase()))) return false;
  if (f.games.length && !f.games.some((x) => hasGame(raw, x))) return false;
  if (f.excludeGames.length && f.excludeGames.some((x) => hasGame(raw, x))) return false;
  if (f.q) {
    const s = f.q.toLowerCase();
    const hay = [String(raw.id), raw.persona_name || '', raw.country || '', raw.steam_guard || '', ...gameNames(raw)].join(' ').toLowerCase();
    if (!hay.includes(s)) return false;
  }
  return true;
}

export function sortMatches(rows, sort) {
  const num = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? Number.POSITIVE_INFINITY : Number(v));
  const out = [...rows];
  if (sort === 'price_asc') out.sort((a, b) => a._d.price - b._d.price);
  else if (sort === 'price_desc') out.sort((a, b) => b._d.price - a._d.price);
  else if (sort === 'balance_desc') out.sort((a, b) => num(b._d.usd) - num(a._d.usd));
  else if (sort === 'level_desc') out.sort((a, b) => (Number(b.raw.level) || 0) - (Number(a.raw.level) || 0));
  else if (sort === 'hours_desc') out.sort((a, b) => (Number(b.raw.total_hours) || 0) - (Number(a.raw.total_hours) || 0));
  else if (sort === 'discount_desc') out.sort((a, b) => (Number(b.raw.discount_percent) || 0) - (Number(a.raw.discount_percent) || 0));
  else if (sort === 'newest') out.sort((a, b) => b.raw.id - a.raw.id);
  else if (sort === 'score') out.sort((a, b) => (b._score ?? -1e9) - (a._score ?? -1e9));
  else out.sort((a, b) => num(a._d.rubPerUsd) - num(b._d.rubPerUsd));
  return out;
}

export function medianRubPerUsd(catalog, rates) {
  const vals = [];
  for (const row of catalog) {
    const d = derive(row.raw || row, rates);
    if (d.rubPerUsd != null && d.usd > 0) vals.push(d.rubPerUsd);
  }
  if (!vals.length) return null;
  vals.sort((a, b) => a - b);
  const m = Math.floor(vals.length / 2);
  return vals.length % 2 ? vals[m] : (vals[m - 1] + vals[m]) / 2;
}

export function matchCatalog(catalog, f, rates, now = Date.now()) {
  const out = [];
  for (const row of catalog) {
    const raw = row.raw || row;
    if (!matchesFilters(raw, f, rates, now)) continue;
    const d = derive(raw, rates);
    out.push({ raw, _d: d, isHot: d.rubPerUsd !== null && d.rubPerUsd <= Number(f.hotRubPerUsd || 5) });
  }
  const median = medianRubPerUsd(catalog, rates);
  for (const x of out) {
    x._gap = median && x._d.rubPerUsd != null ? ((median - x._d.rubPerUsd) / median) * 100 : null;
    x._score =
      x._gap == null
        ? null
        : x._gap + (Number(x.raw.level) || 0) * 0.25 - (x.raw.vac_banned ? 15 : 0) - (x.raw.community_banned ? 10 : 0) + (x.raw.cs2_prime ? 1 : 0);
  }
  return sortMatches(out, f.sort).map((x) => ({ ...viewAccount(x.raw, x._d, f), medianRubPerUsd: median, belowMedianPercent: x._gap, dealScore: x._score }));
}

export function viewAccount(raw, d, f = DEFAULT_FILTERS) {
  const price = d?.price ?? Number(raw.price);
  const usd = d?.usd ?? null;
  const rubPerUsd = d?.rubPerUsd ?? null;
  return {
    id: raw.id,
    persona: raw.persona_name || '#' + raw.id,
    avatar: raw.avatar_url || null,
    price,
    usd,
    rubPerUsd,
    rubValue: d?.rubValue ?? null,
    profitRub: d?.profitRub ?? null,
    roiPercent: d?.roiPercent ?? null,
    isHot: rubPerUsd !== null && rubPerUsd <= Number(f.hotRubPerUsd || 5),
    level: raw.level ?? null,
    totalHours: raw.total_hours ?? null,
    gameCount: raw.game_count ?? null,
    walletBalance: raw.wallet_balance ?? null,
    walletCurrency: raw.wallet_currency ?? null,
    country: raw.country ?? null,
    steamGuard: raw.steam_guard ?? null,
    vacBanned: Boolean(raw.vac_banned),
    communityBanned: Boolean(raw.community_banned),
    tradeBan: raw.trade_ban ?? null,
    limited: Boolean(raw.limited),
    cs2Prime: Boolean(raw.cs2_prime),
    hasKnife: Boolean(raw.has_knife),
    inventoryValue: raw.inventory_value ?? null,
    inventoryCount: raw.inventory_count ?? null,
    discountPercent: raw.discount_percent ?? 0,
    priceBefore: raw.price_before ?? null,
    lastOnline: raw.last_online ?? null,
    lastPlayed: raw.last_played ?? null,
    url: 'https://nfaaccounts.com/account/' + raw.id,
  };
}

// Рейтинг покупателя для автосмены: хватает баланса → меньше возвратов сегодня → выше приоритет → больше остаток.
export function rankBuyers(accounts, price, refundsToday = new Map()) {
  const ok = accounts.filter((a) => Number(a.balance) >= Number(price));
  ok.sort((a, b) => {
    const ra = refundsToday.get(a.id) || 0,
      rb = refundsToday.get(b.id) || 0;
    if (ra !== rb) return ra - rb;
    if (Number(a.priority) !== Number(b.priority)) return Number(a.priority) - Number(b.priority);
    if (Number(b.balance) !== Number(a.balance)) return Number(b.balance) - Number(a.balance);
    return (a.added_at || 0) - (b.added_at || 0);
  });
  return ok;
}
