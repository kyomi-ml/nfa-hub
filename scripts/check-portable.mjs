import fs from 'node:fs';
const file = process.argv[2] || 'dist/NFA-Hub.exe';
const b = fs.readFileSync(file);
if (b.length < 16) throw new Error('too small');
const pe = b.readUInt32LE(0x3c);
const magic = b.readUInt16LE(pe + 24);
const dirs = pe + 24 + (magic === 0x20b ? 112 : 96);
const certOffset = b.readUInt32LE(dirs + 32);
const certSize = b.readUInt32LE(dirs + 36);
const signed = certOffset > 0 && certOffset < b.length && certSize > 0;
const dataEnd = signed ? certOffset : b.length;
for (let pad = 0; pad < 8; pad++) {
  const end = dataEnd - pad; if (end < 16) break;
  const len = Number(b.readBigInt64LE(end - 8));
  if (!(len > 0 && len <= end - 8)) continue;
  const off = end - 8 - len;
  if (b.subarray(off, off + 4).toString('hex') !== '504b0304') continue;
  console.log(JSON.stringify({ ok: true, file, signed, certOffset, certSize, pad, payloadLength: len, payloadOffset: off }));
  process.exit(0);
}
console.error(JSON.stringify({ ok: false, file, signed, certOffset, certSize, error: 'No PK zip payload header found before certificate table/padding' }));
process.exit(1);
