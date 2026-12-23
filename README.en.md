# NFA Hub

Local Windows dashboard and background scanner for the nfaaccounts.com catalog. No server, domain or Telegram bot is required. The interface is in Russian; this file is a short English overview.

## Features

- Local single profile, no login. Config in `%APPDATA%\NFAHub\.env`, data in `%LOCALAPPDATA%\NFAHub\data`.
- Shared catalog scanner with a visible search animation, 10-minute full scans and adaptive delta polling.
- Many filters, presets, median-based deal score, price history, analytics and daily digest.
- Watchlist, favorite/hidden/bought marks, compare up to 3 accounts, saved searches, Ctrl+K.
- NFA accounts via free `user_token`; daily bonuses with history and charts; review-reward/draw notifications; bulk token import.
- Buying with buyer preview/manual override, order tracking, warranty timer, per-order refresh, replacement candidates, notes, screenshots, CSV export.
- Notifications center, browser notifications, sound, Windows tray helper with toasts and autostart.
- SQLite backups, details progress, error auto-pause and auto-restart, PWA manifest + service worker.

## Run

1. Download `NFA-Hub.exe` from Releases and run it. It unpacks to `%LOCALAPPDATA%\NFAHub` and opens `http://127.0.0.1:3000`.
2. Or from source with Node.js 24: `npm ci`, `npm run web:build`, `start-local.bat`.
3. Build portable exe on Windows: `npm run build:exe`.

## Development

```bash
npm ci
npm run lint
npm test
npm run web:build
```

Tests run fully offline using a temporary profile and `NFA_DISABLE_WORKERS=1`. See `README.md` (Russian, primary), `docs/ARCHITECTURE.md`, `docs/FAQ.md`, `PRIVACY.md`, `SECURITY.md` and `CONTRIBUTING.md`.

MIT license. Not affiliated with nfaaccounts.com. Use at your own risk; the site APIs are internal and may change.
