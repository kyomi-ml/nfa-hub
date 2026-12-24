import { useEffect, useState } from 'react';
import { GlassCard } from './components/liquid-glass';
import { Logo, post } from './ui.jsx';
import { currentLang, toggleLang } from './i18n.js';
import FiltersForm from './FiltersForm.jsx';

export function Onboarding({ boot, onDone }) {
  useEffect(() => {
    const es = new EventSource('/api/events');
    return () => es.close();
  }, []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const preset = boot.presets[0];
  async function save(filters) {
    setBusy(true);
    setErr('');
    try {
      await post('/api/onboarding', { filters });
      await onDone();
    } catch (e) {
      setErr(e.message || 'Не удалось сохранить фильтры');
      throw e;
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <header className="topbar">
        <Logo />
        <div className="top-right">
          <span className="chip muted">локальный профиль</span>
          <button type="button" className="btn" title="Language / Язык" onClick={toggleLang}>
            {currentLang() === 'en' ? 'RU' : 'EN'}
          </button>
        </div>
      </header>
      <div className="page-head">
        <div>
          <div className="eyebrow">первый запуск · настройка</div>
          <h1>Фильтры подбора</h1>
          <p>NFA Hub работает локально на этом компьютере. Значения уже подобраны — можно сразу сохранить или поправить под себя.</p>
        </div>
      </div>
      <GlassCard className="p-5 sm:p-6">
        {err ? <div className="errbar">{err}</div> : null}
        <FiltersForm initial={preset?.filters || {}} onSubmit={save} submitLabel="Сохранить и открыть подходящие" busy={busy} />
      </GlassCard>
      <details className="instructions mt-4">
        <summary>С чего начать</summary>
        <ol>
          <li>Сохрани фильтры — начнётся подбор по каталогу.</li>
          <li>Открой вкладку «NFA-аккаунты» и вставь user_token из localStorage nfaaccounts.com — тогда заработают бонусы, покупка и возвраты.</li>
          <li>Не выставляй HOST=0.0.0.0 — в приложении нет логина и пароля.</li>
        </ol>
      </details>
      <p className="muted text-xs mt-4 leading-relaxed">
        NFA-аккаунты можно привязать позже в разделе «NFA-аккаунты»: это нужно для ежедневных бонусов, покупок и возвратов. Подбор и уведомления в интерфейсе
        работают и без них.
      </p>
    </>
  );
}
