import { useEffect, useMemo, useRef, useState } from 'react';
import { GlassCard, GlassButton, GlassTabs } from './components/liquid-glass';
import FiltersForm from './FiltersForm.jsx';
import { api, post, fmtNum, fmtDate, fmtTime, timeAgo, CopyButton, setDisplayTz } from './ui.jsx';
import { currentLang, toggleLang } from './i18n.js';
import { saveUiPrefs } from './prefs.js';

function StatStrip({ items }) {
  return (
    <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))' }}>
      {items.map((x) => (
        <div key={x[0]}>
          <div className="stat-label">{x[0]}</div>
          <div className="stat-num">{x[1]}</div>
          {x[2] ? <div className="stat-sub">{x[2]}</div> : null}
        </div>
      ))}
    </div>
  );
}

function ScanBanner({ boot }) {
  const h = boot.health || {};
  if (h.scanning)
    return (
      <GlassCard className="scan-banner mb-4">
        <div className="min-w-0">
          <div className="eyebrow">идёт поиск</div>
          <div className="scan-title">Сканирую каталог nfaaccounts.com…</div>
          <div className="muted text-xs mt-1">Полный обход занимает около минуты. Аккаунты появятся здесь автоматически — вкладку перезагружать не нужно.</div>
          <div className="muted text-xs mt-1 scan-sub">{h.scanLog ? h.scanLog : 'Собираю срезы по цене, уровню и часам…'}</div>
        </div>
      </GlassCard>
    );
  if (!boot.counts.catalog)
    return (
      <GlassCard className="scan-banner mb-4">
        <div>
          <div className="eyebrow">подготовка</div>
          <div className="scan-title">Каталог ещё не собран</div>
          <div className="muted text-xs mt-1">Сейчас запустится первый полный обход — через минуту здесь появятся аккаунты.</div>
        </div>
      </GlassCard>
    );
  return null;
}

function MatchCard({ m, onBuy, marks, onMark, watched, onWatch, onHistory, onCompare, compareOn }) {
  const flags = [];
  if (m.vacBanned) flags.push('VAC');
  if (m.communityBanned) flags.push('комм. бан');
  if (m.tradeBan) flags.push('trade ban');
  if (m.limited) flags.push('limited');
  if (m.cs2Prime) flags.push('CS2 Prime');
  if (m.hasKnife) flags.push('нож');
  const mark = marks?.[m.id] || '';
  const gap = m.belowMedianPercent;
  return (
    <div className={'account-card ' + (m.isHot ? 'hot' : '')}>
      <div className="acct-head">
        <div className="acct-id">
          #{m.id}
          <b>{m.persona || 'без ника'}</b>
        </div>
        <span className={'tier ' + (m.isHot ? 'hot' : 'good')}>{m.isHot ? 'очень выгодно' : 'подходит'}</span>
      </div>
      <div className="acct-main">
        <div>
          <div className="acct-price">{fmtNum(m.price, 0)} ₽</div>
          <div className="acct-sub">цена</div>
        </div>
        <div>
          <div className="acct-price">${fmtNum(m.usd)}</div>
          <div className="acct-sub">баланс</div>
        </div>
        <div>
          <div className="acct-price">{m.rubPerUsd == null ? '—' : fmtNum(m.rubPerUsd, 1)} ₽</div>
          <div className="acct-sub">за $1</div>
        </div>
      </div>
      {m.profitRub != null ? (
        <div className="muted text-xs" style={{ marginTop: -4 }}>
          выгода ≈ {fmtNum(m.profitRub, 0)} ₽ · ROI {fmtNum(m.roiPercent, 0)}%{m.discountPercent > 0 ? ' · скидка ' + m.discountPercent + '%' : ''}
        </div>
      ) : null}
      {gap != null ? (
        <div className="median-rule" title={'Цена за $1 относительно медианы каталога ' + fmtNum(m.medianRubPerUsd, 1) + ' ₽'}>
          <span className="median-rule-track" aria-hidden="true">
            <span className="median-rule-marker" style={{ left: Math.max(4, Math.min(96, 50 - gap / 2)) + '%' }} />
          </span>
          <b>медиана {fmtNum(m.medianRubPerUsd, 1)} ₽/$1</b>
          <span className="median-rule-score">
            {gap > 0.5 ? 'ниже на ' + fmtNum(gap, 0) + '%' : 'на уровне'} · скор {fmtNum(m.dealScore, 0)}
          </span>
        </div>
      ) : null}
      <div className="acct-chips">
        <span>уровень {m.level ?? '—'}</span>
        <span>{fmtNum(m.totalHours, 0)} ч</span>
        <span>{m.gameCount ?? '—'} игр</span>
        <span>страна {m.country || '—'}</span>
        <span>guard {m.steamGuard || '—'}</span>
        {flags.map((x) => (
          <span key={x}>{x}</span>
        ))}
        {mark === 'favorite' ? <span>избранное</span> : null}
        {mark === 'bought' ? <span>куплено</span> : null}
      </div>
      <div className="acct-foot">
        <div className="row-actions">
          <a className="acct-link" href={m.url} target="_blank" rel="noreferrer">
            Открыть на сайте
          </a>
          <button type="button" className="btn primary" onClick={() => onBuy(m)}>
            Купить
          </button>
        </div>
        <span className="acct-meta">{fmtDate(m.lastOnline)}</span>
      </div>
      <div className="row-actions mt-2 card-actions">
        <button type="button" className="btn" onClick={() => onWatch(m)}>
          {watched ? 'Убрать из watchlist' : 'В watchlist'}
        </button>
        <button type="button" className="btn" onClick={() => onMark(m.id, mark === 'favorite' ? '' : 'favorite')}>
          {mark === 'favorite' ? 'Убрать из избранного' : 'В избранное'}
        </button>
        <button type="button" className="btn" onClick={() => onMark(m.id, mark === 'hidden' ? '' : 'hidden')}>
          {mark === 'hidden' ? 'Показать' : 'Скрыть'}
        </button>
        <button type="button" className="btn" onClick={() => onMark(m.id, mark === 'bought' ? '' : 'bought')}>
          {mark === 'bought' ? 'Снять «куплено»' : 'Куплено'}
        </button>
        <button type="button" className="btn" onClick={() => onHistory(m)}>
          История цены
        </button>
        <label className="compare-check">
          <input type="checkbox" checked={Boolean(compareOn)} onChange={() => onCompare(m)} /> Сравнить
        </label>
      </div>
    </div>
  );
}

function MatchesTab({ boot, matches, accountsData, loading, onBuy, setTab, onRefresh, marks, onMark, watchIds, onWatch, onHistory, onCompare, compareIds }) {
  const list = matches || [];
  const active = boot.presets.find((p) => p.active) || boot.presets[0];
  const f = active?.filters || {};
  const h = boot.health || {};
  const [since] = useState(() => {
    try {
      return Number(localStorage.getItem('nfa_last_visit')) || 0;
    } catch {
      return 0;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('nfa_last_visit', String(Date.now()));
    } catch {
      /* ignore */
    }
    saveUiPrefs({ lastVisit: Date.now() });
  }, []);
  const [onlyNew, setOnlyNew] = useState(false);
  const [onlyFav, setOnlyFav] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const freshCount = list.filter((m) => Number(m.matchedAt || 0) > since).length;
  const favCount = list.filter((m) => marks?.[m.id] === 'favorite').length;
  const hiddenCount = list.filter((m) => marks?.[m.id] === 'hidden').length;
  const filtered = list.filter((m) => {
    const mk = marks?.[m.id] || '';
    if (!showHidden && mk === 'hidden') return false;
    if (onlyFav && mk !== 'favorite') return false;
    if (onlyNew && !(Number(m.matchedAt || 0) > since)) return false;
    return true;
  });
  const hot = list.filter((m) => m.isHot).length;
  const noAccounts = accountsData && accountsData.accounts.length === 0;
  const digest = boot.digest || {};
  async function scanNow() {
    setBusy('scan');
    setMsg('');
    try {
      await post('/api/scan', {});
      setMsg('Полный обход запущен — смотри индикатор поиска.');
      await onRefresh();
    } catch (e) {
      setMsg('Ошибка: ' + e.message);
    }
    setBusy('');
  }
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">твой радар</div>
          <h1>Подходящие аккаунты</h1>
          <p>
            Фильтр: баланс от ${fmtNum(f.minBalanceUsd, 0)} · до {fmtNum(f.maxRubPerUsd, 1)} ₽ за $1. Новые совпадения появляются здесь автоматически.
          </p>
        </div>
        <div className="row-actions">
          <button className="btn" disabled={busy === 'scan' || h.scanning} onClick={scanNow}>
            {busy === 'scan' ? 'Запускаю…' : h.scanning ? 'Идёт поиск…' : 'Проверить сейчас'}
          </button>
          <button className="btn" onClick={onRefresh}>
            Обновить
          </button>
        </div>
      </div>
      {msg ? <div className="chip mb-3">{msg}</div> : null}
      <GlassCard className="p-4 sm:p-5 mb-4">
        <StatStrip
          items={[
            ['Подходящих', list.length],
            ['Очень выгодных', hot],
            ['В каталоге', boot.counts.catalog],
            [
              'Твой баланс',
              fmtNum(
                (accountsData?.accounts || []).reduce((s, a) => s + Number(a.balance || 0), 0),
                0
              ) + ' ₽',
            ],
          ]}
        />
        <div className="digest-row mt-3">
          <span>
            Дайджест: сегодня новых <b>{digest.newToday ?? 0}</b>
          </span>
          <span>
            за час <b>{digest.newHour ?? 0}</b>
          </span>
          <span>
            за 5 мин <b>{digest.new5m ?? 0}</b>
          </span>
          <span>
            заказов <b>{digest.orders ?? 0}</b>
          </span>
          <span>
            слетело <b>{digest.dead ?? 0}</b>
          </span>
          <span>
            возвратов <b>{digest.refunds ?? 0}</b>
          </span>
        </div>
      </GlassCard>
      {noAccounts ? (
        <GlassCard className="p-4 mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold">NFA-аккаунт не привязан</div>
            <div className="muted text-xs mt-1">Подбор работает. Для покупки, бонусов и возвратов привяжи user_token в разделе NFA-аккаунты.</div>
          </div>
          <button className="btn" onClick={() => setTab('accounts')}>
            Привязать аккаунт
          </button>
        </GlassCard>
      ) : null}
      <div className="row-actions mb-3 toggle-row">
        <button type="button" className={'btn' + (onlyNew ? ' primary' : '')} onClick={() => setOnlyNew((v) => !v)}>
          Новые с прошлого захода ({freshCount})
        </button>
        <button type="button" className={'btn' + (onlyFav ? ' primary' : '')} onClick={() => setOnlyFav((v) => !v)}>
          Избранные ({favCount})
        </button>
        <button type="button" className={'btn' + (showHidden ? ' primary' : '')} onClick={() => setShowHidden((v) => !v)}>
          Показать скрытые ({hiddenCount})
        </button>
        <span className="muted text-xs">Метки и watchlist сохраняются в базе.</span>
      </div>
      {loading && !matches ? <div className="empty">Считаю подходящие…</div> : null}
      {matches && boot.counts.catalog > 0 && filtered.length === 0 ? (
        <GlassCard className="empty">
          {list.length
            ? 'По этим переключателям ничего нет — сними фильтры выше.'
            : 'Сейчас подходящих нет. Измени фильтры или подожди — новые появятся автоматически.'}
          <div className="mt-3">
            <button className="btn" onClick={() => setTab('filters')}>
              Открыть фильтры
            </button>
          </div>
        </GlassCard>
      ) : null}
      {matches && boot.counts.catalog === 0 ? <div className="empty">Каталог ещё собирается — подходящие появятся автоматически.</div> : null}
      {filtered.length > 0 ? (
        <div className="acct-grid">
          {filtered.map((m) => (
            <MatchCard
              key={m.id}
              m={m}
              onBuy={onBuy}
              marks={marks}
              onMark={onMark}
              watched={watchIds?.has(m.id)}
              onWatch={onWatch}
              onHistory={onHistory}
              onCompare={onCompare}
              compareOn={compareIds?.includes(m.id)}
            />
          ))}
        </div>
      ) : null}
    </>
  );
}

