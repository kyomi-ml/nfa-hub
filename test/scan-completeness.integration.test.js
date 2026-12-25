import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nfahub-scan-test-'));
process.env.NFA_CONFIG_DIR = path.join(tmp, 'config');
process.env.DATA_DIR = path.join(tmp, 'data');

const { db } = await import('../src/db.js');
const core = await import('../src/core.js');
const site = await import('../src/site.js');
site.limiter.minIntervalMs = 0;
site.limiter.limit = 1000000;

const big = Array.from({ length: 3000 }, (_, i) => ({
  id: 100000 + i,
  persona_name: 'p' + i,
  price: 1,
  level: 1,
  total_hours: 1,
  wallet_currency: 'USD',
  wallet_balance: 1,
}));
let dataset = big;
let calls = 0;
const json = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url) => {
  const u = new URL(String(url));
  if (u.pathname !== '/api/accounts') throw new Error('unexpected fetch ' + u.pathname);
  calls += 1;
  const num = (k) => (u.searchParams.has(k) ? Number(u.searchParams.get(k)) : null);
  const minPrice = num('min_price'),
    maxPrice = num('max_price'),
    minLevel = num('min_level'),
    maxLevel = num('max_level'),
    minHours = num('min_hours'),
    maxHours = num('max_hours');
  const rows = dataset.filter(
    (r) =>
      (minPrice == null || r.price >= minPrice) &&
      (maxPrice == null || r.price <= maxPrice) &&
      (minLevel == null || r.level >= minLevel) &&
      (maxLevel == null || r.level <= maxLevel) &&
      (minHours == null || r.total_hours >= minHours) &&
      (maxHours == null || r.total_hours <= maxHours)
  );
  const page = Number(u.searchParams.get('page') || 1);
  const limit = Number(u.searchParams.get('limit') || 48);
  const pages = Math.max(1, Math.ceil(rows.length / limit));
  const out = { accounts: rows.slice((page - 1) * limit, page * limit), total: rows.length, pages };
  if (page === 1 && !u.searchParams.has('min_price')) out.price_range = { min: 1, max: 1 };
  return json(out);
};

after(() => {
  try {
    db.close();
  } catch {
    /* ignore */
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('неполный полный обход не удаляет лоты, которых не было в усечённой выдаче', async () => {
  core.upsertCatalog([{ id: 999999, persona_name: 'old', price: 1, level: 1, total_hours: 1 }], Date.now());
  const res = await core.fullCatalogScan(() => {});
  assert.equal(res.complete, false, 'обход должен быть помечен неполным');
  assert.equal(res.accounts, 51 * 48);
  assert.ok(db.prepare('SELECT id FROM catalog WHERE id = 999999').get(), 'старый лот остаётся в каталоге');
  assert.equal(db.prepare('SELECT value FROM meta WHERE key = ?').get('last_scan_complete').value, '0');
  assert.ok(calls > 51);
});

test('полный обход снова чистит выбывшие лоты', async () => {
  dataset = big.slice(0, 5);
  const res = await core.fullCatalogScan(() => {});
  assert.equal(res.complete, true);
  assert.equal(core.catalogCount(), 5);
  assert.equal(db.prepare('SELECT id FROM catalog WHERE id = 999999').get(), undefined);
  assert.equal(db.prepare('SELECT value FROM meta WHERE key = ?').get('last_scan_complete').value, '1');
});
