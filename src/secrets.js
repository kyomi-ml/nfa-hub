import { spawnSync } from 'node:child_process';
import { logLine } from './runtime.js';

const PREFIX = 'dpapi1:';
const cache = new Map();
const isWin = process.platform === 'win32';

const PROTECT =
  'Add-Type -AssemblyName System.Security; $s=[Console]::In.ReadToEnd(); $b=[Text.Encoding]::UTF8.GetBytes($s); $e=[Security.Cryptography.ProtectedData]::Protect($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Out.Write([Convert]::ToBase64String($e))';
const REVEAL =
  'Add-Type -AssemblyName System.Security; $s=[Console]::In.ReadToEnd(); $b=[Convert]::FromBase64String($s); $e=[Security.Cryptography.ProtectedData]::Unprotect($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Out.Write([Text.Encoding]::UTF8.GetString($e))';

function runPowerShell(script, input) {
  const enc = Buffer.from(script, 'utf16le').toString('base64');
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', enc], {
    input,
    encoding: 'utf8',
    timeout: 15000,
    windowsHide: true,
  });
  if (r.error || r.status !== 0) throw new Error(r.error?.message || r.stderr || 'DPAPI call failed');
  return String(r.stdout || '').trim();
}

// На Windows user_token шифруется через DPAPI (CurrentUser). На других ОС остаётся как есть (dev/CI).
export function protectToken(plain) {
  if (!plain || !isWin || String(plain).startsWith(PREFIX)) return plain;
  try {
    const enc = PREFIX + runPowerShell(PROTECT, String(plain));
    cache.set(enc, String(plain));
    return enc;
  } catch (e) {
    logLine('[secrets] DPAPI не смог зашифровать токен — значение сохранено как есть: ' + (e?.message || e));
    return plain;
  }
}

export function revealToken(stored) {
  if (!stored || !String(stored).startsWith(PREFIX)) return stored;
  if (cache.has(stored)) return cache.get(stored);
  try {
    const plain = runPowerShell(REVEAL, String(stored).slice(PREFIX.length));
    cache.set(stored, plain);
    return plain;
  } catch {
    return '';
  }
}

export function isProtectedToken(stored) {
  return Boolean(stored && String(stored).startsWith(PREFIX));
}
