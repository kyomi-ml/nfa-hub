import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nfahub-search-alert-test-'));
process.env.NFA_CONFIG_DIR = path.join(tmp, 'config');
process.env.DATA_DIR = path.join(tmp, 'data');

const { db, setMeta, getMeta } = await import('../src/db.js');
const { checkSavedSearchAlerts } = await import('../src/searchalerts.js');

after(() => {
  try {
    db.close();
  } catch {
    /* ignore */
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});

let nextId = 5000;
function addLot(addedAt, games) {
  nextId += 1;
  db.prepare('INSERT INTO catalog (id, raw, updated_at, added_at) VALUES (?,?,?,?)').run(
    nextId,
    JSON.stringify({ id: nextId, persona_name: 'p' + nextId, games: games.map((name) => ({ name })) }),
    addedAt,
    addedAt
  );
  return nextId;
}

test('сохранённые поиски присылают уведомления только о новых подходящих лотах', () => {
  setMeta('ui_prefs', JSON.stringify({ savedSearches: [{ label: 'CS2', q: 'counter-strike', sort: 'value' }] }));
  assert.equal(checkSavedSearchAlerts(100000), 0, 'первый запуск — только точка отсчёта');
  assert.equal(getMeta('search_alerts_at'), '100000');
  const hitId = addLot(150000, ['Counter-Strike 2']);
  assert.equal(checkSavedSearchAlerts(200000), 1);
  const n = db.prepare("SELECT * FROM notifications WHERE kind = 'search' ORDER BY id DESC LIMIT 1").get();
  assert.match(n.title, /CS2/);
  assert.match(n.body, new RegExp('#' + hitId));
  assert.equal(checkSavedSearchAlerts(250000), 0);
  addLot(300000, ['Rust']);
  assert.equal(checkSavedSearchAlerts(350000), 0);
  addLot(360000, ['Counter-Strike 2']);
  assert.equal(checkSavedSearchAlerts(400000), 1);
  setMeta('ui_prefs', JSON.stringify({ savedSearches: [] }));
  addLot(450000, ['Counter-Strike 2']);
  assert.equal(checkSavedSearchAlerts(500000), 0);
  assert.equal(getMeta('search_alerts_at'), '500000');
});
