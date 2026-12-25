# Документация NFA Hub

Актуально для версии **2.4.2** (25 декабря 2026). NFA Hub — локальное Windows-приложение: сканер каталога nfaaccounts.com, подбор выгодных лотов, watchlist, заказы, бонусы и бэкапы. Без облака, логина и Telegram-бота.

## С чего начать

| Документ | Кому и зачем |
|---|---|
| [README](../README.md) | Обзор, установка, скриншоты, изменения по версиям |
| [GUIDE.md](GUIDE.md) | Полное руководство пользователя по всем экранам и сценариям |
| [FAQ.md](FAQ.md) | Короткие ответы на частые вопросы |
| [TROUBLESHOOTING.md](TROUBLESHOOTING.md) | Что делать, если не запускается, не работает токен, обновление или бэкап |

## Справочники

| Документ | Содержание |
|---|---|
| [CONFIGURATION.md](CONFIGURATION.md) | Все переменные окружения, пути, порт, LAN, тестовые флаги |
| [API.md](API.md) | HTTP API: методы, тела запросов, ответы, SSE, ограничения |
| [DATABASE.md](DATABASE.md) | Таблицы SQLite, шифрование токенов и бэкапов, восстановление |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Как устроены процессы, воркеры, данные, безопасность |

## Разработка и релизы

| Документ | Содержание |
|---|---|
| [DEVELOPMENT.md](DEVELOPMENT.md) | Исходники, скрипты, сборка EXE/MSI, стиль кода, окружение |
| [TESTING.md](TESTING.md) | Unit/integration, Playwright E2E, screenshot regression, CI |
| [RELEASE.md](RELEASE.md) | Чек-лист релиза |
| [SIGNING.md](SIGNING.md) | Подпись exe/MSI, локальный сертификат, доверие, CI-секреты |
| [DESIGN.md](DESIGN.md) | Направление unslop-дизайна и результат аудита |
| [RUST_PILOT.md](RUST_PILOT.md) | Экспериментальный Rust-пилот фильтров: замеры и ограничения |

## Проект

- Репозиторий: https://github.com/kyomi-ml/nfa-hub
- Релизы: https://github.com/kyomi-ml/nfa-hub/releases
- Страница проекта: https://kyomi-ml.github.io/nfa-hub/
- [SECURITY.md](../SECURITY.md), [PRIVACY.md](../PRIVACY.md), [CONTRIBUTING.md](../CONTRIBUTING.md), [CHANGELOG.md](../CHANGELOG.md), [LICENSE](../LICENSE), [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)

## Главные факты

- **Платформа:** Windows 10/11 x64; из исходников — Node.js 24+ (проверено на 24.22). Linux/CI поддерживают тесты, но не упаковку Windows-артефактов.
- **Адрес:** по умолчанию `http://127.0.0.1:3000`; порт меняется в `%APPDATA%\NFAHub\.env`.
- **Настройки:** `%APPDATA%\NFAHub\.env`; данные: `%LOCALAPPDATA%\NFAHub\data`.
- **Вход:** логина нет; один локальный профиль-администратор. Сервер обязан слушать только loopback.
- **Режимы запуска:** MSI-установщик (рекомендуется), портативный `NFA-Hub.exe` (один файл), запуск из исходников.
- **Токены:** `user_token` шифруется Windows DPAPI (CurrentUser) и не переносится на другой компьютер/аккаунт без потери доступа.
- **Бэкапы:** AES-256-GCM, ключ в `data/backup.key`, защищён DPAPI. Хранятся последние 14 штук.
- **Обновления:** проверка GitHub Releases → скачивание MSI → проверка SHA-256 → тихая установка и перезапуск.
- **Диагностика:** `%LOCALAPPDATA%\NFAHub\server-out.log` и `server-err.log`, логи в админке, `%TEMP%\NFA-Hub-launcher-error.txt` при ошибке лаунчера.
- **Сброс:** остановить NFA Hub, удалить `data` (и при желании `.env`). Не удаляй `backup.key`, если собираешься восстанавливать старые бэкапы.