function CatalogTab({ catalog, query, setQuery, onBuy, loading, onCompare, compareIds, onHistory }) {
  const [q, setQ] = useState(query.q || '');
  useEffect(() => {
    setQ(query.q || '');
  }, [query.q]);
  const [saved, setSaved] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('nfa_saved_searches') || '[]');
    } catch {
      return [];
    }
  });
  function search(e) {
    e.preventDefault();
    setQuery({ ...query, q, page: 1 });
  }
  function saveSearch() {
    const label = (q.trim() || 'Весь каталог') + ' · ' + query.sort;
    const next = [{ label, q, sort: query.sort }, ...saved.filter((s) => !(s.q === q && s.sort === query.sort))].slice(0, 12);
    setSaved(next);
    try {
      localStorage.setItem('nfa_saved_searches', JSON.stringify(next));
    } catch {
      /* ignore */
    }
    saveUiPrefs({ savedSearches: next });
  }
  function useSaved(s) {
    setQ(s.q);
    setQuery({ ...query, q: s.q, sort: s.sort, page: 1 });
  }
  function removeSaved(i) {
    const next = saved.filter((_, j) => j !== i);
    setSaved(next);
    try {
      localStorage.setItem('nfa_saved_searches', JSON.stringify(next));
    } catch {
      /* ignore */
    }
    saveUiPrefs({ savedSearches: next });
  }
  const rows = catalog?.rows || [];
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">весь каталог</div>
          <h1>Каталог аккаунтов</h1>
          <p>
            Все доступные лоты nfaaccounts.com. Фильтры подбора применяются на вкладке «Подходящие»; здесь — поиск и сортировка по всему каталогу. Ctrl+K
            открывает поиск.
          </p>
        </div>
      </div>
      <GlassCard className="p-4 sm:p-5 mb-4">
        <form onSubmit={search} className="flex flex-wrap gap-3 items-end">
          <label style={{ flex: '1 1 260px' }}>
            <span className="field-label">Поиск</span>
            <input id="catalog-search" className="glass-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ник, id, игра или страна" />
          </label>
          <label>
            <span className="field-label">Сортировка</span>
            <select className="glass-input" value={query.sort} onChange={(e) => setQuery({ ...query, sort: e.target.value, page: 1 })}>
              <option value="value">По выгоде ₽/$1</option>
              <option value="newest">Новые</option>
              <option value="price_asc">Дешевле</option>
              <option value="price_desc">Дороже</option>
              <option value="balance_desc">Больше баланс</option>
              <option value="level_desc">Выше уровень</option>
              <option value="hours_desc">Больше часов</option>
              <option value="discount_desc">Больше скидка</option>
            </select>
          </label>
          <button className="btn primary" type="submit">
            Найти
          </button>
          <button type="button" className="btn" onClick={saveSearch}>
            Сохранить поиск
          </button>
          <span className="muted text-xs">Найдено: {catalog?.total ?? '…'}</span>
        </form>
        {saved.length ? (
          <div className="saved-row mt-3">
            {saved.map((s, i) => (
              <span key={i} className="saved-chip">
                <button type="button" className="btn" onClick={() => useSaved(s)}>
                  {s.label}
                </button>
                <button type="button" className="saved-x" aria-label="Удалить сохранённый поиск" onClick={() => removeSaved(i)}>
                  ×
                </button>
              </span>
            ))}
            <span className="muted text-xs">Сохранённые поиски присылают уведомления о новых лотах.</span>
          </div>
        ) : null}
      </GlassCard>
      <GlassCard className="p-2 sm:p-3">
        {loading && !catalog ? <div className="empty">Загружаю каталог…</div> : null}
        {rows.length > 0 ? (
          <div className="table-wrap">
            <table className="catalog-table">
              <thead>
                <tr>
                  <th>Сравн.</th>
                  <th>Аккаунт</th>
                  <th className="num">Цена</th>
                  <th className="num">Баланс</th>
                  <th className="num">₽/$1</th>
                  <th className="num">Ур.</th>
                  <th className="num">Часы</th>
                  <th>Страна</th>
                  <th>Guard</th>
                  <th>VAC</th>
                  <th>Онлайн</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <input type="checkbox" aria-label={'Сравнить #' + m.id} checked={Boolean(compareIds?.includes(m.id))} onChange={() => onCompare(m)} />
                    </td>
                    <td className="persona">
                      <a href={m.url} target="_blank" rel="noreferrer">
                        #{m.id} · {m.persona}
                      </a>{' '}
                      <button type="button" className="linkish tiny-link" onClick={() => onHistory(m)}>
                        история
                      </button>
                    </td>
                    <td className="num">{fmtNum(m.price, 0)} ₽</td>
                    <td className="num">${fmtNum(m.usd)}</td>
                    <td className="num">{m.rubPerUsd == null ? '—' : fmtNum(m.rubPerUsd, 1)}</td>
                    <td className="num">{m.level ?? '—'}</td>
                    <td className="num">{fmtNum(m.totalHours, 0)}</td>
                    <td>{m.country || '—'}</td>
                    <td>{m.steamGuard || '—'}</td>
                    <td>{m.vacBanned ? 'есть' : 'нет'}</td>
                    <td>{fmtDate(m.lastOnline)}</td>
                    <td>
                      <button type="button" className="btn" onClick={() => onBuy(m)}>
                        Купить
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : catalog ? (
          <div className="empty">Ничего не найдено. Измени запрос.</div>
        ) : null}
      </GlassCard>
      {catalog && catalog.pages > 1 ? (
        <div className="flex items-center justify-center gap-3 mt-4">
          <button className="btn" disabled={query.page <= 1} onClick={() => setQuery({ ...query, page: query.page - 1 })}>
            Назад
          </button>
          <span className="muted text-xs">
            стр. {query.page} из {catalog.pages}
          </span>
          <button className="btn" disabled={query.page >= catalog.pages} onClick={() => setQuery({ ...query, page: query.page + 1 })}>
            Вперёд
          </button>
        </div>
      ) : null}
    </>
  );
}

function WatchlistTab({ items, loading, onBuy, onHistory, refreshAll, setTab }) {
  const [msg, setMsg] = useState('');
  const list = items || [];
  async function edit(w) {
    const tv = window.prompt('Цель по цене, ₽ (пусто — без цели):', w.watch?.target_price ?? '');
    if (tv === null) return;
    const note = window.prompt('Заметка к watchlist:', w.watch?.note || '');
    if (note === null) return;
    try {
      await post('/api/watchlist', { accountId: w.id, targetPrice: tv === '' ? null : Number(tv), note });
      setMsg('Watchlist обновлён');
      await refreshAll();
    } catch (e) {
      setMsg('Ошибка: ' + e.message);
    }
  }
  async function remove(w) {
    try {
      await api('/api/watchlist/' + w.id, { method: 'DELETE' });
      setMsg('Убрано из watchlist');
      await refreshAll();
    } catch (e) {
      setMsg('Ошибка: ' + e.message);
    }
  }
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">watchlist</div>
          <h1>Наблюдаемые аккаунты</h1>
          <p>Следим за ценой, балансом и исчезновением лота. Если цена упала, достигла цели или баланс вырос — придёт уведомление.</p>
        </div>
      </div>
      {msg ? <div className="chip mb-3">{msg}</div> : null}
      {loading && !items ? <div className="empty">Загружаю watchlist…</div> : null}
      {items && list.length === 0 ? (
        <GlassCard className="empty">
          Пока пусто. Нажми «В watchlist» на карточке подходящего аккаунта.
          <div className="mt-3">
            <button className="btn" onClick={() => setTab('matches')}>
              Открыть «Подходящие»
            </button>
          </div>
        </GlassCard>
      ) : null}
      {list.map((w) => (
        <GlassCard key={w.id} className="p-4 mb-3">
          <div className="panel-title">
            <h2>
              #{w.id} · {w.persona || 'без ника'}
            </h2>
            <div className="row-actions">
              {w.missing ? (
                <span className="status-chip dead">пропал из каталога</span>
              ) : w.targetHit ? (
                <span className="status-chip alive">цель достигнута</span>
              ) : (
                <span className="chip">слежу</span>
              )}
            </div>
          </div>
          {!w.missing ? (
            <div className="acct-main">
              <div>
                <div className="acct-price">{fmtNum(w.price, 0)} ₽</div>
                <div className="acct-sub">цена</div>
              </div>
              <div>
                <div className="acct-price">${fmtNum(w.usd)}</div>
                <div className="acct-sub">баланс</div>
              </div>
              <div>
                <div className="acct-price">{w.rubPerUsd == null ? '—' : fmtNum(w.rubPerUsd, 1)} ₽</div>
                <div className="acct-sub">за $1</div>
              </div>
            </div>
          ) : null}
          <div className="muted text-xs mt-2">
            цель: {w.watch?.target_price == null ? '—' : fmtNum(w.watch.target_price, 0) + ' ₽'} · последняя цена:{' '}
            {w.watch?.last_price == null ? '—' : fmtNum(w.watch.last_price, 0) + ' ₽'} · заметка: {w.watch?.note || '—'}
          </div>
          <div className="row-actions mt-3">
            {!w.missing ? (
              <button type="button" className="btn primary" onClick={() => onBuy(w)}>
                Купить
              </button>
            ) : null}
            {!w.missing ? (
              <button type="button" className="btn" onClick={() => onHistory(w)}>
                История цены
              </button>
            ) : null}
            <button type="button" className="btn" onClick={() => edit(w)}>
              Изменить цель
            </button>
            <button type="button" className="btn" onClick={() => remove(w)}>
              Убрать
            </button>
            {!w.missing ? (
              <a className="acct-link" href={w.url} target="_blank" rel="noreferrer">
                Открыть на сайте
              </a>
            ) : null}
          </div>
        </GlassCard>
      ))}
    </>
  );
}

function warrantyText(it) {
  if (!it.warranty_at) return null;
  const left = Number(it.warranty_at) - Date.now();
  if (left <= 0) return 'гарантия истекла';
  const days = Math.floor(left / 86400000);
  const hours = Math.floor((left % 86400000) / 3600000);
  const mins = Math.floor((left % 3600000) / 60000);
  return 'гарантия: ' + (days ? days + 'д ' : '') + (hours ? hours + 'ч ' : '') + mins + 'м';
}

