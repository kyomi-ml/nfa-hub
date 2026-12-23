// Read-only проверка живого user_token: не создаёт заказов и ничего не меняет.
const token = String(process.env.NFA_LIVE_TOKEN || '').trim();
const base = String(process.env.NFA_BASE_URL || 'https://nfaaccounts.com').replace(/\/+$/, '');
if (!token) { console.error('Укажи NFA_LIVE_TOKEN=... (user_token из localStorage nfaaccounts.com)'); process.exit(2); }
async function get(path) { const r = await fetch(base + path, { headers: { Authorization: 'Bearer ' + token, accept: 'application/json' } }); if (!r.ok) throw new Error(path + ': HTTP ' + r.status); return r.json(); }
try {
  const me = await get('/api/user/me'); console.log('user:', me?.username || me?.email || 'ok', '| balance:', me?.balance ?? '—');
  const c = await get('/api/community/me'); console.log('daily_bonus:', JSON.stringify(c?.daily_bonus || null));
  const o = await get('/api/user/orders?page=1&limit=5'); console.log('orders:', Array.isArray(o?.orders) ? o.orders.length : Array.isArray(o) ? o.length : '—');
  console.log('live-check OK (read-only)');
} catch (e) { console.error('live-check failed:', e.message); process.exitCode = 1; }
