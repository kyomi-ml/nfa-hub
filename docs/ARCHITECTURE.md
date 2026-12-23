# Architecture

## Runtime topology
- `NFA-Hub.exe` — small C# launcher that unpacks a payload into `%LOCALAPPDATA%\NFAHub`, makes sure `%APPDATA%\NFAHub\.env` exists and starts Node through `run-hidden.bat`.
- `run-hidden.bat` restarts Node after an unexpected exit. Normal shutdown writes `.stop` and ends the loop.
- `NFA-Hub-tray.exe` — optional tray/balloon notifier and autostart manager. It polls `/api/tray/notifications` every 2.5 s.
- Node.js 24 (or the embedded `node.exe`) serves the web UI and API, owns SQLite (`node:sqlite`) and runs catalog/order/bonus workers.
- `web/dist` — static React 19 + Vite build, installed by the service worker (PWA).

## Processes in Node
- `catalogLoop`: full scan (price → level → hours partitioning) then `listed_after` delta polls; adaptive 2.5–30 s interval; scans are spread over the shared rate limiter (80 req/min).
- `detailLoop`: fills `country` / `steam_guard` from `/api/accounts/id/<id>` through `detail_queue` (priority for matched accounts).
- `bonusLoop`: daily bonus claim for every account, then review-reward/draws checks.
- `ordersLoop`: `/api/user/orders/check` for every valid token, reload of orders and items, warranty alerts.
- Backups: `VACUUM INTO` after start and every 24 h, last 14 files in `data/backups`.

## Main data flow
1. Catalog pages are stored as JSON in `catalog` together with `country`, `steam_guard`, `detail_at`, `added_at`.
2. `computeMatches` filters the cached catalog locally; `syncUserMatches` diffs `user_matches`, emits SSE and inserts notifications for new matches.
3. `price_history` receives one row when a price/USD changes (or at first sight); analytics builds hourly/day histograms from `added_at` (`added_at = 0` for the first snapshot).
4. `watchlist` stores target price, last price/balance; `checkWatchlist` produces notifications when the state changes.
5. `buyCatalogAccount` refreshes balances, ranks buyers, posts to the site checkout; 409 confirmation tokens are passed back to the UI.
6. Orders are cached in `orders`/`order_items`; `refund_requests` records every attempt; attachments live in `order_attachments`.
7. Everything the UI shows is returned by `/api/*` as JSON; live changes are signalled by `GET /api/events` (SSE `refresh` events).

## Tables (SQLite)
`users` (single local profile), `presets`, `nfa_accounts`, `catalog`, `user_matches`, `detail_queue`, `orders`, `order_items`, `refund_requests`, `bonus_log`, `price_history`, `watchlist`, `marks`, `notifications`, `order_attachments`, `meta`.

## Security boundary
- The server has no authentication by design and must stay on `127.0.0.1`.
- Non-GET requests with a foreign `Origin` are rejected; CSP, `X-Frame-Options: DENY`, `nosniff`, `no-referrer` headers are set globally.
- Uploads are limited to 5–6 MB and image MIME types; attachment access is checked against the order owner.
- `user_token` is encrypted at rest with Windows DPAPI (CurrentUser scope); plaintext legacy values are migrated lazily. On another Windows account/machine they cannot be decrypted. Do not share `data`.
- `%APPDATA%\NFAHub\.env` is read at startup; an old `.env` next to the app is migrated automatically.

## Public API (local)
`/api/me`, `/api/onboarding`, `/api/presets*`, `/api/matches`, `/api/catalog`, `/api/watchlist*`, `/api/marks`, `/api/account-history/:id`, `/api/analytics`, `/api/notifications*`, `/api/accounts*`, `/api/orders*`, `/api/buy/preview`, `/api/buy`, `/api/bonus/history`, `/api/export/*.csv`, `/api/scan`, `/api/shutdown`, `/api/events`, `/api/admin/*`.

## Worker failure model
- Full scan errors increment `runtime.errorStreak`; after five failures the scanner pauses and raises a notification; «Продолжить» in Admin clears the streak.
- The launcher's `run-hidden.bat` restarts Node after a crash (3 s delay).
- `NFA_DISABLE_WORKERS=1` and `NFA_DISABLE_NETWORK=1` make the server fully offline for integration tests.