import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_FILTERS, normalizeFilters, derive, matchCatalog, rankBuyers, viewAccount } from '../src/filters.js';

const rates = { USD: 1, RUB: 80, EUR: 0.9 };
const raw = {
  id: 101,
  persona_name: 'Alpha',
  price: 45,
  wallet_balance: 200,
  wallet_currency: 'RUB',
  level: 5,
  total_hours: 100,
  game_count: 2,
  vac_banned: false,
  community_banned: false,
  trade_ban: null,
  limited: false,
  cs2_prime: false,
  has_knife: false,
  inventory_count: 1,
  inventory_value: 100,
  discount_percent: 0,
  last_online: new Date().toISOString(),
  last_played: null,
  country: 'RU',
  steam_guard: 'mobile',
  games: [{ appid: 730, name: 'Counter-Strike 2', hours: 50 }],
};

test('фильтры по умолчанию — удобный стартовый набор', () => {
  const f = normalizeFilters({});
  assert.equal(f.minBalanceUsd, 2);
  assert.equal(f.maxRubPerUsd, 20);
  assert.equal(f.noVac, false);
  assert.equal(f.withBalance, true);
  assert.equal(f.sort, 'value');
});

test('derive считает USD, ₽/$1 и выгоду', () => {
  const d = derive(raw, rates);
  assert.ok(Math.abs(d.usd - 2.5) < 1e-9);
  assert.ok(Math.abs(d.rubPerUsd - 18) < 1e-9);
  assert.ok(d.profitRub > 0);
  assert.ok(d.roiPercent > 0);
});

test('matchCatalog применяет все группы фильтров и сортирует по выгоде', () => {
  const catalog = [raw, { ...raw, id: 102, price: 30, persona_name: 'Beta' }];
  const f = normalizeFilters({ ...DEFAULT_FILTERS, minBalanceUsd: 2, maxRubPerUsd: 20, hotRubPerUsd: 15 });
  const out = matchCatalog(catalog, f, rates);
  assert.equal(out.length, 2);
  assert.equal(out[0].id, 102);
  assert.equal(out[0].isHot, true);
  assert.equal(matchCatalog(catalog, normalizeFilters({ ...DEFAULT_FILTERS, country: ['KZ'] }), rates).length, 0);
  assert.equal(matchCatalog(catalog, normalizeFilters({ ...DEFAULT_FILTERS, guard: 'linked' }), rates).length, 2);
  assert.equal(matchCatalog(catalog, normalizeFilters({ ...DEFAULT_FILTERS, guard: 'unlinked' }), rates).length, 0);
  assert.equal(matchCatalog(catalog, normalizeFilters({ ...DEFAULT_FILTERS, q: 'counter-strike' }), rates).length, 2);
  assert.equal(matchCatalog(catalog, normalizeFilters({ ...DEFAULT_FILTERS, noVac: true, maxRubPerUsd: 10 }), rates).length, 0);
});

test('country/guard фильтры работают после detail-обогащения', () => {
  const f = normalizeFilters({ ...DEFAULT_FILTERS, country: ['RU'], guard: 'linked' });
  const out = matchCatalog([raw], f, rates);
  assert.equal(out.length, 1);
  assert.equal(out[0].country, 'RU');
  assert.equal(out[0].steamGuard, 'mobile');
});

test('rankBuyers: хватает баланса → меньше возвратов → приоритет → больше остаток', () => {
  const accounts = [
    { id: 1, balance: 100, priority: 1, added_at: 1 },
    { id: 2, balance: 200, priority: 5, added_at: 2 },
    { id: 3, balance: 100, priority: 1, added_at: 3 },
    { id: 4, balance: 20, priority: 0, added_at: 4 },
  ];
  const refunds = new Map([
    [1, 2],
    [3, 0],
    [2, 1],
  ]);
  const ranked = rankBuyers(accounts, 50, refunds);
  assert.deepEqual(
    ranked.map((a) => a.id),
    [3, 2, 1]
  );
  assert.equal(rankBuyers(accounts, 500, refunds).length, 0);
});

test('viewAccount отдаёт ссылку и флаги', () => {
  const d = derive(raw, rates);
  const v = viewAccount(raw, d, DEFAULT_FILTERS);
  assert.equal(v.url, 'https://nfaaccounts.com/account/101');
  assert.equal(v.steamGuard, 'mobile');
  assert.equal(v.vacBanned, false);
});
