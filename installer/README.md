# MSI installer

`installer/nfa-hub.wxs` — WiX 3 source for per-user install into `%LOCALAPPDATA%\Programs\NFAHub`.

- `scripts/build-msi.ps1` downloads WiX 3.14.1 binaries into `build/wix314` (ignored by git) and builds `dist/NFA-Hub-<version>.msi`.
- The installer creates Start Menu shortcuts: **NFA Hub** (app window via Edge/Chrome `--app`) and **NFA Hub (вкладка браузера)**.
- Per-user installation, no admin rights required; uninstall via Windows Apps / Settings.
- UpgradeCode is stable; ProductCode changes per major release.
