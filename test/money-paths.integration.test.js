import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nfahub-money-test-'));
process.env.NFA_CONFIG_DIR = path.join(tmp, 'config');
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.NFA_DISABLE_NETWORK = '1';

const { db } = await import('../src/db.js');
const core = await import('../src/core.js');
const site = await import('../src/site.js');
site.limiter.minIntervalMs = 0;
site.limiter.limit = 100000;

// Сайт подменяем: сеть в тестах недоступна. Смотрим, что реально ушло на nfaaccounts.com.
const calls = [];
let orderMode = 'confirm';
let orderGate = null;
let refundGate = null;
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const method = String(init.method || 'GET').toUpperCase();
  const body = init.body ? JSON.parse(init.body) : null;
  calls.push({ method, path: u.pathname, search: u.search, body });
  if (u.pathname === '/api/user/me') return json({ user: { username: 'Buyer', balance: 500, email: 'b@example.test' } });
  if (u.pathname === '/api/user/orders') return json({ orders: [], pages: 1 });
  if (u.pathname === '/api/orders' && method === 'POST') {
    if (orderMode === 'confirm')
      return json({ error: 'confirmation_required', requires_confirmation: true, confirmation_token: 'ctok', playing: [{ name: 'busy' }] }, 409);
    if (orderGate) await orderGate;
    return json({ order_id: 9001 });
  }
  if (u.pathname === '/api/support/orders/items/item1/refund' && method === 'POST') {
    if (refundGate) await refundGate;
    return json({ ok: true });
  }
  throw new Error('unexpected fetch ' + method + ' ' + u.pathname);
};

after(() => {
  try {
    db.close();
  } catch {
    /* ignore */
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});

const now = Date.now();
db.prepare('INSERT INTO users (id, username, tz, onboarded, is_admin, created_at) VALUES (1, ?, ?, 1, 1, ?)').run('Тест', 'UTC', now);
const preset = core.ensureDefaultPreset(1);
core.updatePresetRow(1, preset.id, { filters: {} });
core.setActivePreset(1, preset.id);
core.upsertCatalog([{ id: 501, persona_name: 'lot-one', price: 100, wallet_currency: 'USD', wallet_balance: 20, level: 10, total_hours: 100 }], now);
const account = await core.addNfaAccount(1, 'test-token-0123456789012345678901');
const accountId = account.id;

test('buy: 409 требует подтверждения, затем заказ; параллельная покупка не уходит на сайт', async () => {
  const preview = await core.previewBuyers(1, 501);
  assert.equal(preview.ok, true);
  assert.equal(preview.choices.length, 1);
  assert.equal(preview.autoBuyerId, accountId);

  orderMode = 'confirm';
  const first = await core.buyCatalogAccount(1, 501, {});
  assert.equal(first.ok, false);
  assert.equal(first.requiresConfirmation, true);
  assert.equal(first.confirmationToken, 'ctok');

  orderMode = 'ok';
  let release;
  orderGate = new Promise((resolve) => {
    release = resolve;
  });
  const p1 = core.buyCatalogAccount(1, 501, { confirm: true, confirmationToken: 'ctok' });
  const p2 = await core.buyCatalogAccount(1, 501, { confirm: true, confirmationToken: 'ctok' });
  assert.equal(p2.ok, false);
  assert.equal(p2.error, 'in_flight');
  release();
  const done = await p1;
  orderGate = null;
  assert.equal(done.ok, true);
  assert.equal(done.orderId, 9001);
  const posts = calls.filter((c) => c.path === '/api/orders' && c.method === 'POST');
  const last = posts[posts.length - 1];
  assert.equal(last.body.confirm, true);
  assert.equal(last.body.confirmation_token, 'ctok');
});

test('refund: параллельный запрос получает in_flight, сайт вызывается один раз', async () => {
  const ins = db
    .prepare('INSERT INTO order_items (user_id, nfa_account_id, order_id, item_id, live_status, persona, price) VALUES (?,?,?,?,?,?,?)')
    .run(1, accountId, '9001', 'item1', 'dead', 'persona', 100);
  const itemId = Number(ins.lastInsertRowid);
  let release;
  refundGate = new Promise((resolve) => {
    release = resolve;
  });
  const p1 = core.performRefund(1, itemId);
  const p2 = await core.performRefund(1, itemId);
  assert.equal(p2.ok, false);
  assert.equal(p2.error, 'in_flight');
  release();
  const done = await p1;
  refundGate = null;
  assert.equal(done.ok, true);
  assert.equal(calls.filter((c) => c.path.includes('/refund')).length, 1);
  const rows = db.prepare('SELECT status FROM refund_requests WHERE item_id = ?').all('item1');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'ok');
});

test('warranty: недавно истёкшая гарантия даёт одно уведомление', () => {
  db.prepare('INSERT INTO order_items (user_id, nfa_account_id, order_id, item_id, live_status, persona, warranty_at) VALUES (?,?,?,?,?,?,?)').run(
    1,
    accountId,
    '9002',
    'item2',
    'alive',
    'warranty-lot',
    Date.now() - 3600_000
  );
  assert.equal(core.checkWarrantyAlerts(1), 1);
  const last = db.prepare("SELECT title FROM notifications WHERE kind = 'warranty' ORDER BY id DESC LIMIT 1").get();
  assert.match(last.title, /истекла/);
  assert.equal(core.checkWarrantyAlerts(1), 0);
});

test('syncUserMatches: тихий посев после смены фильтра, затем уведомление о новом лоте', () => {
  const count = () => db.prepare('SELECT COUNT(*) AS n FROM notifications').get().n;
  const before = count();
  const seeded = core.syncUserMatches(1, { announce: false });
  assert.ok(seeded.fresh.length >= 1);
  assert.equal(count(), before);
  core.upsertCatalog([{ id: 502, persona_name: 'lot-two', price: 50, wallet_currency: 'USD', wallet_balance: 20, level: 1, total_hours: 10 }], Date.now());
  const fresh = core.syncUserMatches(1);
  assert.equal(fresh.fresh.length, 1);
  assert.equal(count(), before + 1);
  const last = db.prepare('SELECT title FROM notifications ORDER BY id DESC LIMIT 1').get();
  assert.match(last.title, /#502/);
});