function OrdersTab({ orders, accounts, loading, refreshAll }) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');
  const [repl, setRepl] = useState(null);
  const [candidates, setCandidates] = useState([]);
  const items = orders?.items || [];
  const orderList = orders?.orders || [];
  const orderMap = new Map(orderList.map((o) => [String(o.order_id), o]));
  async function check() {
    setBusy('check');
    setMsg('Проверяю статусы на сайте, это может занять до минуты…');
    try {
      await post('/api/orders/check', {});
      setMsg('Проверка завершена.');
      await refreshAll();
    } catch (e) {
      setMsg('Ошибка: ' + e.message);
    }
    setBusy('');
  }
  async function refund(it) {
    if (!window.confirm('Отправить запрос возврата по позиции #' + it.order_id + '/' + it.item_id + '?')) return;
    setBusy('r' + it.id);
    try {
      const r = await post('/api/orders/' + it.id + '/refund', {});
      setMsg(r.ok ? 'Запрос возврата отправлен.' : r.error || 'Не удалось отправить возврат');
      await refreshAll();
    } catch (e) {
      setMsg('Ошибка: ' + e.message);
    }
    setBusy('');
  }
  async function refreshOne(it) {
    setBusy('o' + it.id);
    try {
      const r = await post('/api/orders/' + it.id + '/refresh', {});
      setMsg(r.ok ? 'Заказ обновлён.' : r.error || 'Не удалось обновить заказ');
      await refreshAll();
    } catch (e) {
      setMsg('Ошибка: ' + e.message);
    }
    setBusy('');
  }
  async function editNote(it) {
    const n = window.prompt('Заметка к заказу (видна только локально):', it.note || '');
    if (n === null) return;
    try {
      await post('/api/orders/' + it.id + '/note', { note: n });
      setMsg('Заметка сохранена');
      await refreshAll();
    } catch (e) {
      setMsg('Ошибка: ' + e.message);
    }
  }
  async function uploadAttachment(it, e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5_000_000) {
      setMsg('Файл больше 5 МБ — уменьши скриншот.');
      return;
    }
    setBusy('a' + it.id);
    try {
      const data = await new Promise((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => res(String(fr.result).split(',')[1] || '');
        fr.onerror = () => rej(new Error('Не удалось прочитать файл'));
        fr.readAsDataURL(file);
      });
      await post('/api/orders/' + it.id + '/attachments', { name: file.name, mime: file.type, data });
      setMsg('Скриншот загружен.');
      await refreshAll();
    } catch (err) {
      setMsg('Ошибка: ' + err.message);
    }
    setBusy('');
  }
  async function loadCandidates(it) {
    setBusy('c' + it.id);
    setRepl(it.id);
    setCandidates([]);
    setMsg('Ищу варианты замены на сайте…');
    try {
      const r = await api('/api/orders/' + it.id + '/replacement-candidates');
      if (!r.ok) {
        setMsg(r.error || 'Не удалось получить кандидатов');
        setRepl(null);
      } else {
        setCandidates(r.candidates || []);
        setMsg(r.candidates?.length ? 'Выбери вариант замены.' : 'Кандидатов для замены нет.');
      }
    } catch (e) {
      setMsg('Ошибка: ' + e.message);
      setRepl(null);
    }
    setBusy('');
  }
  async function doReplace(it, c) {
    if (!window.confirm('Запросить замену на аккаунт #' + c.accountId + '?')) return;
    setBusy('rp' + it.id);
    try {
      const r = await post('/api/orders/' + it.id + '/replace', { accountId: c.accountId, note: 'Замена через NFA Hub' });
      setMsg(r.ok ? 'Замена запрошена.' : r.error || 'Сайт не принял замену');
      setRepl(null);
      setCandidates([]);
      await refreshAll();
    } catch (e) {
      setMsg('Ошибка: ' + e.message);
    }
    setBusy('');
  }
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">купленные аккаунты</div>
          <h1>Заказы и возвраты</h1>
          <p>
            Статусы обновляются кнопкой проверки — тем же действием, что «перепроверить» на сайте. Возврат запрашивается после подтверждения в браузере. При
            слетевшем аккаунте можно запросить замену.
          </p>
        </div>
        <div className="row-actions">
          <button className="btn primary" disabled={busy === 'check' || !accounts.length} onClick={check}>
            {busy === 'check' ? 'Проверяю…' : 'Проверить статусы'}
          </button>
          <a className="btn" href="/api/export/orders.csv">
            CSV заказов
          </a>
          <a className="btn" href="/api/export/refunds.csv">
            CSV возвратов
          </a>
          <a className="btn" href="https://nfaaccounts.com/dashboard/orders" target="_blank" rel="noreferrer">
            Заказы на сайте
          </a>
        </div>
      </div>
      {msg ? <div className="chip mb-3">{msg}</div> : null}
      {!accounts.length ? (
        <GlassCard className="p-5">
          <div className="empty">Сначала привяжи NFA-аккаунт в разделе NFA-аккаунты — заказы подтянутся с него.</div>
        </GlassCard>
      ) : null}
      <GlassCard className="p-5 sm:p-6">
        {loading && !orders ? <div className="empty">Загружаю заказы…</div> : null}
        {orders && items.length === 0 ? <div className="empty">Заказов пока нет.</div> : null}
        {items.map((it) => {
          const o = orderMap.get(String(it.order_id));
          const isDead = it.live_status === 'dead';
          const wr = warrantyText(it);
          const wrUrgent = it.warranty_at && Number(it.warranty_at) - Date.now() < 6 * 3600000;
          const files = (orders?.attachments || []).filter((a) => Number(a.order_item_id) === Number(it.id));
          return (
            <div className="item-row" key={it.id}>
              <div className="item-head">
                <div>
                  <b>
                    #{it.order_id} / {it.item_id}
                  </b>{' '}
                  <span className="muted text-xs">
                    · {it.persona || '—'} · {fmtNum(it.price, 0)} ₽
                  </span>
                </div>
                <div className="row-actions">
                  {isDead ? (
                    <span className="status-chip dead">слетел</span>
                  ) : it.live_status === 'alive' ? (
                    <span className="status-chip alive">живой</span>
                  ) : (
                    <span className="status-chip">{it.status || '—'}</span>
                  )}
                  {it.refunded_at ? <span className="status-chip">возврат</span> : null}
                  {wr ? <span className={'status-chip' + (wrUrgent ? ' dead' : '')}>{wr}</span> : null}
                </div>
              </div>
              <div className="muted text-xs mt-1">
                проверено: {it.checked_at ? fmtDate(new Date(it.checked_at).toISOString()) : '—'} · обновлён:{' '}
                {fmtDate(new Date(o?.updated_at || it.id).toISOString())}
              </div>
              {it.login ? (
                <div className="cred-box">
                  <span>Логин</span>
                  <code>{it.login}</code>
                  <CopyButton text={it.login} />
                </div>
              ) : null}
              {it.password ? (
                <div className="cred-box">
                  <span>Пароль</span>
                  <code>{it.password}</code>
                  <CopyButton text={it.password} />
                </div>
              ) : null}
              {it.account_key ? (
                <div className="cred-box">
                  <span>Ключ лоадера</span>
                  <code>{it.account_key}</code>
                  <CopyButton text={it.account_key} />
                </div>
              ) : null}
              {it.note ? <div className="muted text-xs mt-2">Заметка: {it.note}</div> : null}
              {files.length ? (
                <div className="muted text-xs mt-2">
                  Скриншоты:{' '}
                  {files.map((a) => (
                    <a key={a.id} className="linkish" href={'/api/attachments/' + a.id} target="_blank" rel="noreferrer">
                      {a.name || 'файл'}{' '}
                    </a>
                  ))}
                </div>
              ) : null}
              <div className="row-actions mt-2">
                {isDead && !it.refunded_at ? (
                  <button type="button" className="btn primary" disabled={busy === 'r' + it.id} onClick={() => refund(it)}>
                    {busy === 'r' + it.id ? 'Отправляю…' : 'Запросить возврат'}
                  </button>
                ) : null}
                {isDead && !it.refunded_at ? (
                  <button type="button" className="btn" disabled={busy === 'c' + it.id} onClick={() => loadCandidates(it)}>
                    {busy === 'c' + it.id ? 'Ищу…' : 'Заменить'}
                  </button>
                ) : null}
                <button type="button" className="btn" disabled={busy === 'o' + it.id} onClick={() => refreshOne(it)}>
                  {busy === 'o' + it.id ? 'Обновляю…' : 'Обновить'}
                </button>
                <button type="button" className="btn" onClick={() => editNote(it)}>
                  Заметка
                </button>
                <label className="btn" style={{ cursor: 'pointer' }}>
                  {busy === 'a' + it.id ? 'Загружаю…' : 'Скриншот'}
                  <input type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => uploadAttachment(it, e)} />
                </label>
                <a className="acct-link text-xs" href={'https://nfaaccounts.com/dashboard/orders/' + it.order_id} target="_blank" rel="noreferrer">
                  Открыть заказ на сайте
                </a>
              </div>
              {repl === it.id ? (
                <div className="repl-box mt-2">
                  {candidates.length === 0 ? (
                    <div className="muted text-xs">Кандидатов нет.</div>
                  ) : (
                    candidates.map((c, i) => (
                      <div key={i} className="repl-row">
                        <span>
                          #{c.accountId} · {c.persona || '—'} · {fmtNum(c.price, 0)} ₽ · {fmtNum(c.balance, 0)} USD · ур. {c.level ?? '—'}
                        </span>
                        <button type="button" className="btn primary" disabled={busy === 'rp' + it.id || c.accountId == null} onClick={() => doReplace(it, c)}>
                          {busy === 'rp' + it.id ? 'Отправляю…' : 'Заменить на этот'}
                        </button>
                      </div>
                    ))
                  )}
                </div>
              ) : null}
            </div>
          );
        })}
      </GlassCard>
      {orders?.refunds?.length ? (
        <GlassCard className="p-4 mt-4">
          <div className="panel-title">
            <h2 style={{ fontSize: 16 }}>Запросы возврата</h2>
          </div>
          {orders.refunds.map((r) => (
            <div key={r.id} className="item-row">
              <span className="muted text-xs">
                #{r.order_id}/{r.item_id} · {r.status}
                {r.error ? ' · ' + r.error : ''} · {fmtDate(new Date(r.created_at).toISOString())}
              </span>
            </div>
          ))}
        </GlassCard>
      ) : null}
    </>
  );
}

function AccountRow({ a, refundsToday, refreshAll }) {
  const [pri, setPri] = useState(String(a.priority));
  const [showTok, setShowTok] = useState(false);
  const [newTok, setNewTok] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    setPri(String(a.priority));
  }, [a.priority]);
  async function savePriority() {
    setBusy('p');
    try {
      await api('/api/accounts/' + a.id, { method: 'PATCH', body: JSON.stringify({ priority: Number(pri) }) });
      setMsg('Приоритет сохранён');
      await refreshAll();
    } catch (e) {
      setMsg('Ошибка: ' + e.message);
    }
    setBusy('');
  }
  async function replaceToken() {
    setBusy('t');
    try {
      await post('/api/accounts/' + a.id + '/token', { token: newTok });
      setNewTok('');
      setShowTok(false);
      setMsg('Токен обновлён');
      await refreshAll();
    } catch (e) {
      setMsg('Ошибка: ' + e.message);
    }
    setBusy('');
  }
  async function remove() {
    if (!window.confirm('Удалить NFA-аккаунт ' + (a.site_username || '') + '?')) return;
    setBusy('d');
    try {
      await api('/api/accounts/' + a.id, { method: 'DELETE' });
      await refreshAll();
    } catch (e) {
      setMsg('Ошибка: ' + e.message);
    }
    setBusy('');
  }
  return (
    <div className="item-row">
      <div className="item-head">
        <div>
          <b>{a.site_username || 'NFA-аккаунт'}</b>{' '}
          <span className="muted text-xs">
            · id {a.id} · ...{a.token_tail}
          </span>
        </div>
        <div className="row-actions">
          {a.token_invalid ? <span className="status-chip dead">токен недействителен</span> : <span className="status-chip alive">токен рабочий</span>}
          <span className="chip">баланс {fmtNum(a.balance, 0)} ₽</span>
          <span className="chip muted">возвратов сегодня: {refundsToday || 0}</span>
        </div>
      </div>
      <div className="muted text-xs mt-1">
        бонус:{' '}
        {a.bonus_status === 'claimed'
          ? 'получен'
          : a.bonus_status === 'disabled'
            ? 'выключен'
            : a.bonus_status === 'token-invalid'
              ? 'токен недействителен'
              : a.bonus_day || 'ещё не проверялся'}
        {a.bonus_streak ? ' · стрик ' + a.bonus_streak : ''}
        {a.bonus_at ? ' · ' + fmtDate(new Date(a.bonus_at).toISOString()) : ''}
      </div>
      <div className="row-actions mt-3">
        <label className="flex items-center gap-2 text-xs">
          Приоритет{' '}
          <input
            className="glass-input"
            type="number"
            min="1"
            max="999"
            style={{ width: 72, padding: '6px 8px' }}
            value={pri}
            onChange={(e) => setPri(e.target.value)}
          />
          <button type="button" className="btn" disabled={busy === 'p'} onClick={savePriority}>
            ОК
          </button>
        </label>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setShowTok((v) => !v);
            setMsg('');
          }}
        >
          Заменить токен
        </button>
        <button type="button" className="btn" disabled={busy === 'd'} onClick={remove}>
          Удалить
        </button>
      </div>
      {showTok ? (
        <div className="row-actions mt-2">
          <input
            className="glass-input"
            style={{ flex: '1 1 300px' }}
            value={newTok}
            onChange={(e) => setNewTok(e.target.value)}
            placeholder="Новый user_token из localStorage"
          />
          <button type="button" className="btn primary" disabled={busy === 't' || !newTok.trim()} onClick={replaceToken}>
            {busy === 't' ? 'Проверяю…' : 'Сохранить токен'}
          </button>
        </div>
      ) : null}
      {msg ? <div className="muted text-xs mt-2">{msg}</div> : null}
    </div>
  );
}

