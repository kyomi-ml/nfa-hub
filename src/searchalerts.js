import { db, getMeta, setMeta } from './db.js';
import { addNotification } from './notifications.js';

function searchText(raw) {
  return [
    String(raw.id),
    raw.persona_name || '',
    raw.country || '',
    raw.steam_guard || '',
    ...(Array.isArray(raw.games) ? raw.games : []).map((g) => g?.name || ''),
  ]
    .join(' ')
    .toLowerCase();
}

// Уведомления по сохранённым поискам: что нового появилось в каталоге с прошлой проверки.
export function checkSavedSearchAlerts(now = Date.now()) {
  let prefs = null;
  try {
    prefs = JSON.parse(getMeta('ui_prefs', '{}'));
  } catch {
    /* ignore */
  }
  if (!prefs || typeof prefs !== 'object') prefs = {};
  const searches = (Array.isArray(prefs.savedSearches) ? prefs.savedSearches : []).filter((s) => s && String(s.q || '').trim());
  if (!searches.length) {
    setMeta('search_alerts_at', String(now));
    return 0;
  }
  const since = Number(getMeta('search_alerts_at', '0')) || 0;
  if (!since) {
    // Первый запуск: запоминаем точку отсчёта, старые лоты не алертим.
    setMeta('search_alerts_at', String(now));
    return 0;
  }
  const rows = db.prepare('SELECT id, raw FROM catalog WHERE added_at > 0 AND added_at > ? AND added_at <= ?').all(since, now);
  let sent = 0;
  if (rows.length) {
    const lots = [];
    for (const r of rows) {
      try {
        lots.push({ id: r.id, text: searchText(JSON.parse(r.raw)) });
      } catch {
        /* битый raw — пропускаем */
      }
    }
    for (const s of searches) {
      const q = String(s.q || '')
        .trim()
        .toLowerCase();
      const hits = lots.filter((l) => l.text.includes(q));
      if (!hits.length) continue;
      const label = String(s.label || s.q).slice(0, 120);
      addNotification(
        'search',
        'Сохранённый поиск: ' + label,
        'Новых лотов: ' +
          hits.length +
          ' · ' +
          hits
            .slice(0, 5)
            .map((h) => '#' + h.id)
            .join(', ') +
          (hits.length > 5 ? ' …' : ''),
        { search: label, ids: hits.slice(0, 30).map((h) => h.id) }
      );
      sent += 1;
    }
  }
  setMeta('search_alerts_at', String(now));
  return sent;
}
