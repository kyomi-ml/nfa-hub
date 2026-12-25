import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nfahub-key-test-'));
process.env.NFA_CONFIG_DIR = path.join(tmp, 'config');
process.env.DATA_DIR = path.join(tmp, 'data');
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });

const { encryptBackup, decryptBackup } = await import('../src/backupcrypto.js');

after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('ключа бэкапов: нечитаемый key-файл не перезаписывается, старые бэкапы остаются', () => {
  const buf = encryptBackup(Buffer.from('hello'));
  assert.deepEqual(decryptBackup(buf), Buffer.from('hello'));
  const keyFile = path.join(tmp, 'data', 'backup.key');
  const saved = fs.readFileSync(keyFile);
  fs.writeFileSync(keyFile, 'not-a-key');
  assert.throws(() => encryptBackup(Buffer.from('x')), /backup\.key/);
  assert.equal(fs.readFileSync(keyFile, 'utf8'), 'not-a-key');
  fs.writeFileSync(keyFile, saved);
  assert.deepEqual(decryptBackup(buf), Buffer.from('hello'));
});