function AccountsTab({ boot, accountsData, refreshAll }) {
  const accounts = accountsData?.accounts || [];
  const refunds = accountsData?.refundsToday || {};
  const [token, setToken] = useState('');
  const [bulk, setBulk] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [tz, setTz] = useState(boot.user.tz || 'Europe/Moscow');
  useEffect(() => {
    setTz(boot.user.tz || 'Europe/Moscow');
  }, [boot.user.tz]);
  const zones = useMemo(() => {
    try {
      return Intl.supportedValuesOf('timeZone');
    } catch {
      return ['Europe/Moscow', 'Europe/Samara', 'UTC'];
    }
  }, []);
  async function add(e) {
    e.preventDefault();
    setErr('');
    setMsg('');
    setBusy('add');
    try {
      const r = await post('/api/accounts', { token: token.trim() });
      setToken('');
      setMsg('Привязан: ' + (r.account?.site_username || 'NFA-аккаунт'));
      await refreshAll();
    } catch (e) {
      setErr(e.message || 'Не удалось привязать');
    }
    setBusy('');
  }
  async function addBulk() {
    const list = bulk
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean);
    if (!list.length) return;
    setErr('');
    setMsg('Импортирую ' + list.length + ' токенов…');
    setBusy('bulk');
    let ok = 0;
    const bad = [];
    for (const t of list) {
      try {
        await post('/api/accounts', { token: t });
        ok += 1;
      } catch {
        bad.push(t.slice(-6));
      }
    }
    setBulk('');
    setBusy('');
    setMsg('Импортировано: ' + ok + (bad.length ? ' · не подошли: ' + bad.join(', ') : ''));
    await refreshAll();
  }
  async function refreshBalances() {
    setBusy('refresh');
    setMsg('');
    setErr('');
    try {
      await post('/api/accounts/refresh', {});
      setMsg('Балансы обновлены');
      await refreshAll();
    } catch (e) {
      setErr(e.message);
    }
    setBusy('');
  }
  async function runBonus() {
    setBusy('bonus');
    setMsg('');
    setErr('');
    try {
      const r = await post('/api/accounts/bonus', {});
      setMsg('Бонусы: получено ' + r.claimed + ' на ' + fmtNum(r.total, 0) + ' ₽');
      await refreshAll();
    } catch (e) {
      setErr(e.message);
    }
    setBusy('');
  }
  async function saveProfile() {
    setBusy('profile');
    setErr('');
    try {
      await api('/api/me', { method: 'PATCH', body: JSON.stringify({ tz }) });
      setMsg('Профиль сохранён');
      await refreshAll();
    } catch (e) {
      setErr(e.message);
    }
    setBusy('');
  }
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">бесплатные user_token</div>
          <h1>NFA-аккаунты</h1>
          <p>
            Привяжи один или несколько аккаунтов nfaaccounts.com к NFA Hub: ежедневные бонусы, покупка с автовыбором и возвраты. Никаких API-ключей покупать не
            нужно.
          </p>
        </div>
      </div>
      {err ? <div className="errbar">{err}</div> : null}
      {msg ? <div className="chip good mb-3">{msg}</div> : null}
      <div className="grid gap-4 lg:grid-cols-[1.1fr_.9fr]">
        <GlassCard className="p-5 sm:p-6">
          <div className="panel-title">
            <h2>Привязать аккаунт</h2>
            <span className="chip muted">{accounts.length} шт.</span>
          </div>
          <form onSubmit={add}>
            <label className="field-label">user_token из localStorage</label>
            <div className="flex flex-wrap gap-2">
              <input
                className="glass-input"
                style={{ flex: '1 1 300px' }}
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="вставь user_token"
                required
              />
              <button type="submit" className="btn primary" disabled={busy === 'add'}>
                {busy === 'add' ? 'Проверяю…' : 'Привязать'}
              </button>
            </div>
          </form>
          <details className="instructions mt-3">
            <summary>Импорт нескольких токенов (по одному на строку)</summary>
            <textarea
              className="glass-input mt-2"
              rows="4"
              style={{ width: '100%', fontFamily: 'JetBrains Mono, monospace' }}
              value={bulk}
              onChange={(e) => setBulk(e.target.value)}
            />
            <button type="button" className="btn" disabled={busy === 'bulk' || !bulk.trim()} onClick={addBulk}>
              {busy === 'bulk' ? 'Импортирую…' : 'Импортировать список'}
            </button>
          </details>
          <div className="row-actions mt-3">
            <button className="btn" disabled={busy === 'refresh'} onClick={refreshBalances}>
              {busy === 'refresh' ? 'Обновляю…' : 'Обновить балансы'}
            </button>
            <button className="btn" disabled={busy === 'bonus' || !accounts.length} onClick={runBonus}>
              {busy === 'bonus' ? 'Собираю…' : 'Собрать бонусы сейчас'}
            </button>
          </div>
          <details className="instructions mt-4">
            <summary>Где взять user_token — инструкция</summary>
            <ol>
              <li>
                Открой{' '}
                <a className="linkish" href="https://nfaaccounts.com" target="_blank" rel="noreferrer">
                  nfaaccounts.com
                </a>{' '}
                и войди в свой аккаунт.
              </li>
              <li>Нажми F12 → вкладка Application (Хранилище) → Local Storage → https://nfaaccounts.com.</li>
              <li>
                Найди ключ <code>user_token</code> и скопируй его значение целиком.
              </li>
              <li>Вставь сюда. Для второго аккаунта повтори вход в другом браузере или профиле.</li>
            </ol>
            <p className="muted text-xs mt-2">Токен бесплатный; API-ключ за 1000 ₽ не нужен. Никому не пересылай user_token.</p>
            <p className="muted text-xs mt-1">
              user_token шифруется на этом компьютере через Windows DPAPI (CurrentUser) и хранится в SQLite в зашифрованном виде. На другом ПК или под другой
              учётной записью Windows он не расшифруется — привяжи токен заново. Не передавай файл базы и не открывай порт в сеть (HOST=0.0.0.0) без
              авторизации.
            </p>
          </details>
        </GlassCard>
        <GlassCard className="p-5 sm:p-6">
          <div className="panel-title">
            <h2>Профиль</h2>
            <span className="chip muted">локальный</span>
          </div>
          <div className="form-row">
            <label className="field-label">Часовой пояс для отчётов и дат</label>
            <select className="glass-input" value={tz} onChange={(e) => setTz(e.target.value)}>
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
          </div>
          <div className="row-actions mt-3">
            <button className="btn" disabled={busy === 'profile'} onClick={saveProfile}>
              {busy === 'profile' ? 'Сохраняю…' : 'Сохранить профиль'}
            </button>
            <span className="muted text-xs">часовой пояс по умолчанию — Москва</span>
          </div>
          <div className="divider" />
          <div className="muted text-xs leading-relaxed">
            Автосмена покупателя: из привязанных аккаунтов выбираются те, у кого баланс ≥ цены; сортировка — меньше возвратов сегодня, выше приоритет, больше
            остаток. При покупке можно вручную выбрать другого покупателя.
          </div>
        </GlassCard>
      </div>
      <GlassCard className="p-5 sm:p-6 mt-4">
        <div className="panel-title">
          <h2>Привязанные аккаунты</h2>
          <span className="chip muted">{accounts.length}</span>
        </div>
        {accounts.length === 0 ? (
          <div className="empty">Пока ни одного NFA-аккаунта. Вставь user_token выше.</div>
        ) : (
          accounts.map((a) => <AccountRow key={a.id} a={a} refundsToday={refunds[a.id] || 0} refreshAll={refreshAll} />)
        )}
      </GlassCard>
    </>
  );
}

function BonusTab({ accountsData, refreshAll }) {
  const accounts = accountsData?.accounts || [];
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [hist, setHist] = useState(null);
  async function loadHist() {
    try {
      setHist(await api('/api/bonus/history'));
    } catch {
      /* ignore */
    }
  }
  useEffect(() => {
    loadHist();
  }, []);
  async function run() {
    setBusy('b');
    setMsg('Собираю бонусы…');
    try {
      const r = await post('/api/accounts/bonus', {});
      setMsg('Готово: получено ' + r.claimed + ' бонусов на ' + fmtNum(r.total, 0) + ' ₽');
      await refreshAll();
      await loadHist();
    } catch (e) {
      setMsg('Ошибка: ' + e.message);
    }
    setBusy('');
  }
  const days = hist?.days || [];
  const maxDay = Math.max(1, ...days.map((d) => Number(d[1]) || 0));
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">daily bonus</div>
          <h1>Ежедневные бонусы</h1>
          <p>
            NFA Hub сам забирает ежедневный бонус с каждого привязанного NFA-аккаунта, как только он доступен. Если токен слетел — аккаунт получает статус
            «токен недействителен» в разделе NFA-аккаунты, замени токен.
          </p>
        </div>
        <div className="row-actions">
          <button className="btn primary" disabled={busy === 'b' || !accounts.length} onClick={run}>
            {busy === 'b' ? 'Собираю…' : 'Собрать бонусы сейчас'}
          </button>
        </div>
      </div>
      {msg ? <div className="chip mb-3">{msg}</div> : null}
      <GlassCard className="p-5 sm:p-6">
        <div className="stat-row">
          <span>
            Всего получено: <b>{fmtNum(hist?.total, 0)} ₽</b>
          </span>
          <span>
            Сегодня: <b>{fmtNum(hist?.today, 0)} ₽</b>
          </span>
          <span>
            Начислений: <b>{hist?.claims ?? '—'}</b>
          </span>
        </div>
        {days.length ? (
          <div className="bonus-bars">
            {days.map((d) => (
              <div key={d[0]} className="bonus-bar" title={d[0] + ': ' + fmtNum(d[1], 0) + ' ₽'}>
                <i style={{ height: Math.max(2, Math.round((60 * (Number(d[1]) || 0)) / maxDay)) + 'px' }} />
                <span>{d[0].slice(5)}</span>
              </div>
            ))}
          </div>
        ) : null}
        {accounts.length === 0 ? (
          <div className="empty">Сначала привяжи NFA-аккаунт в разделе NFA-аккаунты.</div>
        ) : (
          accounts.map((a) => (
            <div key={a.id} className="item-row">
              <div className="item-head">
                <b>{a.site_username || 'NFA-аккаунт'}</b>
                <span className="muted text-xs">баланс {fmtNum(a.balance, 0)} ₽</span>
              </div>
              <div className="muted text-xs mt-1">
                {a.bonus_status === 'claimed'
                  ? 'Бонус получен'
                  : a.bonus_status === 'disabled'
                    ? 'Бонус выключен на сайте'
                    : a.bonus_status === 'token-invalid'
                      ? 'Токен недействителен — обнови в NFA-аккаунтах'
                      : 'Ещё не забирался в этом цикле'}
                {a.bonus_day ? ' · ' + a.bonus_day : ''}
                {a.bonus_streak ? ' · стрик ' + a.bonus_streak : ''}
                {a.bonus_at ? ' · ' + fmtDate(new Date(a.bonus_at).toISOString()) : ''}
              </div>
            </div>
          ))
        )}
      </GlassCard>
      {hist?.logs?.length ? (
        <GlassCard className="p-4 mt-4">
          <div className="panel-title">
            <h2 style={{ fontSize: 16 }}>Журнал бонусов</h2>
          </div>
          {hist.logs.slice(0, 25).map((b) => (
            <div key={b.id} className="item-row">
              <span className="muted text-xs">
                {fmtDate(new Date(b.ts).toISOString())} · {b.site_username || '#' + b.nfa_account_id} ·{' '}
                {b.ok ? '+' + fmtNum(b.amount, 0) + ' ₽' : 'не получен: ' + (b.message || 'ошибка')}
              </span>
            </div>
          ))}
        </GlassCard>
      ) : null}
    </>
  );
}

function FiltersTab({ boot, refreshAll }) {
  const active = boot.presets.find((p) => p.active) || boot.presets[0];
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [newName, setNewName] = useState('');
  const [err, setErr] = useState('');
  async function save(filters) {
    setBusy('save');
    setErr('');
    try {
      await api('/api/presets/' + active.id, { method: 'PUT', body: JSON.stringify({ filters }) });
      setMsg('Фильтры сохранены');
      await refreshAll();
    } catch (e) {
      setErr(e.message);
      throw e;
    } finally {
      setBusy('');
    }
  }
  async function activate(p) {
    setBusy('act');
    setErr('');
    try {
      await post('/api/presets/' + p.id + '/activate', {});
      setMsg('Активен пресет: ' + p.name);
      await refreshAll();
    } catch (e) {
      setErr(e.message);
    }
    setBusy('');
  }
  async function create() {
    if (!newName.trim()) return;
    setBusy('create');
    setErr('');
    try {
      const r = await post('/api/presets', { name: newName.trim(), filters: active.filters });
      setNewName('');
      await post('/api/presets/' + r.id + '/activate', {});
      setMsg('Создан и активирован пресет');
      await refreshAll();
    } catch (e) {
      setErr(e.message);
    }
    setBusy('');
  }
  async function remove() {
    if (boot.presets.length <= 1) return;
    if (!window.confirm('Удалить пресет «' + active.name + '»?')) return;
    setBusy('del');
    setErr('');
    try {
      await api('/api/presets/' + active.id, { method: 'DELETE' });
      await refreshAll();
    } catch (e) {
      setErr(e.message);
    }
    setBusy('');
  }
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">максимум фильтров</div>
          <h1>Фильтры подбора</h1>
          <p>
            Всё, что можно вычислить из каталога nfaaccounts.com. Фильтры применяются после полного сбора каталога; по совпадениям приходят уведомления в центр
            уведомлений. Смена фильтра пересчитывает совпадения без уведомлений, новые лоты присылают их как обычно.
          </p>
        </div>
      </div>
      {err ? <div className="errbar">{err}</div> : null}
      {msg ? <div className="chip good mb-3">{msg}</div> : null}
      <GlassCard className="p-4 sm:p-5 mb-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="field-label" style={{ margin: 0 }}>
            Пресет
          </span>
          {boot.presets.map((p) => (
            <button
              type="button"
              key={p.id}
              className={'btn' + (p.active ? ' primary' : '')}
              disabled={busy !== ''}
              onClick={() => {
                if (!p.active) activate(p);
              }}
            >
              {p.name}
              {p.active ? ' · активен' : ''}
            </button>
          ))}
          <button type="button" className="btn" disabled={busy !== '' || boot.presets.length <= 1} onClick={remove}>
            Удалить
          </button>
        </div>
        <div className="row-actions mt-3">
          <input
            className="glass-input"
            style={{ maxWidth: 260 }}
            placeholder="Имя нового пресета"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <button type="button" className="btn" disabled={busy !== '' || !newName.trim()} onClick={create}>
            Создать пресет из текущего
          </button>
          <span className="muted text-xs">выбирай пресет кнопками выше — активный применяется к подбору</span>
        </div>
      </GlassCard>
      <GlassCard className="p-3 sm:p-4">
        {active ? (
          <FiltersForm key={active.id} initial={active.filters} onSubmit={save} submitLabel="Сохранить фильтры" busy={busy === 'save'} />
        ) : (
          <div className="empty">Нет пресета</div>
        )}
      </GlassCard>
    </>
  );
}

