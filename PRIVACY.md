# Privacy / network use

NFA Hub is a local application. It has no analytics, no telemetry and no account system.

## Data stored locally
- `%APPDATA%\NFAHub\.env` — settings.
- `%LOCALAPPDATA%\NFAHub\data\nfa-hub.sqlite` — catalog cache, tokens, notifications, orders, notes and screenshots.
- `%LOCALAPPDATA%\NFAHub\data\backups\*.sqlite.enc` — AES-256-GCM encrypted backups; `data\backup.key` is the DPAPI-wrapped key.
- `%LOCALAPPDATA%\NFAHub\server-out.log` / `server-err.log` — logs.

## Outbound connections
- `https://nfaaccounts.com` — catalog, accounts and orders (via the user's own `user_token`).
- `https://open.er-api.com` and a jsDelivr fallback — USD exchange rates; at most once per 12 h.
- `https://api.github.com` and GitHub release assets — only when an administrator clicks `Check for updates` / `Download update`.
- Google Fonts (`fonts.googleapis.com` / `fonts.gstatic.com`) — typography is loaded by the web UI.

The server itself does not listen on the network by default (`127.0.0.1`). Opening it to LAN requires an explicit `NFA_ALLOW_LAN=1` and is not recommended without additional authentication.

## Deleting data
Stop NFA Hub and delete the `data` folder; delete `%APPDATA%\NFAHub\.env` to reset settings. Backups are inside `data/backups`. Delete `data/backup.key` to make the encrypted backups unrecoverable (and remove the ability to decrypt them).

## Secrets
`user_token` is encrypted with Windows DPAPI (CurrentUser scope) before it is stored in SQLite. On another Windows account/machine these tokens cannot be decrypted. Do not share the SQLite file, backups or logs; do not expose the server beyond `127.0.0.1`.
