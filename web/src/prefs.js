// Настройки интерфейса, которые должны совпадать в окне приложения и вкладке браузера.
const KEY = {
  lang: 'nfa_lang',
  quietHours: 'nfa_quiet_hours',
  snoozeUntil: 'nfa_snooze_until',
  lastVisit: 'nfa_last_visit',
  savedSearches: 'nfa_saved_searches',
};

export function saveUiPrefs(patch) {
  try {
    fetch('/api/me/prefs', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch), keepalive: true }).catch(() => {});
  } catch {
    /* ignore */
  }
}

export function applyUiPrefs(prefs) {
  if (!prefs || typeof prefs !== 'object') return;
  try {
    if (prefs.lang === 'ru' || prefs.lang === 'en') localStorage.setItem(KEY.lang, prefs.lang);
    if (typeof prefs.quietHours === 'boolean') localStorage.setItem(KEY.quietHours, prefs.quietHours ? '1' : '0');
    if (Number.isFinite(Number(prefs.snoozeUntil))) localStorage.setItem(KEY.snoozeUntil, String(prefs.snoozeUntil));
    if (Number.isFinite(Number(prefs.lastVisit))) localStorage.setItem(KEY.lastVisit, String(prefs.lastVisit));
    if (Array.isArray(prefs.savedSearches)) localStorage.setItem(KEY.savedSearches, JSON.stringify(prefs.savedSearches));
  } catch {
    /* ignore */
  }
}

// После обновления на сервере настроек ещё нет — переносим то, что уже лежит в этом браузере.
export function pushLocalUiPrefs() {
  try {
    let saved = [];
    try {
      saved = JSON.parse(localStorage.getItem(KEY.savedSearches) || '[]');
    } catch {
      saved = [];
    }
    saveUiPrefs({
      lang: localStorage.getItem(KEY.lang) === 'en' ? 'en' : 'ru',
      quietHours: localStorage.getItem(KEY.quietHours) === '1',
      snoozeUntil: Number(localStorage.getItem(KEY.snoozeUntil) || 0) || 0,
      lastVisit: Number(localStorage.getItem(KEY.lastVisit) || 0) || 0,
      savedSearches: Array.isArray(saved) ? saved : [],
    });
  } catch {
    /* ignore */
  }
}