function AdminTab({ admin, refreshAll, onShutdown }) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');
  const [upd, setUpd] = useState(null);
  const [updateFile, setUpdateFile] = useState(null);
  const ov = admin.overview || {};
  const rt = ov.runtime || {};
  const det = ov.details || {};
  const backups = admin.backups || [];
  async function scan() {
    setBusy('scan');
    try {
      await post('/api/admin/scan', {});
      setMsg('Полный обход запущен');
      await refreshAll();
    } catch (e) {
      setMsg('Ошибка: ' + e.message);
    }
    setBusy('');
  }
  async function pause() {
    setBusy('pause');
    try {
      await post('/api/admin/pause', { paused: !ov.runtime?.paused });
      await refreshAll();
    } catch (e) {
      setMsg('Ошибка: ' + e.message);
    }
    setBusy('');
  }
  async function details() {
    setBusy('details');
    try {
      const r = await post('/api/admin/details', {});
      setMsg('Догружено карточек: ' + r.processed);
      await refreshAll();
    } catch (e) {
      setMsg('Ошибка: ' + e.message);
    }
    setBusy('');
  }
  async function backup() {
    setBusy('backup');
    try {
      const r = await post('/api/admin/backup', {});
      setMsg('Бэкап создан: ' + r.name);
      await refreshAll();
    } catch (e) {
      setMsg('Ошибка: ' + e.message);
    }
    setBusy('');
  }
  async function maintenance() {
    if (!window.confirm('Удалить уведомления старше 90 дней, историю цен старше 90 дней и скриншоты старше 180 дней? Затем будет выполнен VACUUM базы.'))
      return;
    setBusy('maint');
    try {
      const r = await post('/api/admin/maintenance', {});
      setMsg('Очищено: уведомлений ' + r.deleted.notifications + ', истории цен ' + r.deleted.priceHistory + ', вложений ' + r.deleted.attachments);
      await refreshAll();
    } catch (e) {
      setMsg('Ошибка: ' + e.message);
    }
    setBusy('');
  }
  async function importSettings(file) {
    if (!file) return;
    try {
      const raw = await file.text();
      const data = JSON.parse(raw);
      if (!window.confirm('Импортировать настройки из файла? Пресеты с совпадающими именами будут обновлены, метки и watchlist добавлены.')) return;
      const r = await post('/api/admin/settings/import', data);
      setMsg(
        'Импортировано: пресетов ' +
          r.imported.presets +
          ', меток ' +
          r.imported.marks +
          ', watchlist ' +
          r.imported.watchlist +
          (r.imported.skippedWatchlist ? ' (пропущено ' + r.imported.skippedWatchlist + ' — нет в каталоге)' : '')
      );
      await refreshAll();
    } catch (e) {
      setMsg('Ошибка импорта: ' + e.message);
    }
  }
  async function checkUpdate() {
    setBusy('update');
    try {
      setUpd(await api('/api/update-check'));
    } catch (e) {
      setUpd({ ok: false, message: e.message });
    }
    setBusy('');
  }
  async function downloadUpdate() {
    setBusy('download');
    try {
      const r = await post('/api/admin/update/download', {});
      if (r.ok) {
        setUpdateFile(r);
        setMsg('Обновление скачано и SHA-256 подтверждён: ' + r.name + '. Нажми «Установить и перезапустить».');
      } else setMsg(r.message || 'Не удалось скачать обновление');
    } catch (e) {
      setMsg('Ошибка: ' + e.message);
    }
    setBusy('');
  }
  async function installUpdate() {
    if (!updateFile) return;
    if (!window.confirm('Установить ' + updateFile.name + ' и перезапустить NFA Hub? Установщик запустится тихо, сервер остановится.')) return;
    setBusy('install');
    try {
      const r = await post('/api/admin/update/install', { name: updateFile.name });
      setMsg(r.message || 'Установщик запущен');
      if (onShutdown) setTimeout(onShutdown, 300);
    } catch (e) {
      setMsg('Ошибка установки: ' + e.message);
    }
    setBusy('');
  }
  async function restoreBackup(b) {
    if (!window.confirm('Восстановить бэкап ' + b.name + '? Текущие данные будут заменены, NFA Hub выключится. После этого запусти его снова.')) return;
    setBusy('restore');
    try {
      await post('/api/admin/restore', { name: b.name });
      setMsg('Восстановление из ' + b.name + ' будет применено при следующем запуске.');
      if (onShutdown) onShutdown();
    } catch (e) {
      setMsg('Ошибка: ' + e.message);
    }
    setBusy('');
  }
  async function shutdownApp() {
    if (!window.confirm('Полностью выключить NFA Hub? Веб-сервер и сканер остановятся. Запустить снова — NFA-Hub.exe.')) return;
    setBusy('shutdown');
    try {
      await post('/api/shutdown', {});
      if (onShutdown) onShutdown();
      else setMsg('NFA Hub остановлен. Можно закрыть вкладку.');
    } catch (e) {
      setMsg('Ошибка: ' + e.message);
    }
    setBusy('');
  }
  const known = Number(det.known) || 0;
  const total = Number(det.total) || 0;
  const pct = total ? Math.round((known * 100) / total) : 0;
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">локальное управление</div>
          <h1>Админка NFA Hub</h1>
          <p>
            Монитор, каталог и логи. Сканер работает сам; здесь можно запустить внеплановый полный обход, догрузить детали, сделать бэкап, поставить паузу или
            полностью выключить NFA Hub.
          </p>
        </div>
        <div className="row-actions">
          <button className="btn" disabled={busy === 'scan' || rt.scanning} onClick={scan}>
            {busy === 'scan' ? 'Запускаю…' : 'Полный обход'}
          </button>
          <button className="btn" disabled={busy === 'pause'} onClick={pause}>
            {rt.paused ? 'Продолжить' : 'Пауза'}
          </button>
          <button className="btn" disabled={busy === 'shutdown'} onClick={shutdownApp} style={{ borderColor: 'rgba(255,130,130,.45)', color: '#ffd2d2' }}>
            {busy === 'shutdown' ? 'Останавливаю…' : 'Остановить NFA Hub'}
          </button>
        </div>
      </div>
      {msg ? <div className="chip mb-3">{msg}</div> : null}
      {upd ? (
        <div className="chip mb-3">
          {upd.ok
            ? upd.hasUpdate
              ? 'Доступна версия ' + upd.latest + ' (сейчас ' + upd.current + '). '
              : 'Обновлений нет — последняя версия ' + upd.current + '. '
            : upd.message || 'Не удалось проверить обновления.'}
          {upd.url ? (
            <a className="linkish" href={upd.url} target="_blank" rel="noreferrer">
              Открыть релиз
            </a>
          ) : null}
          {upd.ok && upd.hasUpdate ? (
            <button className="btn" disabled={busy === 'download'} onClick={downloadUpdate} style={{ marginLeft: 10 }}>
              {busy === 'download' ? 'Скачиваю…' : 'Скачать обновление'}
            </button>
          ) : null}
        </div>
      ) : null}
      {updateFile ? (
        <div className="chip mb-3">
          Готово: {updateFile.name} · SHA-256 {String(updateFile.sha256 || '').slice(0, 16)}… ·{' '}
          <button className="btn primary" disabled={busy === 'install'} onClick={installUpdate}>
            {busy === 'install' ? 'Запускаю установщик…' : 'Установить и перезапустить'}
          </button>
        </div>
      ) : null}
      <GlassCard className="p-5 sm:p-6">
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))' }}>
          {[
            ['Каталог', ov.catalog],
            ['NFA-аккаунтов', ov.linkedAccounts],
            ['Пресетов', ov.presets],
            ['Совпадений', ov.matches],
            ['Заказов', ov.orders],
            ['Позиций', ov.orderItems],
            ['Dead', ov.deadItems],
            ['Возвратов', ov.refundRequests],
            ['Бонусов', ov.bonusClaims],
          ].map(([k, v]) => (
            <div className="admin-stat" key={k}>
              <span>{k}</span>
              <b>{v ?? '—'}</b>
            </div>
          ))}
        </div>
        <div className="muted text-xs mt-3">
          Конфиг: {ov.configFile || '—'} · данные: {ov.dataDir || '—'}
        </div>
        <div className="muted text-xs mt-3">
          Монитор: {rt.paused ? 'на паузе' : rt.scanning ? 'идёт полный обход' : 'работает'} · последний полный обход:{' '}
          {ov.meta?.lastFullScanAt ? fmtDate(new Date(ov.meta.lastFullScanAt).toISOString()) : '—'} (
          {ov.meta?.lastScanMs ? Math.round(ov.meta.lastScanMs / 1000) + ' c' : '—'}) · последний опрос:{' '}
          {ov.meta?.lastPollAt ? timeAgo(ov.meta.lastPollAt) : '—'}
        </div>
        {ov.meta?.lastScanComplete === false ? (
          <div className="errbar mt-3">
            Последний полный обход был неполным: часть выдачи не поместилась в лимит API. Каталог не очищался от выбывших лотов.
          </div>
        ) : null}
        {rt.errorStreak > 0 ? (
          <div className="errbar mt-3">
            Ошибок подряд: {rt.errorStreak}. {rt.lastError} · {rt.lastErrorAt ? fmtDate(new Date(rt.lastErrorAt).toISOString()) : ''}
            {rt.paused ? ' · сканер остановлен после ошибок — нажми «Продолжить».' : ''}
          </div>
        ) : null}
        <div className="mt-4">
          <div className="panel-title">
            <h2 style={{ fontSize: 15 }}>Детали (страна, Steam Guard)</h2>
            <span className="chip muted">
              {known} / {total} · {pct}%
            </span>
          </div>
          <div className="progress-track">
            <i style={{ width: pct + '%' }} />
          </div>
          <div className="row-actions mt-2">
            <button className="btn" disabled={busy === 'details'} onClick={details}>
              {busy === 'details' ? 'Догружаю…' : 'Догрузить 20 карточек'}
            </button>
            <span className="muted text-xs">
              в очереди: {det.queued ?? '—'} · фоново: {20}/мин (DETAIL_PER_MIN)
            </span>
          </div>
        </div>
      </GlassCard>
      <GlassCard className="p-5 sm:p-6 mt-4">
        <div className="panel-title">
          <h2 style={{ fontSize: 16 }}>Бэкапы</h2>
          <span className="chip muted">авто раз в сутки · остаются 14</span>
        </div>
        <div className="row-actions mb-3">
          <button className="btn" disabled={busy === 'backup'} onClick={backup}>
            {busy === 'backup' ? 'Делаю…' : 'Сделать бэкап сейчас'}
          </button>
          <button className="btn" disabled={busy === 'update'} onClick={checkUpdate}>
            {busy === 'update' ? 'Проверяю…' : 'Проверить обновления'}
          </button>
          <button className="btn" disabled={busy === 'maint'} onClick={maintenance}>
            {busy === 'maint' ? 'Чищу…' : 'Очистить старые данные'}
          </button>
          <a className="btn" href="/api/admin/settings/export">
            Экспорт настроек
          </a>
          <label className="btn" style={{ cursor: 'pointer' }}>
            Импорт настроек
            <input type="file" accept="application/json,.json" style={{ display: 'none' }} onChange={(e) => importSettings(e.target.files?.[0])} />
          </label>
        </div>
        {backups.length === 0 ? (
          <div className="muted text-xs">Бэкапов пока нет — первый автоматический появится через ~20 секунд после старта.</div>
        ) : (
          backups.slice(0, 5).map((b) => (
            <div key={b.name} className="item-row">
              <span className="muted text-xs">
                {fmtDate(new Date(b.mtime).toISOString())} · {b.name} · {Math.round(b.size / 1024)} KB
              </span>{' '}
              <div className="row-actions">
                <a className="linkish" href={'/api/admin/backups/' + b.name}>
                  скачать
                </a>
                <button type="button" className="btn" disabled={busy === 'restore'} onClick={() => restoreBackup(b)}>
                  восстановить
                </button>
              </div>
            </div>
          ))
        )}
      </GlassCard>
      <GlassCard className="p-5 sm:p-6 mt-4">
        <div className="panel-title">
          <h2>Логи</h2>
          <span className="chip muted">последние {admin.logs?.length || 0}</span>
          <a className="linkish text-xs" href="/api/admin/logs/download">
            скачать
          </a>
        </div>
        <pre className="logs">{admin.logs?.slice(-60).join('\n') || 'логов пока нет'}</pre>
      </GlassCard>
    </>
  );
}

