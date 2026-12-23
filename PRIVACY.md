# Privacy / network use

NFA Hub is a local application. It has no analytics, no telemetry and no account system.

## Data stored locally
- `%APPDATA%\NFAHub\.env` — settings.
- `%LOCALAPPDATA%\NFAHub\data\nfa-hub.sqlite` — catalog cache, tokens, notifications, orders, notes and screenshots.
- Logs next to the app in `server-out.log` / `server-err.log`.

## Outbound connections
- `https://nfaaccounts.com` — catalog, accounts and orders (via the user's own `user_token`).
- `https://open.er-api.com` (and a jsDelivr fallback) — USD exchange rates; at most once per 12 h.
- Google Fonts (`fonts.googleapis.com` / `fonts.gstatic.com`) — typography is loaded by the web UI.
- There is no automatic GitHub update check in v2.0.0.

## Deleting data
Stop NFA Hub and delete the `data` folder; delete `%APPDATA%\NFAHub\.env` to reset settings. Backups are inside `data/backups`.

## Secrets
`user_token` is encrypted with Windows DPAPI (CurrentUser scope) before it is stored in SQLite. On another Windows account/machine these tokens cannot be decrypted. Do not share the SQLite file, backups or logs; do not expose the server beyond `127.0.0.1`.