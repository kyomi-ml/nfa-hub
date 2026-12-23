import { db } from './db.js';
import { catalogCount } from './core.js';

export function adminOverview() {
  const q = (sql) => db.prepare(sql).get()?.n || 0;
  return {
    catalog: catalogCount(),
    linkedAccounts: q('SELECT COUNT(*) AS n FROM nfa_accounts'),
    presets: q('SELECT COUNT(*) AS n FROM presets'),
    matches: q('SELECT COUNT(*) AS n FROM user_matches'),
    orders: q('SELECT COUNT(*) AS n FROM orders'),
    orderItems: q('SELECT COUNT(*) AS n FROM order_items'),
    deadItems: q("SELECT COUNT(*) AS n FROM order_items WHERE live_status = 'dead'"),
    refundRequests: q("SELECT COUNT(*) AS n FROM refund_requests WHERE status = 'ok'"),
    bonusClaims: q('SELECT COUNT(*) AS n FROM bonus_log WHERE ok = 1'),
  };
}
