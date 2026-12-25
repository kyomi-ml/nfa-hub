# NFA Hub

Local Windows dashboard and scanner for the nfaaccounts.com catalog. No cloud, account system or Telegram bot. The interface has a built-in RU/EN toggle (the Russian README and docs are the primary reference).

## Features

- Local single profile with no login. Config in `%APPDATA%\NFAHub\.env`, data in `%LOCALAPPDATA%\NFAHub\data`.
- Shared catalog scanner: full scans every 10 minutes plus fast delta polling; filters, presets, median-based deal score, price history, analytics and daily digest.
- Watchlist, favorite/hidden/bought marks, comparison of up to 3 lots, saved searches, `Ctrl+K` command palette.
- NFA accounts via free `user_token` (DPAPI-encrypted at rest), daily bonuses with history, review-reward/draw checks and bulk token import.
- Buying with buyer preview/override, order tracking, warranty timer, per-order refresh, replacement candidates, notes, screenshots and CSV export.
- Notification center, browser notifications, quiet hours 23–08 and one-hour snooze, tray helper with toasts and autostart, signed background auto-updates with SHA-256 check.
- AES-256-GCM encrypted SQLite backups, encrypted restore, settings export/import, details progress, auto-pause after repeated scan errors.
- One-file portable `NFA-Hub.exe`; signed local-build MSI per-user installer with Start Menu shortcuts.

## Run

1. Download the latest `NFA-Hub-2.4.2.msi` or portable `NFA-Hub.exe` from Releases.
2. MSI installs per user and adds two Start Menu shortcuts: `NFA Hub` (Edge/Chrome `--app` window) and `NFA Hub (browser tab)`.
3. From source (Node.js 24+): `npm ci`, `npm run web:build`, `start-local.bat`.
4. Offline demo: `start-demo.bat`.

## Documentation

- [Full documentation index (Russian)](docs/README.md) — user guide, configuration, HTTP API, SQLite schema, development, testing, release, signing and troubleshooting.
- [FAQ](docs/FAQ.md) · [Troubleshooting](docs/TROUBLESHOOTING.md) · [Security](SECURITY.md) · [Privacy](PRIVACY.md)
- [Architecture](docs/ARCHITECTURE.md) · [Design](docs/DESIGN.md) · [Release checklist](docs/RELEASE.md) · [Signing](docs/SIGNING.md)
- [Rust pilot](docs/RUST_PILOT.md) — experimental 100k-row parity benchmark, not part of the shipped app.

## Development

```bash
npm ci
npm run lint
npm test
npm run web:build
npm run test:e2e
```

Windows builds: `npm run build:exe`, `npm run build:msi`. CI: lint/format/test on Ubuntu + Windows, Windows exe/MSI build, Playwright E2E, CodeQL; release workflow builds, signs and smoke-tests the signed portable EXE. See [DEVELOPMENT.md](docs/DEVELOPMENT.md) and [TESTING.md](docs/TESTING.md).

MIT license. Not affiliated with nfaaccounts.com. Site APIs are internal and may change.
