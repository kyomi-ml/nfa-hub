import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nfahub-restore-test-'));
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
let child = null;
let base = '';
async function start() {
  const port = await freePort();
  base = 'http://127.0.0.1:' + port;
  child = spawn(process.execPath, ['src/index.js'], {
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
  for (let i = 0; i < 100; i += 1) {
    try {
      const r = await fetch(base + '/api/health');
      if (r.ok) return;
    } catch {
      /* retry */
    }
    await sleep(100);
  }
  throw new Error('server did not start: ' + log.slice(-2000));
}
async function waitExit() {
  for (let i = 0; i < 50 && child.exitCode === null; i += 1) await sleep(100);
  return child.exitCode !== null;
}
async function post(p, body = {}) {
  return fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
}

test('backup restore: picks a backup, restores it on next start and keeps data', async () => {
  try {
    await start();
    assert.equal((await post('/api/onboarding', { filters: { minBalanceUsd: 2 } })).status, 200);
    await post('/api/marks', { accountId: 777, state: 'favorite' });
    const bk = await (await post('/api/admin/backup')).json();
    assert.equal(bk.ok, true);
    await post('/api/marks', { accountId: 777, state: null });
    assert.equal((await (await fetch(base + '/api/me')).json()).marks[777], undefined);
    const rr = await post('/api/admin/restore', { name: bk.name });
    assert.equal(rr.status, 200);
    assert.equal((await rr.json()).ok, true);
    assert.equal(await waitExit(), true);
    await start();
    const me = await (await fetch(base + '/api/me')).json();
    assert.equal(me.user.onboarded, true);
    assert.equal(me.marks[777], 'favorite');
    await post('/api/shutdown');
    await waitExit();
  } finally {
    if (child && child.exitCode === null) child.kill();
    await sleep(300);
    try {
      fs.rmSync(path.join(root, '.stop'), { force: true });
    } catch {
      /* ignore */
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
