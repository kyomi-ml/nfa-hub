# Разработка и сборка

## Требования

- **Windows 10/11 x64** — для запуска, сборки EXE/MSI и подписи.
- **Node.js 24+** (проверено на 24.22) и npm; встроенный `node:sqlite` не требует нативной сборки.
- Для сборки EXE: .NET Framework 4 (`C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe`) — обычно уже есть в Windows; PowerShell.
- Для MSI: интернет для загрузки WiX 3.14 (скрипт делает это сам в `build/wix314`) или уже развёрнутый WiX; `signtool.exe` из Windows SDK — только для подписи.
- Для E2E: установленный Google Chrome (Playwright использует `channel: 'chrome'`).
- Опционально: Rust (cargo) для экспериментального пилота.

## Быстрый старт

```powershell
git clone https://github.com/kyomi-ml/nfa-hub.git
cd nfa-hub
npm ci
npm start
```

`npm start` запускает Node-сервер, читает `%APPDATA%\NFAHub\.env` и открывает браузер (если `OPEN_BROWSER` не `0`). Для демо без сети: `start-demo.bat`.

Фронтенд собирается в `web/dist` командой `npm run web:build`; сервер раздаёт `web/dist`. Отдельный dev-сервер Vite не обязателен, но его можно запустить `npx vite --config web/vite.config.js` (проксирует `/api` на `127.0.0.1:3000`).

## Структура проекта

```text
nfa-hub/
├─ src/                    Node.js (ESM) — сервер и бизнес-логика
│  ├─ index.js             HTTP/API, SSE, воркеры, бэкапы, обновления, статика
│  ├─ core.js              каталог, матчи, watchlist, аккаунты, заказы, возвраты, покупка, бонусы
│  ├─ db.js                SQLite-схема, миграции, восстановление при старте
│  ├─ filters.js           нормализация фильтров, matchCatalog, скоринг/медиана
│  ├─ site.js              клиент внутренних HTTP API nfaaccounts.com
│  ├─ rates.js             курсы валют/метаданные
│  ├─ secrets.js           DPAPI-обёртка user_token
│  ├─ backupcrypto.js      AES-256-GCM бэкапы и ключ
│  ├─ notifications.js     уведомления/непрочитанные
│  ├─ searchalerts.js      уведомления по сохранённым поискам
│  ├─ events.js            SSE-шина
│  ├─ runtime.js           флаги воркеров
│  ├─ admin.js             сводка/статистика для админки
│  └─ env.js               конфиг, пути, TZ
├─ web/                    React 19 + Vite 8
│  ├─ index.html           шрифты IBM Plex, favicon, manifest
│  ├─ public/              logo.png, manifest, sw.js
│  └─ src/                 App, Auth (онбординг), Dashboard (~2800 строк), FiltersForm, ui, prefs, i18n, styles.css + unslop.css
├─ scripts/                сборка/запуск/подписка/live-check/e2e-server/demo-seed
├─ test/                   unit + integration (node:test)
├─ e2e/                    Playwright-сценарии и baseline
├─ installer/              WiX-разметка nfa-hub.wxs и публичный .cer
├─ docs/                   эта документация, DESIGN.md, DESIGN/скриншоты, Pages-лендинг
├─ .github/workflows/      ci.yml, codeql.yml, release.yml
├─ rust/nfa-core-rs/       экспериментальный Rust-пилот (не входит в поставку)
└─ dist/, build/           сгенерированные артефакты (в .gitignore)
```

## npm-скрипты

| Команда | Что делает |
|---|---|
| `npm start` / `npm run dev` | Запустить сервер из исходников |
| `npm test` | Unit и integration-тесты (`node --test`) |
| `npm run lint` | ESLint для src/test/e2e/конфигов |
| `npm run format` / `format:check` | Prettier (JS/JSX/JSON/Markdown) |
| `npm run check` | lint + test + web build |
| `npm run web:build` | Собрать React в `web/dist` (Vite; vendor-чанк ~280 КБ, app ~265 КБ) |
| `npm run build:exe` | Собрать portable `dist/NFA-Hub.exe`, `NFA-Hub-App.exe`, `NFA-Hub-tray.exe` |
| `npm run build:msi` | Собрать `dist/NFA-Hub-<version>.msi` (WiX 3.14) |
| `npm run build:all` | web build → exe → MSI |
| `npm run test:e2e` | Playwright (Chrome) против офлайн-демо |
| `npm run live:check` | Read-only проверка реального `NFA_LIVE_TOKEN` |

