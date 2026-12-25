import { useState } from 'react';
import { GlassCard } from './components/liquid-glass';

const NUM = [
  ['minPrice', 'Цена от, ₽'],
  ['maxPrice', 'Цена до, ₽'],
  ['minBalanceUsd', 'Баланс от, $'],
  ['maxBalanceUsd', 'Баланс до, $'],
  ['minRubPerUsd', 'Цена за $1 от'],
  ['maxRubPerUsd', 'Цена за $1 до'],
  ['hotRubPerUsd', 'Порог «очень выгодно», ₽/$1'],
  ['minLevel', 'Уровень от'],
  ['maxLevel', 'Уровень до'],
  ['minHours', 'Часов от'],
  ['maxHours', 'Часов до'],
  ['minGameCount', 'Игр от'],
  ['maxGameCount', 'Игр до'],
  ['minDiscount', 'Скидка от, %'],
  ['minOfflineDays', 'Офлайн от, дней'],
  ['minInventoryValue', 'Инвентарь от, ₽'],
  ['maxInventoryValue', 'Инвентарь до, ₽'],
  ['minElo', 'CS2 Elo от'],
  ['minMedals', 'Медалей от'],
];
const TOGGLES = [
  ['withBalance', 'Только с балансом'],
  ['noVac', 'Без VAC'],
  ['noCommunityBan', 'Без комм. бана'],
  ['noTradeBan', 'Без trade ban'],
  ['noLimited', 'Без limited'],
  ['cs2Prime', 'Только CS2 Prime'],
  ['hasKnife', 'Только с ножом'],
  ['withInventory', 'Только с инвентарём'],
];
const splitList = (s) =>
  String(s || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
function toLocal(f) {
  return {
    ...f,
    games: Array.isArray(f.games) ? f.games.join(', ') : f.games || '',
    excludeGames: Array.isArray(f.excludeGames) ? f.excludeGames.join(', ') : f.excludeGames || '',
    wallets: Array.isArray(f.wallets) ? f.wallets.join(', ') : f.wallets || '',
    country: Array.isArray(f.country) ? f.country.join(', ') : f.country || '',
    hasPayment: f.hasPayment === true ? 'yes' : f.hasPayment === false ? 'no' : 'any',
  };
}

export default function FiltersForm({ initial, onSubmit, submitLabel = 'Сохранить фильтры', busy = false }) {
  const [f, setF] = useState(() => toLocal(initial || {}));
  const [msg, setMsg] = useState('');
  const set = (k, v) => {
    setF((p) => ({ ...p, [k]: v }));
    setMsg('');
  };
  async function submit(e) {
    e.preventDefault();
    setMsg('');
    const payload = { ...f };
    for (const [k] of NUM) payload[k] = f[k] === '' || f[k] === null || f[k] === undefined ? null : Number(f[k]);
    payload.games = splitList(f.games);
    payload.excludeGames = splitList(f.excludeGames);
    payload.wallets = splitList(f.wallets).map((x) => x.toUpperCase());
    payload.country = splitList(f.country).map((x) => x.toUpperCase());
    payload.hasPayment = f.hasPayment === 'yes' ? true : f.hasPayment === 'no' ? false : null;
    for (const [k] of TOGGLES) payload[k] = Boolean(f[k]);
    try {
      await onSubmit(payload);
      setMsg('Сохранено');
    } catch (err) {
      setMsg('Ошибка: ' + (err.message || err));
    }
  }
  return (
    <form onSubmit={submit}>
      <div className="form-section">
        <h3>Деньги и выгода</h3>
        <div className="filter-grid">
          {NUM.slice(0, 7).map(([k, label]) => (
            <label key={k}>
              <span className="field-label">{label}</span>
              <input className="glass-input" type="number" step="0.1" value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)} />
            </label>
          ))}
          <label className="check-row" style={{ alignSelf: 'end', paddingBottom: 8 }}>
            <input type="checkbox" checked={Boolean(f.withBalance)} onChange={(e) => set('withBalance', e.target.checked)} />
            <span>Только с балансом</span>
          </label>
        </div>
      </div>
      <div className="form-section">
        <h3>Аккаунт</h3>
        <div className="filter-grid">
          {NUM.slice(7).map(([k, label]) => (
            <label key={k}>
              <span className="field-label">{label}</span>
              <input className="glass-input" type="number" step="1" value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)} />
            </label>
          ))}
        </div>
      </div>
      <div className="form-section">
        <h3>Ограничения и функции</h3>
        <div className="check-grid">
          {TOGGLES.map(([k, label]) => (
            <label key={k} className="check-row">
              <input type="checkbox" checked={Boolean(f[k])} onChange={(e) => set(k, e.target.checked)} />
              <span>{label}</span>
            </label>
          ))}
        </div>
        <div className="filter-grid mt-3">
          <label>
            <span className="field-label">Steam Guard</span>
            <select className="glass-input" value={f.guard || ''} onChange={(e) => set('guard', e.target.value || null)}>
              <option value="">Любой</option>
              <option value="linked">Привязан</option>
              <option value="unlinked">Не привязан</option>
            </select>
          </label>
          <label>
            <span className="field-label">Есть способ оплаты</span>
            <select className="glass-input" value={f.hasPayment || 'any'} onChange={(e) => set('hasPayment', e.target.value)}>
              <option value="any">Не важно</option>
              <option value="yes">Только с оплатой</option>
              <option value="no">Только без оплаты</option>
            </select>
          </label>
          <label>
            <span className="field-label">Валюты баланса (через запятую)</span>
            <input className="glass-input" value={f.wallets || ''} onChange={(e) => set('wallets', e.target.value)} placeholder="USD, EUR, RUB" />
          </label>
          <label>
            <span className="field-label">Страны (коды через запятую)</span>
            <input className="glass-input" value={f.country || ''} onChange={(e) => set('country', e.target.value)} placeholder="RU, KZ, BY" />
          </label>
        </div>
      </div>
      <div className="form-section">
        <h3>Поиск и сортировка</h3>
        <div className="filter-grid">
          <label>
            <span className="field-label">Поиск по нику / id / игре</span>
            <input className="glass-input" value={f.q || ''} onChange={(e) => set('q', e.target.value)} placeholder="Rust, CS2, ник…" />
          </label>
          <label>
            <span className="field-label">Игры включая (через запятую)</span>
            <input className="glass-input" value={f.games || ''} onChange={(e) => set('games', e.target.value)} placeholder="Rust, Counter-Strike 2" />
          </label>
          <label>
            <span className="field-label">Игры исключая</span>
            <input className="glass-input" value={f.excludeGames || ''} onChange={(e) => set('excludeGames', e.target.value)} placeholder="Dota 2" />
          </label>
          <label>
            <span className="field-label">Сортировка</span>
            <select className="glass-input" value={f.sort || 'value'} onChange={(e) => set('sort', e.target.value)}>
              <option value="value">По выгоде ₽/$1</option>
              <option value="score">По скорингу (выгода + уровень/VAC)</option>
              <option value="price_asc">Дешевле</option>
              <option value="price_desc">Дороже</option>
              <option value="balance_desc">Больше баланс</option>
              <option value="level_desc">Выше уровень</option>
              <option value="hours_desc">Больше часов</option>
              <option value="discount_desc">Больше скидка</option>
              <option value="newest">Новые</option>
            </select>
          </label>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 mt-4">
        <button className="btn primary" type="submit" disabled={busy}>
          {busy ? 'Сохраняю…' : submitLabel}
        </button>
        {msg ? <span className="chip">{msg}</span> : null}
        <span className="muted text-xs">
          Фильтры применяются после полного сбора каталога; смена фильтра пересчитывает совпадения без уведомлений — уведомления приходят только о новых лотах.
        </span>
      </div>
    </form>
  );
}
