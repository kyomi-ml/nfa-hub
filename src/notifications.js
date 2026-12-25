import { db } from './db.js';

export function addNotification(kind, title, body = '', data = null) {
  const info = db
    .prepare('INSERT INTO notifications (kind, title, body, data, created_at) VALUES (?,?,?,?,?)')
    .run(String(kind), String(title || ''), String(body || ''), data ? JSON.stringify(data) : null, Date.now());
  return Number(info.lastInsertRowid);
}
function parseNotification(r) {
  return {
    ...r,
    data: r.data
      ? (() => {
          try {
            return JSON.parse(r.data);
          } catch {
            return null;
          }
        })()
      : null,
  };
}
export function listNotifications({ after = 0, limit = 50 } = {}) {
  const rows = db
    .prepare('SELECT * FROM notifications WHERE id > ? ORDER BY id ASC LIMIT ?')
    .all(Number(after) || 0, Math.min(200, Math.max(1, Number(limit) || 50)));
  return rows.map(parseNotification);
}
// Последние N уведомлений (для панели центра): новые, а не первые попавшиеся.
export function listRecentNotifications(limit = 100) {
  const n = Math.min(500, Math.max(1, Number(limit) || 100));
  return db.prepare('SELECT * FROM notifications ORDER BY id DESC LIMIT ?').all(n).reverse().map(parseNotification);
}
export function notificationsUnread() {
  return db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE read_at IS NULL').get().n;
}
export function markNotificationsRead(upTo = null) {
  if (upTo == null) db.prepare('UPDATE notifications SET read_at = ? WHERE read_at IS NULL').run(Date.now());
  else db.prepare('UPDATE notifications SET read_at = ? WHERE read_at IS NULL AND id <= ?').run(Date.now(), Number(upTo));
}
