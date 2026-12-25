import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nfahub-dbtest-'));
process.env.NFA_CONFIG_DIR = path.join(tmp, 'config');
process.env.DATA_DIR = path.join(tmp, 'data');
const { db } = await import('../src/db.js');
const n = await import('../src/notifications.js');

after(() => {
  try {
    db.close();
  } catch {
    /* ignore */
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('notifications: add, list after cursor, unread and mark read', () => {
  assert.equal(n.notificationsUnread(), 0);
  const id1 = n.addNotification('match', 'Первый', 'body', { accountId: 1 });
  const id2 = n.addNotification('burst', 'Второй', 'body2');
  assert.ok(id2 > id1);
  assert.equal(n.notificationsUnread(), 2);
  const all = n.listNotifications({ after: 0, limit: 10 });
  assert.equal(all.length, 2);
  assert.equal(all[0].data.accountId, 1);
  const tail = n.listNotifications({ after: id1, limit: 10 });
  assert.equal(tail.length, 1);
  assert.equal(tail[0].kind, 'burst');
  n.markNotificationsRead(id1);
  assert.equal(n.notificationsUnread(), 1);
  n.markNotificationsRead();
  assert.equal(n.notificationsUnread(), 0);
});

test('listRecentNotifications: последние N по возрастанию id', () => {
  for (let i = 0; i < 150; i += 1) n.addNotification('match', 'm' + i, '');
  const recent = n.listRecentNotifications(100);
  assert.equal(recent.length, 100);
  assert.equal(recent[0].title, 'm50');
  assert.equal(recent[recent.length - 1].title, 'm149');
  const all = n.listNotifications({ after: 0, limit: 200 });
  assert.equal(all.length, 152);
  assert.equal(all[0].title, 'Первый');
});
