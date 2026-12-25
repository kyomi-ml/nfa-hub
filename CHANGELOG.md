# Changelog

## 2.5.0 — 2026-12-25

### Added
- Saved-search alerts: after each scan or delta poll, new catalog lots that match a saved search produce one notification per search (kind `search`) with the matching ids. The first run only takes a baseline, so old lots do not alert.
- The admin panel warns when the last full scan was incomplete (`meta.lastScanComplete === false`) instead of leaving a partial catalog silent.
- `run-hidden.bat` rotates `server-out.log` / `server-err.log` at 5 MB (keeps one `.1` copy).

### Tests
- One new test (20 total, 10 files) for saved-search alerts and their cursor.


## 2.4.2 — 2026-12-25

### Fixed
- Local API: requests with a non-loopback `Host` are rejected (DNS-rebinding protection). The Origin check alone could be satisfied by an attacker-controlled host.
- Notification center loads the newest 100 items (new `?tail=1` mode) instead of the first 100; polling follows the last received id and drains bursts larger than the page limit.
- A partial full scan no longer deletes catalog rows it did not see. Hour slicing uses integer midpoints, so an equal-hours bucket no longer hits the depth limit and disappears.
- `backup.key` is never silently replaced when it cannot be decrypted: backup creation fails with a clear error instead of making old `.enc` backups unreadable. Encryption failures leave a log line.
- Warranty alerts also cover warranties that expired while the app was closed (up to 24 h late) and say «истекла».
- Currency rates refresh hourly (the existing 12 h guard in `loadRates` decides when to fetch) instead of only at startup.
- Concurrent refund or purchase requests for the same item now return `in_flight`; the site is called once.
- Changing a filter or completing onboarding no longer sends a notification per already existing match. New lots still notify.
- `syncUserMatches` enqueues details only for fresh matches; `statePayload` computes matches once and `matchesPayload` reuses the sync result.
- «Today new» digest uses the calendar day in the user's timezone in both places; CSV export escapes formula-leading cells; static path check uses `path.relative`; HEAD has no body; semver comparison handles prereleases.

### Added
- `PATCH /api/me/prefs` and `uiPrefs` in `GET /api/me`: language, quiet hours, snooze, last visit and saved searches are stored in the DB and shared by the app-window shortcut and the browser-tab shortcut (localStorage is migrated on first boot).
- `GET /api/notifications?tail=1&limit=N` returns the newest notifications.
- Service worker caches the app shell (network first), so the shell opens offline.
- 8 new tests (19 total): DNS-rebinding Host check, notification tail, backup key, buy confirm + parallel buy, parallel refund, expired warranty, silent match seeding, partial full scan.

### Removed
- 22 unused liquid-glass source files (~8.9k lines) and three unused dependencies (`class-variance-authority`, `radix-ui`, `tailwind-merge`).


## 2.4.1 — 2026-12-25

### Documentation
- Complete docs set in `docs/`: user guide, configuration, HTTP API, SQLite schema, development, testing, troubleshooting, Rust pilot report. README/FAQ/security/privacy updated for 2.4.1.
- Included the experimental Rust pilot sources (`rust/nfa-core-rs`, `scripts/rust-pilot.mjs`) and report; fixed `npm run check`.

### Fixed
- Portable EXE crashed with "Bad payload length" after Authenticode signing. The launcher now finds the payload before the PE certificate table and accounts for 8-byte alignment padding.
- Release workflow signs exe helpers before building MSI, so the installed EXE is signed too; added signed-portable smoke test.


## 2.4.0 — 2026-12-25

### Changed
- Full unslop UI pass: warm graphite night-ledger palette, brass accent, IBM Plex Sans/Mono, quiet hairline surfaces and no gradients/glow/glass/looped animation.
- Median-rule signature in every lot card, redesigned landing and social preview, updated screenshots.


## 2.3.1 — 2026-12-25

### Added
- Authenticode signing of exe/app/tray/MSI with project-local `CN=NFA Hub Local Build` certificate (public CER included; coverage for CA cert via GitHub secrets).
- `docs/SIGNING.md` trust and CI instructions.


## 2.3.0 — 2026-12-24

### Added
- RU/EN interface toggle with embedded English dictionary (MutationObserver-based DOM translation).
- Playwright E2E suite and screenshot regression in CI; e2e required by branch protection.
- GitHub Pages landing page and 1280×640 social preview image.


## 2.2.0 — 2026-12-24

### Added
- Verified GitHub Releases auto-update: SHA-256 check, MSI download and quiet install with restart.
- Settings export/import (presets, marks, watchlist).
- Notification quiet hours (23–08) and one-hour snooze; command palette Ctrl+K.
- AES-256-GCM encrypted backups with DPAPI-protected key and encrypted restore.
- Modal focus trap/focus restore; Vite Rolldown vendor code splitting (main JS ~230 KB).
- Playwright E2E (navigation, command palette, watchlist) and screenshot regression baseline in CI.
- GitHub Pages landing page and 1280×640 social preview image.


## 2.1.0 — 2026-12-23

### Added
- Per-user MSI installer (`dist/NFA-Hub-2.1.0.msi`) with Start Menu shortcuts and uninstall.
- `NFA-Hub-App.exe`: opens the UI as a separate Edge/Chrome `--app` window (no tabs/address bar).
- `NFA-Hub.exe --app` app-mode implementation and tray auto-exit when the server stops.
- Auto-shutdown after the last browser tab/window closes (SSE disconnect + 8 s grace; `AUTO_STOP_ON_TAB_CLOSE=0` disables).
- 10 tests including auto-stop-on-disconnect.
- Non-loopback `HOST` is now refused unless `NFA_ALLOW_LAN=1` is explicitly set.
- `user_token` encrypted at rest with Windows DPAPI (CurrentUser), lazy migration of legacy plaintext tokens.
- Admin maintenance: prune old notifications/price history/attachments + VACUUM; read-only live-token check (`npm run live:check`).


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
