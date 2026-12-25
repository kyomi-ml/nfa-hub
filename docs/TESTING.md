# Тестирование

В проекте три уровня проверки: быстрые unit/integration-тесты на `node:test`, Playwright E2E против офлайн-демо и релизный smoke-тест подписанного portable EXE. CI запускает их автоматически.

## Unit и integration (`npm test`)

`node --test` находит файлы `test/*.test.js`. На 2.5.0 — 20 тестов в 10 файлах:

| Файл | Что проверяет |
|---|---|
| `filters.test.js` | значения по умолчанию, `derive`, `matchCatalog` (все группы фильтров/сортировка), country/guard после обогащения, `rankBuyers`, `viewAccount` |
| `notifications.test.js` | добавление, курсор `after`, unread, отметка прочитанными, последние N (`listRecentNotifications`) |
| `secrets.test.js` | roundtrip `user_token` (DPAPI на Windows, plain fallback на других ОС) |
| `backup-key.test.js` | нечитаемый `backup.key` не перезаписывается, старые `.enc` остаются расшифровываемыми |
| `auto-stop.integration.test.js` | автостоп после отключения последнего SSE-клиента с grace-задержкой |
| `api.integration.test.js` | локальный API: профиль, онбординг, Origin/CSRF-отказ, отказ чужому Host (DNS rebinding), метки, `/api/me/prefs`, аналитика, бэкап, валидация вложения, shutdown |
| `restore.integration.test.js` | создаёт зашифрованный бэкап, меняет данные, восстанавливает при следующем старте и проверяет сохранность |
| `money-paths.integration.test.js` | покупка (409 → подтверждение, параллельная покупка), параллельный возврат, истёкшая гарантия, тихий посев совпадений |
| `scan-completeness.integration.test.js` | неполный полный обход не удаляет невидимые лоты; полный снова чистит выбывшие |
| `search-alerts.test.js` | сохранённый поиск шлёт уведомление только о новых подходящих лотах; курсор и пустой поиск |

```powershell
npm test
```

Integration-тесты сами поднимают сервер на временном порту с временными `DATA_DIR`/`NFA_CONFIG_DIR` и включают `NFA_DISABLE_WORKERS=1`/`NFA_DISABLE_NETWORK=1`; рабочие данные не затрагиваются.

## Playwright E2E (`npm run test:e2e`)

Требуется собранный фронтенд (`npm run web:build`) и установленный Google Chrome. Playwright запускает `scripts/e2e-server.mjs` на `127.0.0.1:3102`: чистая `.e2e-data`/`.e2e-config`, офлайн, воркеры выключены, автостоп выключен. Каждое утро/запуск данные пересоздаются.

5 сценариев (`e2e/smoke.spec.js`):

1. все 9 вкладок открываются и показывают нужный заголовок;
2. `Ctrl+K` — переход по разделу, поиск лота `990001` и открытие центра уведомлений;
3. добавление лота в watchlist из карточки и отображение в Watchlist;
4. screenshot regression экрана «Подходящие» — `e2e/smoke.spec.js-snapshots/matches-win32.png`;
5. переключение `EN` → `RU` и перевод интерфейса.

```powershell
npm run test:e2e
npx playwright test -g "Ctrl\+K"          # один сценарий
npx playwright test --update-snapshots      # обновить baseline
```

**Особенности screenshot regression:** baseline сделан на Windows и зависит от платформы/шрифтов. В CI сравнение скриншота пропускается (если не задан `E2E_SCREENSHOT=1`); остальные 4 E2E-теста идут. Локально на Windows проходит полный набор. Для отладки Playwright сохраняет trace и скриншот в `test-results/`.

E2E используют Chrome из системы (`channel: 'chrome'`), поэтому `npx playwright install` не требуется. Тест палитры увеличен до 120 с и имеет один retry в CI: GitHub-раннеры медленно отдают первый рендер.

## CI

`.github/workflows/ci.yml` на push в `main` и PR:

- `test (ubuntu-latest)` и `test (windows-latest)` — `npm ci`, lint, format:check, `npm test`, `npm run web:build`;
- `build-windows` — сборка exe, `node scripts/check-portable.mjs dist/NFA-Hub.exe`, сборка MSI, upload artifacts;
- `e2e` — `npm run web:build` + `npx playwright test` на Windows; при падении загружается `test-results/`;
- CodeQL — отдельный workflow.

Release (`v*`) — `.github/workflows/release.yml`: lint → test → web build → exe → подпись exe → build MSI → подпись MSI → проверка payload → smoke-запуск EXE (`/api/health` = 200, затем `/api/shutdown`) → ZIP + SHA256SUMS → GitHub Release. Только для тегов.

## Проверки вне автотестов

- `npm run lint` — ESLint для `src`, `test`, `web/vite.config.js`, `e2e`, `playwright.config.js`.
- `npm run format:check` — Prettier.
- `npm run live:check` — read-only проверка реального `user_token`: `NFA_LIVE_TOKEN=... npm run live:check` (читает `/api/user/me`, `/api/community/me`, первые заказы; ничего не меняет). Не запускай в CI с реальным токеном без секрета.
- `node scripts/check-portable.mjs dist/NFA-Hub.exe` — проверяет PE certificate table, padding и ZIP-header встроенного payload; обязателен после подписи portable EXE.
- 19 unit/integration-тестов и 5 E2E-сценариев; smoke подписанного EXE выполняется только в release workflow (на Windows runner).

## Что добавлять

- Для новой фильтрации/скоринга — unit-тест в `test/filters.test.js`; для HTTP-поведения — в `api.integration.test.js`; для миграций/бэкапов — отдельный integration-тест.
- Для нового UI-сценария — E2E в `e2e/smoke.spec.js` (используй данные demo-seed: лоты `990001`–`990004`).
- Для изменения формата portable EXE — обнови `portable-launcher.cs`, `scripts/check-portable.mjs` и smoke-шаг release.
- Перед PR: `npm run format && npm run lint && npm test && npm run web:build`.