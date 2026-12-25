import { createRoot } from 'react-dom/client';
import { initI18n } from './i18n.js';
import App from './App.jsx';
import './styles.css';
import './unslop.css';
createRoot(document.getElementById('root')).render(<App />);
initI18n();
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
