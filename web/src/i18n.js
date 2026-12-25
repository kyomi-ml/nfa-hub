import dict from './i18n-dict.json';

const KEY = 'nfa_lang';
const entries = Object.entries(dict).sort((a, b) => b[0].length - a[0].length);
const map = new Map(entries);
const escapeRe = (s) => s.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&');
const pattern = new RegExp(entries.map(([k]) => escapeRe(k)).join('|'), 'g');
let applying = false;

function translateText(text) {
  if (!text || !/[А-Яа-яЁё]/.test(text)) return text;
  return text.replace(pattern, (m) => map.get(m) || m);
}

function walk(node) {
  if (!node) return;
  if (node.nodeType === Node.TEXT_NODE) {
    if (node.parentElement && node.parentElement.closest('pre,script,style')) return;
    const t = translateText(node.nodeValue);
    if (t !== node.nodeValue) {
      applying = true;
      try {
        node.nodeValue = t;
      } finally {
        applying = false;
      }
    }
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  if (node.matches && node.matches('pre,script,style')) return;
  for (const attr of ['placeholder', 'title', 'aria-label', 'alt']) {
    const v = node.getAttribute && node.getAttribute(attr);
    if (v && /[А-Яа-яЁё]/.test(v)) {
      const t = translateText(v);
      if (t !== v) {
        applying = true;
        try {
          node.setAttribute(attr, t);
        } finally {
          applying = false;
        }
      }
    }
  }
  for (const child of Array.from(node.childNodes)) walk(child);
}

export function currentLang() {
  try {
    return localStorage.getItem(KEY) === 'en' ? 'en' : 'ru';
  } catch {
    return 'ru';
  }
}

export function setLang(lang) {
  try {
    localStorage.setItem(KEY, lang === 'en' ? 'en' : 'ru');
  } catch {
    /* ignore */
  }
  document.documentElement.lang = lang === 'en' ? 'en' : 'ru';
}

export function toggleLang() {
  const next = currentLang() === 'en' ? 'ru' : 'en';
  setLang(next);
  try {
    fetch('/api/me/prefs', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lang: next }), keepalive: true }).catch(
      () => {}
    );
  } catch {
    /* ignore */
  }
  window.location.reload();
}

export function initI18n() {
  const lang = currentLang();
  document.documentElement.lang = lang === 'en' ? 'en' : 'ru';
  if (lang !== 'en') return;
  document.title = 'NFA Hub — local window to the best NFA accounts';
  const start = () => {
    walk(document.body);
    const obs = new MutationObserver((muts) => {
      if (applying) return;
      for (const m of muts) {
        if (m.type === 'childList') for (const n of m.addedNodes) walk(n);
        else if (m.type === 'characterData') walk(m.target.parentElement || m.target);
        else if (m.type === 'attributes') walk(m.target);
      }
    });
    obs.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['placeholder', 'title', 'aria-label', 'alt'],
    });
  };
  if (document.body) start();
  else window.addEventListener('DOMContentLoaded', start, { once: true });
}
