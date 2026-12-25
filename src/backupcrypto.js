import fs from 'node:fs';
import path from 'node:path';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { config } from './env.js';
import { protectToken, revealToken } from './secrets.js';

const KEY_FILE = path.join(config.dataDir, 'backup.key');
const MAGIC = Buffer.from('NFABK1');

// Читает существующий ключ. Файл есть, но не расшифровался — это ошибка, а не повод создать новый ключ:
// иначе старые .sqlite.enc навсегда перестанут открываться.
function loadKey() {
  let stored;
  try {
    stored = fs.readFileSync(KEY_FILE, 'utf8').trim();
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw new Error('Не удалось прочитать ключ бэкапов: ' + (e.message || e), { cause: e });
  }
  const h = revealToken(stored);
  if (!/^[0-9a-f]{64}$/i.test(h)) {
    throw new Error(
      'Не удалось расшифровать data/backup.key. Файл оставлен без изменений: новые бэкапы не создаются, старые ещё можно открыть с исходным ключом.'
    );
  }
  return Buffer.from(h, 'hex');
}

function getKey() {
  const existing = loadKey();
  if (existing) return existing;
  const key = randomBytes(32);
  try {
    fs.writeFileSync(KEY_FILE, protectToken(key.toString('hex')), { flag: 'wx' });
  } catch (e) {
    // Параллельный процесс успел создать ключ — читаем его, а не перезаписываем.
    if (e.code === 'EEXIST') {
      const raced = loadKey();
      if (raced) return raced;
    }
    throw new Error('Не удалось сохранить новый ключ бэкапов: ' + (e.message || e), { cause: e });
  }
  return key;
}

export function encryptBackup(buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getKey(), iv);
  const enc = Buffer.concat([cipher.update(buffer), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), enc]);
}

export function decryptBackup(buffer) {
  if (!buffer || buffer.length < 6 + 12 + 16 || !buffer.subarray(0, 6).equals(MAGIC)) throw new Error('Не формат зашифрованного бэкапа');
  const iv = buffer.subarray(6, 18);
  const tag = buffer.subarray(18, 34);
  const enc = buffer.subarray(34);
  const key = loadKey();
  if (!key) throw new Error('Нет ключа бэкапов (data/backup.key) — расшифровать нельзя');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]);
}
