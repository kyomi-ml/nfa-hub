# Данные и база данных

NFA Hub использует встроенный в Node.js модуль `node:sqlite` (SQLite 3, `DatabaseSync`). По умолчанию база лежит в `%LOCALAPPDATA%\NFAHub\data\nfa-hub.sqlite`; путь меняется `DATA_DIR`. Включён режим WAL (`nfa-hub.sqlite-wal`, `-shm`).

## Таблицы

Схема создаётся в `src/db.js`; `PRAGMA user_version` = `2`. Новые колонки добавляются идемпотентно через `ensureColumn`, поэтому старые базы обновляются при запуске без ручных действий. Делай бэкап перед обновлением версии.

| Таблица | Назначение | Ключевые поля |
|---|---|---|
| `users` | Один локальный профиль | `id`, `username`, `tz`, `onboarded`, `is_admin`, `active_preset_id`, `created_at` |
| `presets` | Пресеты фильтров | `id`, `user_id`, `name`, `filters` (JSON), `created_at`, `updated_at` |
| `nfa_accounts` | Привязанные `user_token` и их балансы | `id`, `user_id`, `token` (DPAPI-строка), `site_username`, `site_email`, `balance`, `priority`, `token_invalid`, `last_error`, `bonus_day`, `bonus_status`, `bonus_at`, `bonus_streak` |
| `catalog` | Последний снимок каждого лота | `id`, `raw` (JSON), `updated_at`, `country`, `steam_guard`, `detail_at`, `added_at` |
| `meta` | Служебные key/value | `key`, `value`; например `last_full_scan_at`, `last_poll_at`, `last_scan_ms`, `delta_cursor`, `catalog_last_total` |
| `user_matches` | Соответствие лотов активному пресету | `user_id`, `account_id`, `matched_at`, `notified_at` |
| `detail_queue` | Очередь догрузки страны/Guard | `account_id`, `priority`, `added_at` |
| `orders` | Заказы с сайта | `id`, `user_id`, `nfa_account_id`, `order_id`, `status`, `total`, `raw`, `created_at`, `updated_at` |
| `order_items` | Позиции заказов, выданные данные | `id`, `user_id`, `nfa_account_id`, `order_id`, `item_id`, `account_id`, `persona`, `price`, `status`, `live_status`, `checked_at`, `login`, `password`, `account_key`, `refunded_at`, `raw`, `warranty_at`, `note`, `dead_notified_at`, `warranty_notified_at` |
| `refund_requests` | Журнал запросов возврата | `id`, `user_id`, `nfa_account_id`, `order_id`, `item_id`, `status`, `error`, `created_at`, `updated_at` |
| `bonus_log` | Журнал начислений бонусов | `id`, `user_id`, `nfa_account_id`, `amount`, `ok`, `message`, `ts` |
| `price_history` | Снимки цены/баланса | `account_id`, `ts`, `price`, `usd`, `rubPerUsd`; индекс `idx_ph_account_ts` |
| `watchlist` | Наблюдаемые лоты | `account_id` (PK), `target_price`, `note`, `last_price`, `last_balance`, `created_at`, `updated_at` |
| `marks` | Метки лотов | `account_id` (PK), `state` (`favorite`/`hidden`/`bought`), `updated_at` |
| `notifications` | Центр уведомлений и трей | `id`, `kind`, `title`, `body`, `data` (JSON), `created_at`, `read_at` |
| `order_attachments` | Скриншоты к позициям заказов | `id`, `order_item_id`, `name`, `mime`, `data` (BLOB), `created_at`; индекс `idx_oa_item` |

Поля, добавленные миграцией: `catalog.country`, `catalog.steam_guard`, `catalog.detail_at`, `catalog.added_at`, `users.active_preset_id`, `order_items.dead_notified_at`, `order_items.warranty_at`, `order_items.warranty_notified_at`, `order_items.note`.

### Важные связи

