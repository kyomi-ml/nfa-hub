# Changelog

## 2.0.0 — 2026-12-23

### Added
- Локальный профиль без логина и Telegram-бота.
- Сканирование каталога с анимацией поиска и статусом воркера.
- Уведомления: центр, браузерные Notification, звук, Windows tray helper с balloon-тостами и автозапуском.
- Watchlist, метки (избранное/скрыть/куплено), сравнение до 3 аккаунтов, скоринг по медиане, история цены, аналитика, дайджест.
- Покупка с предпросмотром покупателей и ручным выбором; замена по кандидатам; гарантийный таймер; обновление одного заказа; заметки и скриншоты; CSV-экспорт.
- Журнал/график бонусов, массовый импорт токенов, уведомления о награде за отзыв и розыгрышах.
- Бэкапы SQLite (авто + вручную + скачивание), прогресс деталей, автопауза и автоперезапуск воркера.
- PWA (manifest/service worker), Ctrl+K, сохранённые поиски, версия в футере и админке, конфиг в AppData.
- Тесты API/уведомлений, ESLint/Prettier, CI, шаблоны GitHub, лицензия MIT.

### Release hardening
- AppData config path, automatic legacy migration, config path in admin UI.
- CSP/security headers, Origin CSRF check, attachment ownership/MIME validation, LAN warning.
- Backup restore from the admin panel (applied on next start), schema version stamp, update check via GitHub Releases (manual config), log download, installer/uninstaller scripts, app icon.
- Offline demo mode `start-demo.bat`, screenshots in README, ESLint/Prettier, CodeQL/release workflows, issue templates, SECURITY/PRIVACY/ARCHITECTURE/FAQ docs.
- 9 tests (filter, notifications, API integration with CSRF/marks/backup/shutdown, restore loop).

### Changed
- `%APPDATA%\NFAHub\.env` — основной конфиг; старый `.env` переносится автоматически.
- `%LOCALAPPDATA%\NFAHub\data` — данные по умолчанию.
- v2.0.0 имеет только локальный профиль и не содержит Telegram-интеграции.

## 1.0.0
- Первый локальный релиз: фильтры, сканер каталога, NFA-аккаунты, бонусы, заказы и возвраты.
