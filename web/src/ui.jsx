import React from 'react';

export async function api(path, options = {}) {
  const headers = { ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}), ...(options.headers || {}) };
  const res = await fetch(path, { credentials: 'same-origin', ...options, headers });
  let j = null;
  try {
    j = await res.json();
  } catch {
    /* не json */
  }
  if (!res.ok) {
    const e = new Error(j?.message || j?.error || 'HTTP ' + res.status);
    e.status = res.status;
    e.code = j?.error;
    throw e;
  }
  return j;
}
export function post(path, body) {
  return api(path, { method: 'POST', body: JSON.stringify(body ?? {}) });
}

let displayTz = 'Europe/Moscow';
export function setDisplayTz(tz) {
  if (tz) displayTz = tz;
}
export function fmtNum(v, digits = 2) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('ru-RU', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}
export function fmtDate(iso, tz = displayTz) {
  if (!iso) return '—';
  const t = typeof iso === 'number' ? iso : Date.parse(iso);
  if (!Number.isFinite(t)) return '—';
  return new Date(t).toLocaleString('ru-RU', { timeZone: tz, day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}
export function fmtTime(ms, tz = displayTz) {
  if (!ms) return '—';
  try {
    return new Date(Number(ms)).toLocaleTimeString('ru-RU', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return '—';
  }
}
export function timeAgo(iso) {
  if (!iso) return '';
  const s = Math.max(0, (Date.now() - (typeof iso === 'number' ? iso : Date.parse(iso))) / 1000);
  if (!Number.isFinite(s)) return '';
  if (s < 60) return 'только что';
  if (s < 3600) return Math.round(s / 60) + ' мин назад';
  if (s < 86400) return Math.round(s / 3600) + ' ч назад';
  return Math.round(s / 86400) + ' дн назад';
}

export function Logo({ compact = false }) {
  return (
    <a
      className="brand"
      href="/"
      onClick={(e) => {
        if (e.currentTarget.getAttribute('href') === '/') {
          e.preventDefault();
          window.location.assign('/');
        }
      }}
    >
      <img className="logo-img" src="/logo.png" alt="NFA Hub" width="44" height="44" />
      <span>
        <span className="brand-name">NFA HUB</span>
        {!compact ? <div className="brand-sub">локальный радар · nfaaccounts.com</div> : null}
      </span>
    </a>
  );
}

export function CopyButton({ text, label = 'Копировать' }) {
  const [done, setDone] = React.useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(String(text ?? ''));
      setDone(true);
      setTimeout(() => setDone(false), 1400);
    } catch {
      /* ignore */
    }
  }
  return (
    <button type="button" className="copy-btn" onClick={copy}>
      {done ? 'Скопировано' : label}
    </button>
  );
}