- `user_matches` — пересечение активного фильтра с каталогом; при смене пресета набор пересчитывается (`syncUserMatches`).
- `watchlist` и `marks` ссылаются на `catalog.id` без жёсткого FK; если лот исчез из каталога, запись watchlist ещё может существовать и обрабатываться как «исчез».
- `order_items.user_id` отделяет позиции владельца; доступ к вложениям проверяется через JOIN с `order_items.user_id`.
- Пароли/логины заказов и скриншоты лежат в SQLite открыто (кроме `user_token`). Считай `data` и бэкапы конфиденциальными.

## Шифрование `user_token`

Перед записью в `nfa_accounts.token` значение `user_token` шифруется Windows DPAPI (`ProtectedData.Protect`, scope `CurrentUser`) и сохраняется с префиксом `dpapi1:` в base64. При чтении `revealToken()` расшифровывает его; расшифрованные значения кэшируются в памяти процесса. Старые открытые токены мигрируют при первом `listNfaAccounts()`.

- На другом Windows-пользователе/компьютере токены не расшифруются — привяжи заново (или используй того же пользователя Windows).
- На Linux (dev/CI) DPAPI нет: `protectToken` возвращает строку как есть; это допустимо только для тестов.
- `publicAccount()` никогда не отдаёт токен в API: только `token_tail` (последние 6 символов).
- Поиск дубля токена при привязке идёт через расшифровку существующих записей; один токен — у одного профиля.

Реализация: `src/secrets.js`. Ключ `backup.key` также хранится через `protectToken`, но это отдельный 32-байтовый AES-ключ бэкапов.

## Зашифрованные бэкапы

- Автобэкап: через 20 секунд после старта и далее каждые 24 часа. Вручную — `POST /api/admin/backup`. Последние 14 файлов хранятся, более старые удаляются.
- Имя: `data/backups/nfa-hub-YYYY-MM-DD-HH-MM.sqlite.enc`. Формат: magic `NFABK1` (6 байт) + 12-байтовый IV + 16-байтовый GCM-тег + ciphertext.
- Ключ: 32 случайных байта в `data/backup.key`, обёрнутые DPAPI. Если файла ключа нет, он создаётся при первом бэкапе.
- Бэкап создаётся через `VACUUM INTO` во временный `.sqlite`, затем шифруется и временный файл удаляется.
- Восстановление: `POST /api/admin/restore {name}` → `data/restore.json` → сервер останавливается. При следующем запуске `db.js` расшифровывает выбранный `.enc` во временный файл, проверяет `PRAGMA quick_check`, копирует его в `nfa-hub.sqlite`, удаляет WAL/SHM старой базы и пишет `last-restore.json`. После этого запусти NFA Hub снова.
- Если `backup.key` потерян/перенесён на другой Windows-аккаунт, расшифровать старые бэкапы нельзя. Копируй `data` вместе с `backup.key`.
- Старые незашифрованные `.sqlite`-бэкапы (из версий до 2.2.0) всё ещё видны и могут быть восстановлены.

Проверка и восстановление вручную (на копии!): останови NFA Hub, сохрани `data`, подставь `backups/<файл>.sqlite.enc` и `restore.json`. Не редактируй рабочую базу при работающем сервере.

## Служебные файлы

| Файл | Назначение |
|---|---|
| `data/nfa-hub.sqlite`, `-wal`, `-shm` | Основная база |
| `data/backup.key` | DPAPI-обёрнутый ключ AES бэкапов |
| `data/backups/*.sqlite.enc` | Бэкапы (до 14) |
| `data/updates/*.msi` | Скачанные обновления |
| `data/restore.json` | Запрос восстановления на следующий старт |
| `data/last-restore.json` | Последний успешный восстановленный файл |
| `.stop` (корень распакованного приложения) | Флаг штатной остановки для `run-hidden.bat` |
| `.rust-pilot/` | Кэш бенчмарка Rust-пилота (не продакшен) |

## Обслуживание и хранение

`POST /api/admin/maintenance` удаляет: уведомления старше 90 дней, историю цен старше 90 дней, вложения старше 180 дней; затем делает `VACUUM`. Файл `backup.key` и сами бэкапы не входят в очистку. Перед обслуживанием рекомендуется сделать бэкап.

Сброс: останови приложение, удали `data` (при необходимости и `%APPDATA%\NFAHub\.env`). Следующий старт создаст пустую базу и заново запустит онбординг.