function BuyModal({ buy, busy, onClose, onStart, onConfirm, onGoAccounts, onSelectBuyer }) {
  if (!buy) return null;
  const a = buy.account;
  const d = buy.data || {};
  const lists = [...(d.playing || []), ...(d.restricted || []), ...(d.changed || [])]
    .map((x) => (typeof x === 'string' ? x : x.persona_name || x.name || x.id || ''))
    .filter(Boolean);
  const buyer = d.buyer;
  const choices = d.choices || [];
  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div className="modal-inner" onClick={(e) => e.stopPropagation()}>
        <GlassCard className="p-6">
          {buy.phase === 'loading' ? (
            <>
              <div className="eyebrow">покупка</div>
              <h2 className="text-xl font-bold mb-2">Проверяю покупателей…</h2>
              <p className="muted text-sm">Обновляю балансы NFA-аккаунтов и выбираю лучшего покупателя. Дальше можно будет утвердить выбор вручную.</p>
            </>
          ) : null}
          {buy.phase === 'preview' ? (
            <>
              <div className="eyebrow">покупка</div>
              <h2 className="text-xl font-bold mb-2">Кто покупает?</h2>
              <p className="muted text-sm leading-relaxed">
                Аккаунт #{a.id} · {a.persona || '—'} · {fmtNum(a.price, 0)} ₽. Автовыбор: хватает баланса → меньше возвратов сегодня → выше приоритет → больше
                остаток. Можно выбрать другого покупателя вручную.
              </p>
              <div className="buyer-list mt-3">
                {choices.map((c) => (
                  <label
                    key={c.id}
                    className={'buyer-choice' + (Number(c.id) === Number(buy.buyerAccountId) ? ' selected' : '') + (!c.eligible ? ' disabled' : '')}
                  >
                    <input
                      type="radio"
                      name="buyer-account"
                      disabled={!c.eligible || busy}
                      checked={Number(c.id) === Number(buy.buyerAccountId)}
                      onChange={() => onSelectBuyer(Number(c.id))}
                    />
                    <span>
                      <b>{c.site_username || 'NFA-аккаунт #' + c.id}</b>
                      <small>
                        баланс {fmtNum(c.balance, 0)} ₽ · возвратов сегодня {c.refundsToday} · приоритет {c.priority}
                        {Number(c.id) === Number(d.autoBuyerId) ? ' · авто' : ''}
                        {!c.eligible ? ' · не хватает' : ''}
                      </small>
                    </span>
                  </label>
                ))}
              </div>
              {d.noFunds ? (
                <div className="errbar mt-3">
                  Ни на одном привязанном аккаунте не хватает баланса для этой покупки. Пополни баланс на сайте или привяжи другой аккаунт.
                </div>
              ) : null}
              <div className="flex flex-wrap gap-2 justify-end mt-5">
                {d.noFunds ? (
                  <a className="btn" href="https://nfaaccounts.com/dashboard" target="_blank" rel="noreferrer">
                    Пополнить баланс
                  </a>
                ) : null}
                <button className="btn" disabled={busy} onClick={onClose}>
                  Отмена
                </button>
                <button className="btn primary" disabled={busy || !buy.buyerAccountId || d.noFunds} onClick={onStart}>
                  {busy ? 'Оформляю…' : 'Купить за ' + fmtNum(a.price, 0) + ' ₽'}
                </button>
              </div>
            </>
          ) : null}
          {buy.phase === 'confirm' ? (
            <>
              <div className="eyebrow">подтверждение сайта</div>
              <h2 className="text-xl font-bold mb-2">Сайт просит подтвердить покупку</h2>
              <p className="muted text-sm leading-relaxed">
                Аккаунт сейчас играет или имеет ограничения. Продолжить оформление заказа #{a.id} за {fmtNum(a.price, 0)} ₽?
                {buyer ? (
                  <span className="block mt-2">
                    Покупатель: {buyer.site_username || 'NFA-аккаунт'} · баланс {fmtNum(buyer.balance, 0)} ₽
                  </span>
                ) : null}
              </p>
              {lists.length ? <div className="chip mt-3">Детали: {lists.slice(0, 4).join(', ')}</div> : null}
              <div className="flex gap-2 justify-end mt-5">
                <button className="btn" disabled={busy} onClick={onClose}>
                  Отмена
                </button>
                <button className="btn primary" disabled={busy} onClick={onConfirm}>
                  {busy ? 'Оформляю…' : 'Подтвердить покупку'}
                </button>
              </div>
            </>
          ) : null}
          {buy.phase === 'done' ? (
            <>
              <div className="eyebrow">готово</div>
              <h2 className="text-xl font-bold mb-2">Заказ оформлен</h2>
              <p className="muted text-sm leading-relaxed">
                Заказ #{d.orderId || '—'} оформлен. Покупатель: {d.buyer?.site_username || '—'} · баланс {fmtNum(d.buyer?.balance, 0)} ₽.
                <span className="block mt-2">Купленные данные и статус появятся в разделе «Заказы». Ссылка на заказ на сайте открыта в новой вкладке.</span>
              </p>
              <div className="flex flex-wrap gap-2 justify-end mt-5">
                {d.orderUrl ? (
                  <a className="btn" href={d.orderUrl} target="_blank" rel="noreferrer">
                    Открыть заказ на сайте
                  </a>
                ) : null}
                <button className="btn primary" onClick={onClose}>
                  Закрыть
                </button>
              </div>
            </>
          ) : null}
          {buy.phase === 'error' ? (
            <>
              <div className="eyebrow">покупка</div>
              <h2 className="text-xl font-bold mb-2">Не удалось купить</h2>
              <p className="muted text-sm leading-relaxed">{d.message || 'Сайт не принял заказ.'}</p>
              <div className="flex flex-wrap gap-2 justify-end mt-5">
                {d.error === 'no_funds' ? (
                  <a className="btn" href="https://nfaaccounts.com/dashboard" target="_blank" rel="noreferrer">
                    Пополнить баланс
                  </a>
                ) : null}
                {['no_buyer_accounts', 'token_invalid', 'buyer_not_found'].includes(d.error) ? (
                  <button className="btn" onClick={onGoAccounts}>
                    NFA-аккаунты
                  </button>
                ) : null}
                <button className="btn" onClick={onClose}>
                  Закрыть
                </button>
              </div>
            </>
          ) : null}
        </GlassCard>
      </div>
    </div>
  );
}

function HistoryModal({ history, onClose }) {
  if (!history) return null;
  const account = history.account || {};
  const items = history.items || [];
  const vals = items.map((x) => Number(x.rubPerUsd)).filter((v) => Number.isFinite(v));
  const prices = items.map((x) => Number(x.price)).filter((v) => Number.isFinite(v));
  const minV = vals.length ? Math.min(...vals) : 0;
  const maxV = vals.length ? Math.max(...vals) : 1;
  const pts = vals
    .map((v, i) => {
      const x = vals.length <= 1 ? 300 : 30 + (i * 540) / (vals.length - 1);
      const y = 170 - (v - minV) * (150 / Math.max(1e-9, maxV - minV));
      return x.toFixed(1) + ',' + y.toFixed(1);
    })
    .join(' ');
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-inner" onClick={(e) => e.stopPropagation()}>
        <GlassCard className="p-6">
          <div className="eyebrow">история цены</div>
          <h2 className="text-xl font-bold mb-1">
            #{account.id} · {account.persona || 'без ника'}
          </h2>
          <p className="muted text-sm mb-3">Точек истории: {items.length}. Записывается при изменении цены или баланса.</p>
          {history.loading ? <div className="empty">Загружаю историю…</div> : null}
          {history.error ? <div className="errbar">{history.error}</div> : null}
          {!history.loading && items.length > 1 ? (
            <div className="hist-chart">
              <svg viewBox="0 0 600 200" preserveAspectRatio="none" role="img" aria-label="График цены за единицу валюты">
                <polyline points={pts} fill="none" stroke="#cfd6e4" strokeWidth="2" />
                <line x1="0" y1="170" x2="600" y2="170" stroke="rgba(255,255,255,.16)" />
                <line x1="0" y1="20" x2="600" y2="20" stroke="rgba(255,255,255,.08)" />
              </svg>
              <div className="muted text-xs mt-1">
                мин {fmtNum(minV, 1)} ₽/$1 · макс {fmtNum(maxV, 1)} ₽/$1 · цена от {prices.length ? fmtNum(Math.min(...prices), 0) + ' ₽' : '—'} до{' '}
                {prices.length ? fmtNum(Math.max(...prices), 0) + ' ₽' : '—'}
              </div>
            </div>
          ) : null}
          {!history.loading && items.length <= 1 ? (
            <div className="muted text-sm">Пока одна точка — история появится после изменения цены или баланса.</div>
          ) : null}
          {items.length ? (
            <div className="hist-list mt-3">
              {items
                .slice(-8)
                .reverse()
                .map((x, i) => (
                  <div key={i} className="muted text-xs">
                    {fmtDate(new Date(x.ts).toISOString())} · цена {fmtNum(x.price, 0)} ₽ · баланс {fmtNum(x.usd, 2)} USD · {fmtNum(x.rubPerUsd, 1)} ₽/$1
                  </div>
                ))}
            </div>
          ) : null}
          <div className="flex justify-end mt-4">
            <button className="btn" onClick={onClose}>
              Закрыть
            </button>
          </div>
        </GlassCard>
      </div>
    </div>
  );
}

