import fs from 'node:fs';
import path from 'node:path';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { config } from './env.js';
import { protectToken, revealToken } from './secrets.js';

const KEY_FILE = path.join(config.dataDir, 'backup.key');
const MAGIC = Buffer.from('NFABK1');

function getKey() {
  try {
    if (fs.existsSync(KEY_FILE)) {
      const h = revealToken(fs.readFileSync(KEY_FILE, 'utf8').trim());
      if (/^[0-9a-f]{64}$/i.test(h)) return Buffer.from(h, 'hex');
    }
  } catch {
    /* recreate below */
  }
  const key = randomBytes(32);
  try {
    fs.writeFileSync(KEY_FILE, protectToken(key.toString('hex')));
  } catch {
    /* ignore */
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
  const decipher = createDecipheriv('aes-256-gcm', getKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]);
}
