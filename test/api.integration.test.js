import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nfahub-api-test-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}
function rawRequest(port, { path: pathname, method = 'GET', headers = {}, body = '' }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method, headers }, (res) => {
      let text = '';
      res.on('data', (d) => (text += d));
      res.on('end', () => resolve({ status: res.statusCode, body: text }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

test('local API: auto profile, onboarding, CSRF, marks, analytics, backup, attachment validation and shutdown', async () => {
  const port = await freePort();
  const base = 'http://127.0.0.1:' + port;
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      DATA_DIR: path.join(tmp, 'data'),
      NFA_CONFIG_DIR: path.join(tmp, 'config'),
      OPEN_BROWSER: '0',
      NFA_DISABLE_WORKERS: '1',
      NFA_DISABLE_NETWORK: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (d) => {
    log += d;
  });
  child.stderr.on('data', (d) => {
    log += d;
  });
  let exited = false;
  child.on('exit', () => {
    exited = true;
  });
  try {
    let up = false;
    for (let i = 0; i < 100; i += 1) {
      if (exited) break;
      try {
        const r = await fetch(base + '/api/health');
        if (r.ok) {
          up = true;
          break;
        }
      } catch {
        /* retry */
      }
      await sleep(100);
    }
    assert.equal(up, true, 'server did not start: ' + log.slice(-2000));
    const health = await (await fetch(base + '/api/health')).json();
    assert.equal(health.ok, true);
    assert.equal(health.local, true);
    const me = await (await fetch(base + '/api/me')).json();
    assert.equal(me.user.onboarded, false);
    // DNS rebinding: чужой Host с совпадающим Origin должен отбиваться.
    const evilBody = JSON.stringify({ accountId: 555555, state: 'favorite' });
    const evil = await rawRequest(port, {
      path: '/api/marks',
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': String(Buffer.byteLength(evilBody)),
        origin: 'http://evil.example:' + port,
        host: 'evil.example:' + port,
      },
      body: evilBody,
    });
    assert.equal(evil.status, 403);
    assert.equal((await (await fetch(base + '/api/marks')).json()).marks[555555], undefined);
    const goodMark = await rawRequest(port, {
      path: '/api/marks',
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(evilBody)), origin: base, host: '127.0.0.1:' + port },
      body: evilBody,
    });
    assert.equal(goodMark.status, 200);
    assert.ok(me.version);
    assert.ok(me.configFile);
    const bad = await fetch(base + '/api/onboarding', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://evil.invalid' },
      body: JSON.stringify({ filters: {} }),
    });
    assert.equal(bad.status, 403);
    const on = await fetch(base + '/api/onboarding', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ filters: { minBalanceUsd: 2, maxRubPerUsd: 20 } }),
    });
    assert.equal(on.status, 200);
    assert.equal((await on.json()).ok, true);
    const me2 = await (await fetch(base + '/api/me')).json();
    assert.equal(me2.user.onboarded, true);
    const prefResp = await fetch(base + '/api/me/prefs', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ quietHours: true, savedSearches: [{ label: 'x', q: 'rust', sort: 'value' }] }),
    });
    assert.equal(prefResp.status, 200);
    assert.equal((await prefResp.json()).uiPrefs.quietHours, true);
    const me3 = await (await fetch(base + '/api/me')).json();
    assert.equal(me3.uiPrefs.savedSearches[0].q, 'rust');
    const mark = await (
      await fetch(base + '/api/marks', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ accountId: 123, state: 'favorite' }),
      })
    ).json();
    assert.equal(mark.marks[123], 'favorite');
    const an = await (await fetch(base + '/api/analytics')).json();
    assert.equal(an.ok, true);
    assert.equal(an.hours.length, 24);
    const notes = await (await fetch(base + '/api/notifications?after=0&limit=10')).json();
    assert.ok(Array.isArray(notes.notifications));
    assert.equal(typeof notes.latestId, 'number');
    const overview = await (await fetch(base + '/api/admin/overview')).json();
    assert.equal(overview.configFile, path.join(tmp, 'config', '.env'));
    assert.ok(overview.details);
    const backup = await (await fetch(base + '/api/admin/backup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
    assert.equal(backup.ok, true);
    assert.ok(fs.existsSync(path.join(tmp, 'data', 'backups', backup.name)));
    const badAttach = await fetch(base + '/api/orders/999/attachments', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'x.png', mime: 'image/png', data: 'AAAA' }),
    });
    assert.equal(badAttach.status, 404);
    const csv = await fetch(base + '/api/export/orders.csv');
    assert.equal(csv.status, 200);
    assert.match(await csv.text(), /order_id,item_id/);
    const sd = await (await fetch(base + '/api/shutdown', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
    assert.equal(sd.ok, true);
    for (let i = 0; i < 30 && !exited; i += 1) await sleep(100);
    assert.equal(exited, true, 'server did not exit after shutdown');
  } finally {
    if (!exited) child.kill();
    for (let i = 0; i < 20; i += 1) {
      if (exited) break;
      await sleep(100);
    }
    try {
      fs.rmSync(path.join(root, '.stop'), { force: true });
    } catch {
      /* ignore */
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
