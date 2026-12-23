# Release checklist

1. Bump version in `package.json`, add a `CHANGELOG.md` section and a git tag `vX.Y.Z`.
2. `npm ci && npm run lint && npm test && npm run web:build` must pass on Windows and Linux.
3. `npm run build:exe` and `npm run build:msi` — verify `dist/NFA-Hub.exe`, `dist/NFA-Hub-App.exe`, `dist/NFA-Hub-tray.exe` and `dist/NFA-Hub-<version>.msi` exist.
4. Optional: add GitHub Actions secrets `WINDOWS_CERT_PFX_BASE64` and `WINDOWS_CERT_PASSWORD` for Authenticode signing.
5. Push the tag. The Release workflow builds the exe, app/tray helpers, MSI, local zip and `SHA256SUMS.txt`.
6. Check the release assets, release notes, `README.en.md` and `PRIVACY.md`.
7. Smoke-test a fresh Windows profile: launch exe → onboarding → config created in `%APPDATA%\NFAHub\.env` → catalog loads.
