# HTTP API NFA Hub

Сервер слушает `http://127.0.0.1:3000` (или `HOST:PORT` из `.env`). API — локальный JSON-интерфейс для встроенного веб-клиента и вспомогательных скриптов. **Авторизации нет**: любой, кто может достучаться до порта, управляет профилем. Держи `HOST=127.0.0.1`.

## Общие правила

- Базовый путь: `/api/...`. Тела запросов — JSON (`Content-Type: application/json`), лимит по умолчанию 2 МБ; загрузка вложений — отдельный лимит 8 МБ.
- Ответы — JSON; ошибки имеют вид `{"error":"code","message":"..."}` и HTTP-статус 4xx/5xx.
- Для не-GET запроса с заголовком `Origin` его host должен совпадать с `Host` запроса; иначе `403 bad_origin`. Запросы с не-loopback `Host` отклоняются (`403 bad_host`) — это защита от DNS rebinding; при `NFA_ALLOW_LAN=1` проверка выключена.
- Все ответы получают заголовки `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy` и CSP.
- Администратор — единственный локальный профиль; `is_admin` всегда 1, все `/api/admin/*` проверяют это.
- Время — Unix-миллисекунды, если не сказано иное. CSV отдаются с BOM.

## Система

| Метод и путь | Описание |
|---|---|
| `GET /api/health` | `{ok:true, ts, local:true}` — проверка жизни |
| `GET /api/me` | Состояние профиля: пользователь, фильтры, пресеты, матчи, watchlist, метки, настройки, статистика, `uiPrefs`. Основной bootstrap UI |
| `PATCH /api/me` | Сменить часовой пояс: `{tz}` (IANA, проверяется) |
| `PATCH /api/me/prefs` | Общие настройки интерфейса: любые из `{lang, quietHours, snoozeUntil, lastVisit, savedSearches}`; возвращает `{ok, uiPrefs}` |
| `POST /api/onboarding` | Сохранить первый пресет и завершить онбординг: `{name?, filters}`; возвращает `matchesCount` |
| `GET /api/events` | SSE-поток; клиент перезагружает состояние по событиям. Подключение учитывается автостопом |
| `POST /api/shutdown` | Штатно остановить сервер (только админ). Сначала ответ `ok`, затем выход |
| `GET /api/update-check` | Проверить GitHub Releases (только админ): `{ok,current,latest,hasUpdate,url,notes,assets}` |

## Пресеты, подбор и каталог

| Метод и путь | Описание |
|---|---|
| `GET /api/presets` | Список пресетов `{presets:[{id,name,filters,active}]}` |
| `POST /api/presets` | Создать: `{name, filters}` → `{ok,id}` |
| `PUT /api/presets/:id` | Изменить: `{name?, filters?}`; если активный — пересчитывает матчи |
| `DELETE /api/presets/:id` | Удалить (нельзя последний пресет) |
| `POST /api/presets/:id/activate` | Сделать активным, пересчитать матчи |
| `GET /api/matches` | Подходящие лоты + метаданные для UI |
| `GET /api/catalog?q=&sort=&page=&limit=` | Весь каталог: поиск, сортировка, страница, лимит (по умолчанию 48) |
| `GET /api/analytics` | Агрегаты аналитики (часы/дни/цены/медиана) |
| `GET /api/account-history/:id` | История цены/баланса лота (до 240 точек) |

## Watchlist, метки и уведомления

| Метод и путь | Описание |
|---|---|
| `GET /api/watchlist` | `{items}` — наблюдаемые лоты |
| `POST /api/watchlist` | Добавить/обновить: `{accountId, targetPrice?, note?}` |
| `DELETE /api/watchlist/:accountId` | Убрать из watchlist |
| `GET /api/marks` | `{marks}` — все метки (favorite/hidden/bought) |
| `POST /api/marks` | `{accountId, state}`; `state:null` снимает метку |
| `GET /api/notifications?after=&limit=` | Уведомления после id; `{notifications, unread, latestId}`. `?tail=1&limit=N` — последние N (для панели центра) |
| `POST /api/notifications/read` | `{upTo?}` — отметить прочитанными (без `upTo` — все) |
| `GET /api/tray/notifications` | Текстовый формат для трея: первая строка `latest\tN`, затем строки `id\tkind\ttitle\tbody`; `?after=N` |

## NFA-аккаунты, бонусы и экспорт