## Сборка артефактов

1. `npm run web:build` — обязательный первый шаг; `web/dist` встраивается в payload.
2. `npm run build:exe` (`scripts/build-portable.ps1`) — компилирует C#-лаунчеры и `tray-launcher`, собирает `build/payload.zip`, приклеивает его к `build/launcher.exe` и пишет 8-байтовый trailer. Результат — `dist/NFA-Hub.exe`.
3. `npm run build:msi` (`scripts/build-msi.ps1`) — при отсутствии скачивает WiX 3.14 в `build/wix314`, компилирует `installer/nfa-hub.wxs`, кладёт MSI в `dist/`. Старые `NFA-Hub-*.msi` в `dist/` удаляются.
4. Подпись — см. [SIGNING.md](SIGNING.md). В релизном workflow порядок такой: build exe → sign exe/app/tray → build MSI (внутрь попадает уже подписанный EXE) → sign MSI → проверка payload (`scripts/check-portable.mjs`) → smoke-запуск signed EXE → ZIP и `SHA256SUMS.txt` → GitHub Release.

### Формат portable EXE

`NFA-Hub.exe` = `launcher.exe` + ZIP-payload + 8-байтовая длина (little-endian). После Authenticode подписи в конец добавляется таблица сертификата с выравниванием до 8 байт; `portable-launcher.cs` читает PE certificate table и ищет trailer с учётом padding 0–7. Если менять формат — обнови и `scripts/check-portable.mjs`, и smoke-тест workflow.

Проверка вручную после сборки/подписи:

```powershell
node scripts\check-portable.mjs dist\NFA-Hub.exe
Get-AuthenticodeSignature dist\NFA-Hub.exe | Format-List Status,SignerCertificate
```

### C#-хелперы

- `scripts/portable-launcher.cs` — распаковка payload в `%LOCALAPPDATA%\NFAHub`, подготовка `.env`, `run-hidden.bat`, запуск сервера/tray/браузера или `--app`-окна.
- `scripts/app-launcher.cs` — `NFA-Hub-App.exe`, запускает `NFA-Hub.exe --app` (для MSI-ярлыка и отдельного окна).
- `scripts/tray-launcher.cs` — иконка трея, опрос `/api/tray/notifications`, меню, автозапуск через HKCU Run; завершается после исчезновения сервера.

## Переменные и данные при разработке

Полный список — [CONFIGURATION.md](CONFIGURATION.md). Для тестов/демо используй отдельные `NFA_CONFIG_DIR`/`DATA_DIR` (`.demo-*`, `.e2e-*` уже в `.gitignore`). Не запускай тесты против рабочего `data`: integration-тесты создают свои временные каталоги.

## Конвенции

- ESM (`type: module`), Node 24; без TypeScript в основном коде.
- Общение с сайтом — только через `src/site.js`; доменная логика — в `src/core.js`; побочные эффекты/сеть — в воркерах `index.js`.
- Секреты не логируются и не попадают в JSON API (`publicAccount`). Новые поля с токенами не отдавать наружу.
- Не добавлять `innerHTML`; React экранирует вывод. Для имён/заметок достаточно текстовых узлов.
- Форматирование — Prettier; линт — ESLint (без `no-empty` в catch-блоках).
- Новые HTTP-маршруты описывать в [API.md](API.md), новые env — в [CONFIGURATION.md](CONFIGURATION.md), новую схему — в [DATABASE.md](DATABASE.md).

## Полезные ссылки

- [ARCHITECTURE.md](ARCHITECTURE.md) — процессы и поток данных;
- [TESTING.md](TESTING.md) — как и что проверяется;
- [RELEASE.md](RELEASE.md), [SIGNING.md](SIGNING.md);
- [RUST_PILOT.md](RUST_PILOT.md).
