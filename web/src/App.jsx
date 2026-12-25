import { useEffect, useRef, useState } from 'react';
import { GlassStyles } from './components/liquid-glass';
import { api } from './ui.jsx';
import { Onboarding } from './Auth.jsx';
import Dashboard from './Dashboard.jsx';
import { applyUiPrefs, pushLocalUiPrefs } from './prefs.js';
import { currentLang, setLang } from './i18n.js';

export default function App() {
  const [boot, setBoot] = useState(null);
  const [phase, setPhase] = useState('loading');
  const [err, setErr] = useState('');
  const prefsApplied = useRef(false);

  async function refreshBoot() {
    try {
      const b = await api('/api/me');
      if (!prefsApplied.current) {
        prefsApplied.current = true;
        const before = currentLang();
        applyUiPrefs(b.uiPrefs);
        if (b.uiPrefs?.lang && b.uiPrefs.lang !== before) {
          setLang(b.uiPrefs.lang);
          window.location.reload();
          return b;
        }
        if (!b.uiPrefs || Object.keys(b.uiPrefs).length === 0) pushLocalUiPrefs();
      }
      setBoot(b);
      setPhase('app');
      setErr('');
      return b;
    } catch (e) {
      setErr(e.message || 'Ошибка загрузки');
      setPhase('error');
      return null;
    }
  }
  useEffect(() => {
    refreshBoot();
  }, []);

  return (
    <>
      <GlassStyles />
      <div className="app">
        {phase === 'loading' ? (
          <div className="empty" style={{ marginTop: '22vh' }}>
            Загружаю NFA Hub…
          </div>
        ) : null}
        {phase === 'error' ? (
          <div className="empty" style={{ marginTop: '22vh' }}>
            <div className="errbar w-full max-w-md mx-auto">{err}</div>
            <button className="btn" onClick={refreshBoot}>
              Повторить
            </button>
          </div>
        ) : null}
        {phase === 'app' && boot && !boot.user.onboarded ? <Onboarding boot={boot} onDone={refreshBoot} /> : null}
        {phase === 'app' && boot && boot.user.onboarded ? <Dashboard boot={boot} refreshBoot={refreshBoot} onShutdown={() => setPhase('stopped')} /> : null}
        {phase === 'stopped' ? (
          <div style={{ maxWidth: 640, margin: '18vh auto 0' }}>
            <div className="eyebrow">NFA Hub</div>
            <h1 style={{ fontSize: 'clamp(32px, 5vw, 52px)', letterSpacing: '-.05em', lineHeight: 1, margin: 0, fontWeight: 800 }}>Остановлено</h1>
            <p className="muted mt-4 text-sm">
              Веб-сервер и сканер выключены. Можно закрыть вкладку. Чтобы запустить снова — открой <b>NFA-Hub.exe</b> или <b>start-local.bat</b>.
            </p>
          </div>
        ) : null}
      </div>
    </>
  );
}