| Метод и путь | Описание |
|---|---|
| `GET /api/accounts` | Привязанные NFA-аккаунты без токенов + число возвратов сегодня |
| `POST /api/accounts` | Привязать `{token}`; проверяет токен через сайт |
| `PATCH /api/accounts/:id` | `{priority}` (1–999) |
| `DELETE /api/accounts/:id` | Удалить привязку |
| `POST /api/accounts/:id/token` | Заменить токен: `{token}` |
| `POST /api/accounts/refresh` | Перепроверить балансы/ники всех аккаунтов |
| `POST /api/accounts/bonus` | Собрать бонусы и проверить награды/розыгрыши |
| `GET /api/bonus/history` | Сводка и журнал бонусов |
| `GET /api/export/orders.csv` | CSV заказов |
| `GET /api/export/refunds.csv` | CSV запросов возврата |

## Заказы, вложения, покупка

| Метод и путь | Описание |
|---|---|
| `GET /api/orders` | Заказы, позиции, последние возвраты (`refunds`) |
| `POST /api/orders/check` | Запросить проверку статусов у сайта; возвращает обновлённые заказы |
| `POST /api/orders/:itemId/refund` | Запросить возврат по позиции |
| `POST /api/orders/:itemId/refresh` | Обновить один заказ |
| `POST /api/orders/:itemId/note` | `{note}` — заметка к позиции |
| `GET /api/orders/:itemId/replacement-candidates?search=` | Кандидаты на замену |
| `POST /api/orders/:itemId/replace` | `{accountId, note?}` — выполнить замену |
| `POST /api/orders/:itemId/attachments` | `{name, mime, data(base64)}`; ≤6 МБ, PNG/JPEG/WebP/GIF |
| `GET /api/attachments/:id` | Поток вложения (только владелец заказа) |
| `POST /api/buy/preview` | `{accountId}` — покупатели/балансы/приоритеты |
| `POST /api/buy` | `{accountId, buyerAccountId?, confirm?, confirmationToken?}` — покупка лота |
| `POST /api/scan` | Попросить внеочередной обход (то же, что `admin/scan`) |

## Администрирование

| Метод и путь | Описание |
|---|---|
| `GET /api/admin/overview` | Сводка, состояние воркеров, метаданные сканов, детали, пути и версия |
| `POST /api/admin/scan` | Запустить полный обход |
| `POST /api/admin/details` | Обработать до 20 карточек из очереди деталей |
| `POST /api/admin/pause` | `{paused?:boolean}` — пауза/продолжить сканер |
| `GET /api/admin/logs` | Последние 200 строк лога |
| `GET /api/admin/logs/download` | Скачать полный лог `nfa-hub-logs.txt` |
| `POST /api/admin/maintenance` | Удалить уведомления/историю цен старше 90 дней, вложения старше 180 дней; `VACUUM` |
| `GET /api/admin/settings/export` | Скачать `nfa-hub-settings.json` (пресеты, метки, watchlist) |
| `POST /api/admin/settings/import` | Импортировать экспорт (тело — JSON-файл или `{settings}`) |
| `GET /api/admin/backups` | `{backups:[{name,size,mtime}]}` |
| `POST /api/admin/backup` | Создать зашифрованный бэкап сейчас: `{ok,name,size}` |
| `GET /api/admin/backups/:file` | Скачать бэкап (`.sqlite` или `.sqlite.enc`) |
| `POST /api/admin/restore` | `{name}` — запросить восстановление; сервер завершится, восстановление при следующем старте |
| `POST /api/admin/update/download` | Скачать MSI из latest release, проверить SHA-256; ответ `{ok,name,path,size,sha256,verified,latest}` или `{ok:false,error,message}` |
| `POST /api/admin/update/install` | `{name}` — запустить `msiexec /i ... /qb /norestart`; сервер сам остановится через ~0.5 с |

## Пример

```powershell
curl.exe http://127.0.0.1:3000/api/health
curl.exe "http://127.0.0.1:3000/api/catalog?q=cs2&sort=value&page=1&limit=5"
curl.exe -X POST http://127.0.0.1:3000/api/admin/scan -H "Content-Type: application/json" -d "{}"
```

Для потоковой проверки: `curl.exe -N http://127.0.0.1:3000/api/events` (SSE).

## Безопасность API

API не предназначен для публикации в интернет. Он не использует токенов/сессий; защита — только привязка к loopback и проверка `Origin` для небезопасных методов. CSP запрещает сторонние скрипты, но разрешает Google Fonts. Перед экспериментами с `HOST=0.0.0.0` помни: это фактически админ-доступ ко всем данным, заказам и токенам.

Подробнее о полях и таблицах — [DATABASE.md](DATABASE.md), о запуске — [DEVELOPMENT.md](DEVELOPMENT.md).
