# Contributing

Спасибо, что хочешь помочь. Проект небольшой, поэтому держим процесс простым.

## Локальная разработка
```bash
npm ci
npm run web:build
npm test
npm run lint
npm start
```

Для интерфейса: `npm run web:build` пересобирает `web/dist`. Node.js 24+. EXE собирается только на Windows: `npm run build:exe`.

## Правила PR
- Один PR — одна тема. Пиши, что изменилось и как проверить.
- Тесты обязательны для новой логики (unit — в `test/`, API — `test/api.integration.test.js`).
- Не коммить `node_modules`, `dist`, `build`, `data`, `.env` и реальные `user_token`.
- Публичные API nfaaccounts.com могут меняться: изменения в `src/site.js` сопровождай описанием контракта.
- Уважай стиль проекта: без emoji в UI, русский текст, `no emoji`.

## Коммиты
Короткие сообщения в императиве: `fix: ...`, `feat: ...`, `docs: ...`, `test: ...`.
