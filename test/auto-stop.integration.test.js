import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nfahub-autostop-test-'));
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

test('server stops automatically when the last SSE tab disconnects (after grace)', async () => {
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
      AUTO_STOP_GRACE_MS: '200',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let exited = false;
  child.on('exit', () => {
    exited = true;
  });
  try {
    for (let i = 0; i < 100; i += 1) {
      try {
        if ((await fetch(base + '/api/health')).ok) break;
      } catch {
        /* retry */
      }
      await sleep(100);
    }
    const ctrl = new AbortController();
    const res = await fetch(base + '/api/events', { signal: ctrl.signal });
    const reader = res.body.getReader();
    await reader.read();
    ctrl.abort();
    for (let i = 0; i < 30 && !exited; i += 1) await sleep(100);
    assert.equal(exited, true, 'server should exit after last SSE client disconnects');
  } finally {
    if (!exited) child.kill();
    try {
      fs.rmSync(path.join(root, '.stop'), { force: true });
      fs.rmSync(tmp, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
});