function CompareModal({ items, onClose, onRemove }) {
  if (!items.length) return null;
  const rows = [
    ['Цена', (m) => fmtNum(m.price, 0) + ' ₽'],
    ['Баланс', (m) => fmtNum(m.usd, 2) + ' USD'],
    ['₽ за USD', (m) => (m.rubPerUsd == null ? '—' : fmtNum(m.rubPerUsd, 1))],
    ['Ниже медианы', (m) => (m.belowMedianPercent == null ? '—' : fmtNum(m.belowMedianPercent, 1) + '%')],
    ['Скоринг', (m) => (m.dealScore == null ? '—' : fmtNum(m.dealScore, 0))],
    ['Уровень', (m) => m.level ?? '—'],
    ['Часы', (m) => fmtNum(m.totalHours, 0)],
    ['Игр', (m) => m.gameCount ?? '—'],
    ['Скидка', (m) => fmtNum(m.discountPercent, 0) + '%'],
    ['VAC', (m) => (m.vacBanned ? 'есть' : 'нет')],
    ['Limited', (m) => (m.limited ? 'да' : 'нет')],
    ['CS2 Prime', (m) => (m.cs2Prime ? 'да' : 'нет')],
    ['Нож', (m) => (m.hasKnife ? 'да' : 'нет')],
    ['Страна', (m) => m.country || '—'],
    ['Guard', (m) => m.steamGuard || '—'],
    ['Онлайн', (m) => fmtDate(m.lastOnline)],
  ];
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-inner" onClick={(e) => e.stopPropagation()}>
        <GlassCard className="p-6">
          <div className="eyebrow">сравнение</div>
          <h2 className="text-xl font-bold mb-3">Аккаунты рядом</h2>
          {items.length < 2 ? (
            <div className="muted text-sm">Выбери минимум два аккаунта чекбоксом «Сравнить».</div>
          ) : (
            <div className="table-wrap">
              <table className="catalog-table compare-table">
                <thead>
                  <tr>
                    <th>Поле</th>
                    {items.map((m) => (
                      <th key={m.id}>
                        #{m.id} · {m.persona || '—'}
                        <button type="button" className="linkish tiny-link" onClick={() => onRemove(m.id)}>
                          убрать
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(([label, fn]) => (
                    <tr key={label}>
                      <td>{label}</td>
                      {items.map((m) => (
                        <td key={m.id}>{fn(m)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex justify-end mt-4">
            <button className="btn" onClick={onClose}>
              Закрыть
            </button>
          </div>
        </GlassCard>
      </div>
    </div>
  );
}

function AnalyticsTab({ data, loading }) {
  if (!data) return <div className="empty">Загружаю аналитику…</div>;
  const hours = data.hours || [];
  const days = data.days || [];
  const maxH = Math.max(1, ...hours.map((h) => h.count));
  const maxD = Math.max(1, ...days.map((d) => d.count));
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">аналитика</div>
          <h1>Когда появляются новые лоты</h1>
          <p>Наблюдения за новые поступления после первого снимка каталога. Если данных мало, просто подожди — графики заполнятся сами.</p>
        </div>
      </div>
      {data.observations === 0 ? (
        <GlassCard className="empty">
          Наблюдений новых лотов пока нет. Первый снимок каталога не считается — новые лоты начнут учитываться после следующего опроса.
        </GlassCard>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-2">
        <GlassCard className="p-5">
          <div className="panel-title">
            <h2 style={{ fontSize: 16 }}>По часам (за 30 дней)</h2>
            <span className="muted text-xs">твой часовой пояс</span>
          </div>
          <div className="anim-bars">
            {hours.map((h) => (
              <div key={h.hour} className="anim-bar" title={'час ' + h.hour + ': +' + h.count}>
                <i style={{ height: Math.max(2, Math.round((110 * h.count) / maxH)) + 'px' }} />
                <span>{String(h.hour).padStart(2, '0')}</span>
              </div>
            ))}
          </div>
          <div className="muted text-xs mt-2">
            Лучшие часы: {(data.bestHours || []).map((h) => String(h.hour).padStart(2, '0') + ':00 — ' + h.count).join(' · ') || 'пока нет данных'}
          </div>
        </GlassCard>
        <GlassCard className="p-5">
          <div className="panel-title">
            <h2 style={{ fontSize: 16 }}>По дням</h2>
            <span className="muted text-xs">14 дней</span>
          </div>
          <div className="anim-bars">
            {days.map((d) => (
              <div key={d.day} className="anim-bar" title={d.day + ': +' + d.count}>
                <i style={{ height: Math.max(2, Math.round((110 * d.count) / maxD)) + 'px' }} />
                <span>{d.day.slice(5)}</span>
              </div>
            ))}
          </div>
        </GlassCard>
      </div>
      <GlassCard className="p-5 mt-4">
        <div className="stat-row">
          <span>
            Лотов в каталоге: <b>{data.catalog}</b>
          </span>
          <span>
            Наблюдений: <b>{data.observations}</b>
          </span>
          <span>
            Средняя цена: <b>{data.avgPrice == null ? '—' : fmtNum(data.avgPrice, 0) + ' ₽'}</b>
          </span>
        </div>
        <div className="digest-row mt-3">
          <span>
            Сегодня новых <b>{data.digest?.newToday ?? 0}</b>
          </span>
          <span>
            за час <b>{data.digest?.newHour ?? 0}</b>
          </span>
          <span>
            за 5 мин <b>{data.digest?.new5m ?? 0}</b>
          </span>
          <span>
            подходящих <b>{data.digest?.matches ?? 0}</b>
          </span>
          <span>
            dead <b>{data.digest?.dead ?? 0}</b>
          </span>
          <span>
            возвратов <b>{data.digest?.refunds ?? 0}</b>
          </span>
        </div>
      </GlassCard>
    </>
  );
}

function NotificationsPanel({ open, items, permission, onRequestPermission, onClose, quietHours, snoozeUntil, onToggleQuiet, onSnooze }) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-inner" onClick={(e) => e.stopPropagation()}>
        <GlassCard className="p-6">
          <div className="eyebrow">центр уведомлений</div>
          <h2 className="text-xl font-bold mb-2">Что нового</h2>
          <div className="row-actions mb-3">
            {permission === 'granted' ? (
              <span className="chip good">уведомления браузера включены</span>
            ) : permission === 'denied' ? (
              <span className="chip muted">уведомления браузера запрещены в настройках</span>
            ) : (
              <button type="button" className="btn" onClick={onRequestPermission}>
                Включить уведомления браузера
              </button>
            )}
            <span className="muted text-xs">Звук и всплывашки работают, пока NFA Hub открыт.</span>
          </div>
          <div className="row-actions mb-3">
            <label className="compare-check">
              <input type="checkbox" checked={Boolean(quietHours)} onChange={onToggleQuiet} /> Тихие часы 23:00–08:00
            </label>
            <button type="button" className="btn" onClick={onSnooze}>
              {Date.now() < Number(snoozeUntil || 0) ? 'Пауза до ' + fmtTime(snoozeUntil) : 'Пауза звука на 1 час'}
            </button>
          </div>
          <div className="notif-list">
            {items.length === 0 ? (
              <div className="empty">Уведомлений пока нет. Новые совпадения, watchlist и заказы появятся здесь.</div>
            ) : (
              items
                .slice()
                .reverse()
                .map((n) => (
                  <div key={n.id} className={'notif-item' + (n.read_at ? '' : ' unread')}>
                    <b>{n.title}</b>
                    <div className="muted text-xs">{n.body}</div>
                    <div className="muted text-[10px] mt-1">
                      {fmtDate(new Date(n.created_at).toISOString())} · {n.kind}
                    </div>
                  </div>
                ))
            )}
          </div>
          <div className="flex justify-end mt-4">
            <button className="btn" onClick={onClose}>
              Закрыть
            </button>
          </div>
        </GlassCard>
      </div>
    </div>
  );
}

function CommandPalette({ open, q, setQ, results, tabs, onClose, onChooseTab, onChooseResult, onSearch }) {
  if (!open) return null;
  const ql = q.trim().toLowerCase();
  const list = tabs.filter((t) => t.label.toLowerCase().includes(ql));
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-inner" style={{ width: 'min(94vw, 620px)' }} onClick={(e) => e.stopPropagation()}>
        <GlassCard className="p-5">
          <div className="eyebrow">командная палитра</div>
          <input
            autoFocus
            className="glass-input mt-2"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Раздел, действие или поиск по каталогу…"
            aria-label="Командная палитра"
          />
          {q.trim() ? (
            <button type="button" className="btn primary mt-3" onClick={() => onSearch(q.trim())}>
              Искать в каталоге: «{q.trim()}»
            </button>
          ) : null}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 12 }}>
            {list.map((t) => (
              <button type="button" key={t.value} className="btn" onClick={() => onChooseTab(t.value)}>
                {t.label}
              </button>
            ))}
            {results.map((r) => (
              <button type="button" key={r.id} className="btn" onClick={() => onChooseResult(r)}>
                #{r.id} · {r.persona} · {fmtNum(r.price, 0)} ₽
              </button>
            ))}
          </div>
          <div className="muted text-xs mt-3">Esc — закрыть. Ctrl+K — открыть/закрыть.</div>
        </GlassCard>
      </div>
    </div>
  );
}

export default function Dashboard({ boot, refreshBoot, onShutdown }) {
  const isAdmin = boot.user.isAdmin;
  const tabs = useMemo(() => {
    const t = [
      { value: 'matches', label: 'Подходящие' },
      { value: 'catalog', label: 'Каталог' },
      { value: 'watchlist', label: 'Watchlist' },
      { value: 'orders', label: 'Заказы' },
      { value: 'accounts', label: 'NFA-аккаунты' },
      { value: 'filters', label: 'Фильтры' },
      { value: 'bonus', label: 'Бонусы' },
      { value: 'analytics', label: 'Аналитика' },
    ];
    if (isAdmin) t.push({ value: 'admin', label: 'Админка' });
    return t;
  }, [isAdmin]);
  const initial = (() => {
    try {
      return new URLSearchParams(location.search).get('tab') || 'matches';
    } catch {
      return 'matches';
    }
  })();
  const [tab, setTab] = useState(tabs.some((t) => t.value === initial) ? initial : 'matches');
  const [tick, setTick] = useState(0);
  const [loading, setLoading] = useState(true);
  const [matches, setMatches] = useState(null);
  const [accountsData, setAccountsData] = useState(null);
  const [orders, setOrders] = useState(null);
  const [catalog, setCatalog] = useState(null);
  const [catalogQuery, setCatalogQuery] = useState({ q: '', sort: 'value', page: 1 });
  const [admin, setAdmin] = useState(null);
  const [watchlist, setWatchlist] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [err, setErr] = useState('');
  const [flash, setFlash] = useState('');
  const [buy, setBuy] = useState(null);
  const [buyBusy, setBuyBusy] = useState(false);
  const [compare, setCompare] = useState([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [history, setHistory] = useState(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifList, setNotifList] = useState([]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQ, setPaletteQ] = useState('');
  const [paletteResults, setPaletteResults] = useState([]);
  const [permission, setPermission] = useState(() => (typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'));
  const [quietHours, setQuietHours] = useState(() => {
    try {
      return localStorage.getItem('nfa_quiet_hours') === '1';
    } catch {
      return false;
    }
  });
  const [snoozeUntil, setSnoozeUntil] = useState(() => {
    try {
      return Number(localStorage.getItem('nfa_snooze_until') || 0);
    } catch {
      return 0;
    }
  });
  const [toast, setToast] = useState(null);
  const lastNotifRef = useRef(null);
  const audioRef = useRef(null);

  useEffect(() => {
    setDisplayTz(boot.user.tz || 'Europe/Moscow');
  }, [boot.user.tz]);
  useEffect(() => {
    if (!tabs.some((t) => t.value === tab)) setTab('matches');
  }, [isAdmin]);
  useEffect(() => {
    try {
      history.replaceState(null, '', tab === 'matches' ? location.pathname : '?tab=' + encodeURIComponent(tab));
    } catch {
      /* ignore */
    }
  }, [tab]);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(''), 6000);
    return () => clearTimeout(t);
  }, [flash]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(t);
  }, [toast]);

  function beep() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioRef.current) audioRef.current = new Ctx();
      const c = audioRef.current;
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = 'sine';
      o.frequency.value = 880;
      g.gain.value = 0.04;
      o.connect(g);
      g.connect(c.destination);
      o.start();
      o.stop(c.currentTime + 0.12);
    } catch {
      /* ignore */
    }
  }
  async function pollNotifications() {
    if (lastNotifRef.current == null) return;
    try {
      let arr = [];
      // Курсор двигаем по последней реально полученной записи; пачку больше лимита добираем.
      for (let page = 0; page < 20; page += 1) {
        const r = await api('/api/notifications?after=' + lastNotifRef.current + '&limit=100');
        const batch = r.notifications || [];
        if (!batch.length) break;
        arr = arr.concat(batch);
        lastNotifRef.current = batch[batch.length - 1].id;
        if (batch.length < 100) break;
      }
      if (!arr.length) return;
      const last = arr[arr.length - 1];
      setNotifList((prev) => [...prev, ...arr].slice(-100));
      let quiet = false;
      let snoozed = false;
      try {
        quiet = localStorage.getItem('nfa_quiet_hours') === '1' && (new Date().getHours() >= 23 || new Date().getHours() < 8);
        snoozed = Date.now() < Number(localStorage.getItem('nfa_snooze_until') || 0);
      } catch {
        /* ignore */
      }
      if (!quiet && !snoozed) {
        setToast(last);
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          try {
            const n = new Notification(last.title, { body: last.body || '' });
            n.onclick = () => {
              window.focus();
              n.close();
            };
          } catch {
            /* ignore */
          }
        }
        beep();
      }
    } catch {
      /* ignore */
    }
  }
  async function askNotifications() {
    try {
      if (typeof Notification === 'undefined') {
        setToast({ title: 'Браузер не поддерживает уведомления', body: '' });
        return;
      }
      const p = await Notification.requestPermission();
      setPermission(p);
      if (p === 'granted') setToast({ title: 'Уведомления браузера включены', body: 'Пока NFA Hub открыт, новые события будут показываться системно.' });
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    (async () => {
      try {
        const r = await api('/api/notifications?after=0&limit=1');
        lastNotifRef.current = Number(r.latestId) || 0;
      } catch {
        lastNotifRef.current = 0;
      }
    })();
  }, []);
  useEffect(() => {
    const t = setInterval(() => {
      pollNotifications();
    }, 15000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!boot.health?.scanning) return;
    const id = setInterval(() => {
      refreshBoot().catch(() => {});
    }, 3000);
    return () => clearInterval(id);
  }, [boot.health?.scanning]);
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        setPaletteQ('');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (!paletteOpen || paletteQ.trim().length < 2) {
      setPaletteResults([]);
      return;
    }
    const t = setTimeout(async () => {
      try {
        const r = await api('/api/catalog?q=' + encodeURIComponent(paletteQ.trim()) + '&limit=8');
        setPaletteResults(r.rows || []);
      } catch {
        /* ignore */
      }
    }, 200);
    return () => clearTimeout(t);
  }, [paletteQ, paletteOpen]);

  async function refreshAll() {
    try {
      await refreshBoot();
    } catch {
      /* ignore */
    }
    setTick((t) => t + 1);
  }
  async function reloadData() {
    setLoading(true);
    try {
      const [acc, wl] = await Promise.all([api('/api/accounts'), api('/api/watchlist')]);
      setAccountsData(acc);
      setWatchlist(wl.items || []);
      if (tab === 'matches') {
        const m = await api('/api/matches');
        setMatches(m.matches);
      }
      if (tab === 'catalog') {
        const qs = new URLSearchParams({ q: catalogQuery.q, sort: catalogQuery.sort, page: String(catalogQuery.page), limit: '48' });
        setCatalog(await api('/api/catalog?' + qs.toString()));
      }
      if (tab === 'orders') setOrders(await api('/api/orders'));
      if (tab === 'analytics') setAnalytics(await api('/api/analytics'));
      if (tab === 'admin' && isAdmin) {
        const [o, l, b] = await Promise.all([api('/api/admin/overview'), api('/api/admin/logs'), api('/api/admin/backups')]);
        setAdmin({ overview: o, logs: l.logs, backups: b.backups || [] });
      }
      setErr('');
    } catch (e) {
      setErr(e.message || 'Ошибка загрузки');
    }
    setLoading(false);
  }
  useEffect(() => {
    reloadData();
  }, [tab, tick, catalogQuery.q, catalogQuery.sort, catalogQuery.page]);
  useEffect(() => {
    const es = new EventSource('/api/events');
    let t = null;
    const h = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        refreshBoot().catch(() => {});
        setTick((x) => x + 1);
        pollNotifications();
      }, 250);
    };
    es.addEventListener('refresh', h);
    return () => {
      clearTimeout(t);
      es.close();
    };
  }, []);

  async function mark(accountId, state) {
    try {
      await post('/api/marks', { accountId, state: state || null });
      await refreshBoot();
      setTick((x) => x + 1);
    } catch (e) {
      setFlash('Ошибка метки: ' + e.message);
    }
  }
  async function toggleWatch(m) {
    const exists = watchlist.some((w) => Number(w.id) === Number(m.id));
    if (exists) {
      try {
        await api('/api/watchlist/' + m.id, { method: 'DELETE' });
        await refreshBoot();
        setTick((x) => x + 1);
      } catch (e) {
        setFlash('Ошибка: ' + e.message);
      }
      return;
    }
    const raw = window.prompt('Цена-цель в ₽ (пусто — просто следить):', '');
    if (raw === null) return;
    const tp = raw.trim() === '' ? null : Number(raw);
    if (tp !== null && !Number.isFinite(tp)) {
      setFlash('Некорректная цена');
      return;
    }
    try {
      await post('/api/watchlist', { accountId: m.id, targetPrice: tp, note: '' });
      await refreshBoot();
      setTick((x) => x + 1);
    } catch (e) {
      setFlash('Ошибка: ' + e.message);
    }
  }
  async function openHistory(m) {
    setHistory({ account: m, loading: true, items: [] });
    try {
      const r = await api('/api/account-history/' + m.id);
      setHistory({ account: m, loading: false, items: r.items || [] });
    } catch (e) {
      setHistory({ account: m, loading: false, items: [], error: e.message });
    }
  }
  function toggleCompare(m) {
    setCompare((prev) =>
      prev.some((x) => Number(x.id) === Number(m.id))
        ? prev.filter((x) => Number(x.id) !== Number(m.id))
        : [...prev.filter((x) => Number(x.id) !== Number(m.id)), m].slice(-3)
    );
  }
  async function openNotifications() {
    try {
      const r = await api('/api/notifications?tail=1&limit=100');
      setNotifList(r.notifications || []);
      lastNotifRef.current = Math.max(Number(lastNotifRef.current) || 0, Number(r.latestId) || 0);
    } catch {
      /* ignore */
    }
    setNotifOpen(true);
    try {
      await post('/api/notifications/read', {});
    } catch {
      /* ignore */
    }
    refreshBoot().catch(() => {});
  }

  function applyBuyResult(r, account) {
    if (r.ok) {
      setBuy({ phase: 'done', account, data: r });
      setFlash('Заказ #' + (r.orderId || '') + ' оформлен');
      if (r.orderUrl) window.open(r.orderUrl, '_blank', 'noopener');
      post('/api/marks', { accountId: account.id, state: 'bought' }).catch(() => {});
      refreshAll();
      return;
    }
    if (r.requiresConfirmation) {
      setBuy({ phase: 'confirm', account, data: r, buyerAccountId: buy?.buyerAccountId ?? null });
      return;
    }
    setBuy({ phase: 'error', account, data: r || { message: 'Ошибка покупки' } });
  }
  async function handleBuy(account) {
    setBuy({ phase: 'loading', account, data: {}, buyerAccountId: null });
    setBuyBusy(true);
    try {
      const r = await post('/api/buy/preview', { accountId: account.id });
      if (r.ok) setBuy({ phase: 'preview', account, data: r, buyerAccountId: r.autoBuyerId ?? null });
      else setBuy({ phase: 'error', account, data: r });
    } catch (e) {
      setBuy({ phase: 'error', account, data: { message: e.message } });
    }
    setBuyBusy(false);
  }
  async function startBuy() {
    if (!buy || buy.buyerAccountId == null) return;
    setBuyBusy(true);
    try {
      const r = await post('/api/buy', { accountId: buy.account.id, buyerAccountId: buy.buyerAccountId });
      applyBuyResult(r, buy.account);
    } catch (e) {
      setBuy({ phase: 'error', account: buy.account, data: { message: e.message } });
    }
    setBuyBusy(false);
  }
  async function confirmBuy() {
    if (!buy) return;
    const token = buy.data?.confirmationToken || null;
    setBuyBusy(true);
    try {
      const r = await post('/api/buy', { accountId: buy.account.id, confirm: true, confirmationToken: token, buyerAccountId: buy.buyerAccountId ?? null });
      applyBuyResult(r, buy.account);
    } catch (e) {
      setBuy({ phase: 'error', account: buy.account, data: { message: e.message } });
    }
    setBuyBusy(false);
  }

  useEffect(() => {
    if (!(buy || history || compareOpen || notifOpen || paletteOpen)) return;
    const prev = document.activeElement;
    const modal = document.querySelector('.modal-backdrop');
    if (modal) {
      const items = () => Array.from(modal.querySelectorAll('button:not([disabled]), input:not([disabled]), select, textarea, a[href]'));
      const first = items()[0];
      if (first && !modal.contains(document.activeElement)) first.focus();
      const onTab = (e) => {
        if (e.key !== 'Tab') return;
        const list = items();
        if (!list.length) return;
        const i = list.indexOf(document.activeElement);
        if (e.shiftKey && (i <= 0 || i < 0)) {
          e.preventDefault();
          list[list.length - 1].focus();
        } else if (!e.shiftKey && i === list.length - 1) {
          e.preventDefault();
          list[0].focus();
        }
      };
      modal.addEventListener('keydown', onTab);
      return () => {
        modal.removeEventListener('keydown', onTab);
        try {
          if (prev && prev.focus) prev.focus();
        } catch {
          /* ignore */
        }
      };
    }
  }, [buy, history, compareOpen, notifOpen, paletteOpen]);

  const watchIds = useMemo(() => new Set(watchlist.map((w) => Number(w.id))), [watchlist]);
  const compareIds = compare.map((m) => Number(m.id));

  useEffect(() => {
    const onEsc = (e) => {
      if (e.key !== 'Escape') return;
      if (paletteOpen) setPaletteOpen(false);
      else if (buy && !buyBusy) setBuy(null);
      else if (history) setHistory(null);
      else if (compareOpen) setCompareOpen(false);
      else if (notifOpen) setNotifOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [paletteOpen, buy, buyBusy, history, compareOpen, notifOpen]);

  return (
    <>
      <header className="topbar">
        <a className="brand" href="/">
          <img className="logo-img" src="/logo.png" alt="NFA Hub" width="44" height="44" />
          <span>
            <span className="brand-name">NFA Hub</span>
            <div className="brand-sub">локальный радар · nfaaccounts.com</div>
          </span>
        </a>
        <div className="top-right">
          <button type="button" className="btn" title="Language / Язык" onClick={toggleLang}>
            {currentLang() === 'en' ? 'RU' : 'EN'}
          </button>
          <button type="button" className="btn" onClick={openNotifications}>
            Уведомления{boot.notificationsUnread ? ' (' + boot.notificationsUnread + ')' : ''}
          </button>
          <span className="chip muted">локальный профиль</span>
          {isAdmin ? <span className="chip">админ</span> : null}
        </div>
      </header>
      <div className="nav-row">
        <GlassTabs aria-label="Разделы" value={tab} onValueChange={(v) => setTab(v)} options={tabs} size="sm" />
      </div>
      {err ? <div className="errbar">{err}</div> : null}
      {flash ? (
        <div className="chip good mb-3" role="status" aria-live="polite">
          {flash}
        </div>
      ) : null}
      <ScanBanner boot={boot} />
      {compare.length ? (
        <GlassCard className="p-3 mb-3 compare-bar">
          <span>
            Для сравнения: {compare.length} из 3 — {compare.map((m) => '#' + m.id).join(', ')}
          </span>
          <div className="row-actions">
            <button type="button" className="btn primary" onClick={() => setCompareOpen(true)}>
              Сравнить
            </button>
            <button type="button" className="btn" onClick={() => setCompare([])}>
              Очистить
            </button>
          </div>
        </GlassCard>
      ) : null}
      {tab === 'matches' ? (
        <MatchesTab
          boot={boot}
          matches={matches}
          accountsData={accountsData}
          loading={loading}
          onBuy={handleBuy}
          setTab={setTab}
          onRefresh={() => {
            setTick((x) => x + 1);
            refreshBoot().catch(() => {});
          }}
          marks={boot.marks || {}}
          onMark={mark}
          watchIds={watchIds}
          onWatch={toggleWatch}
          onHistory={openHistory}
          onCompare={toggleCompare}
          compareIds={compareIds}
        />
      ) : null}
      {tab === 'catalog' ? (
        <CatalogTab
          catalog={catalog}
          query={catalogQuery}
          setQuery={setCatalogQuery}
          onBuy={handleBuy}
          loading={loading}
          onCompare={toggleCompare}
          compareIds={compareIds}
          onHistory={openHistory}
        />
      ) : null}
      {tab === 'watchlist' ? (
        <WatchlistTab items={watchlist} loading={loading} onBuy={handleBuy} onHistory={openHistory} refreshAll={refreshAll} setTab={setTab} />
      ) : null}
      {tab === 'orders' ? <OrdersTab orders={orders} accounts={accountsData?.accounts || []} loading={loading} refreshAll={refreshAll} /> : null}
      {tab === 'accounts' ? <AccountsTab boot={boot} accountsData={accountsData} refreshAll={refreshAll} /> : null}
      {tab === 'filters' ? <FiltersTab boot={boot} refreshAll={refreshAll} /> : null}
      {tab === 'bonus' ? <BonusTab accountsData={accountsData} refreshAll={refreshAll} /> : null}
      {tab === 'analytics' ? <AnalyticsTab data={analytics} loading={loading} /> : null}
      {tab === 'admin' && isAdmin && admin ? <AdminTab admin={admin} refreshAll={refreshAll} onShutdown={onShutdown} /> : null}
      {tab === 'admin' && isAdmin && !admin ? <div className="empty">Загружаю админку…</div> : null}
      <footer className="mt-8 pt-4 text-[11.5px] muted flex flex-wrap justify-between gap-2" style={{ borderTop: '1px solid var(--line)' }}>
        <span>NFA Hub v{boot.version || '—'} · локальный запуск · 127.0.0.1</span>
        <span>
          каталог: {boot.counts.catalog} · подходящих: {boot.counts.matches} · {fmtTime(boot.serverTime, boot.user.tz)}
        </span>
      </footer>
      <BuyModal
        buy={buy}
        busy={buyBusy}
        onClose={() => {
          if (!buyBusy) setBuy(null);
        }}
        onStart={startBuy}
        onConfirm={confirmBuy}
        onGoAccounts={() => {
          setBuy(null);
          setTab('accounts');
        }}
        onSelectBuyer={(id) => setBuy((b) => (b ? { ...b, buyerAccountId: id } : b))}
      />
      {history ? <HistoryModal history={history} onClose={() => setHistory(null)} /> : null}
      {compareOpen ? (
        <CompareModal
          items={compare}
          onClose={() => setCompareOpen(false)}
          onRemove={(id) => setCompare((prev) => prev.filter((m) => Number(m.id) !== Number(id)))}
        />
      ) : null}
      <CommandPalette
        open={paletteOpen}
        q={paletteQ}
        setQ={setPaletteQ}
        results={paletteResults}
        tabs={tabs}
        onClose={() => setPaletteOpen(false)}
        onChooseTab={(value) => {
          setTab(value);
          setPaletteOpen(false);
        }}
        onChooseResult={(r) => {
          setTab('catalog');
          setCatalogQuery({ q: String(r.id), sort: 'value', page: 1 });
          setPaletteOpen(false);
        }}
        onSearch={(text) => {
          setTab('catalog');
          setCatalogQuery({ q: text, sort: 'value', page: 1 });
          setPaletteOpen(false);
        }}
      />
      <NotificationsPanel
        open={notifOpen}
        items={notifList}
        permission={permission}
        onRequestPermission={askNotifications}
        onClose={() => setNotifOpen(false)}
        quietHours={quietHours}
        snoozeUntil={snoozeUntil}
        onToggleQuiet={() => {
          const nv = !quietHours;
          setQuietHours(nv);
          try {
            localStorage.setItem('nfa_quiet_hours', nv ? '1' : '0');
          } catch {
            /* ignore */
          }
          saveUiPrefs({ quietHours: nv });
        }}
        onSnooze={() => {
          const t = Date.now() + 3600000;
          setSnoozeUntil(t);
          try {
            localStorage.setItem('nfa_snooze_until', String(t));
          } catch {
            /* ignore */
          }
          saveUiPrefs({ snoozeUntil: t });
        }}
      />
      {toast ? (
        <div className="app-toast" role="status" aria-live="polite">
          <div>
            <b>{toast.title}</b>
            <div className="muted text-xs">{toast.body}</div>
          </div>
          <button type="button" className="btn" aria-label="Закрыть уведомление" onClick={() => setToast(null)}>
            ×
          </button>
        </div>
      ) : null}
    </>
  );
}
