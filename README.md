# SantaMatch

Анонимный обмен новогодними подарками в группе ("Тайный Санта"): от создания группы до вручения подарка. Работает как Telegram Mini App и как адаптивный веб.

Два отличия от аналогов:

- **Подарочный профиль**: короткая анкета до регистрации, архетип и шкалы как подсказка Санте.
- **CV-оценка подарка**: Санта фотографирует подарок и получает балл 0-100 с разбором по вишлисту, профилю, бюджету и списку "не дарить".

Бюджет группы задается при создании и учитывается во всех функциях.

## Структура

```
specs/        спеки (Spec Driven Development), начать с specs/constitution.md
contracts/    openapi.json, контракт между вебом и API
apps/api/     FastAPI, жеребьевка, ИИ, бот, планировщик
apps/web/     React + Vite (Telegram Mini App и веб)
e2e/          сквозные тесты Playwright (реальный API и веб)
```

## Запуск API локально

```bash
cd apps/api
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt   # requirements.txt + pytest, ruff
cp .env.example .env          # для локального запуска можно оставить DATABASE_URL на sqlite
.venv/bin/uvicorn app.main:app --reload
```

Документация API: http://localhost:8000/docs

Postgres и API в Docker: `docker compose up --build` (нужен `apps/api/.env`).

## Тесты

```bash
cd apps/api
.venv/bin/ruff check .
.venv/bin/pytest -q
```

Что покрыто: алгоритм жеребьевки (property-based, сверка с полным перебором, равномерность, 500 участников), вход через Telegram и почту, группы и приглашения, вишлист и бюджет, чат, статусы и прогресс, удаление аккаунта, расчет профиля и CV-балла. Отдельный тест "атакующий" обходит все GET-маршруты из OpenAPI от имени каждого участника и проверяет, что никто не узнает своего Санту.

Сквозные тесты в браузере (Playwright). Сами поднимают API на порту 8010 с чистой SQLite и веб на 5180, поэтому dev-серверы на 8000 и 5173 можно не останавливать:

```bash
cd e2e
npm install
npx playwright install chromium   # один раз
npm test                          # npm run test:ui для отладки
```

Сценарии: вступление по ссылке и жеребьевка (каждый видит одного другого участника), запасной Санта (N14: "Не успеваю", передача запасным, старый Санта теряет пару), пропуск года (N16), язык и тема на лендинге без входа.

## CI/CD

GitHub Actions, все бесплатно для приватного репозитория.

- `.github/workflows/ci.yml` на каждый push в `main` и каждый PR: ruff и pytest с покрытием (API), oxlint, tsc и сборка (web), сквозные тесты Playwright (e2e), pip-audit и npm audit, gitleaks по всей истории, SonarQube Cloud.
- `.github/workflows/release.yml` после зеленого CI на `main`: собирает образы api и web, проверяет их Grype (падает на исправимых high и critical) и публикует в GHCR: `ghcr.io/nuridin28/secret-santa-api` и `-web`, теги `latest` и SHA коммита.
- `.github/dependabot.yml`: еженедельные PR с обновлениями pip, npm, Docker и actions.

Настройка один раз:
1. SonarQube Cloud: войти на sonarcloud.io через GitHub, импортировать репозиторий, выключить Automatic Analysis, проверить ключи в `sonar-project.properties`, добавить секрет `SONAR_TOKEN` в Settings, Secrets and variables, Actions. Без секрета шаг пропускается.
2. Переменная репозитория `VITE_API_URL`: адрес API, который зашивается в сборку web.

## Контракт API

```bash
cd apps/api
.venv/bin/python export_openapi.py   # пишет contracts/openapi.json
```

## Безопасность

- Пары читает только даритель, проверка на бэкенде. Таблица сообщений не хранит id отправителя.
- Паролей нет: вход через Telegram (проверка HMAC initData) или одноразовый код на почту, коды хранятся как SHA-256.
- Ключи только в переменных окружения, в репозитории только `.env.example`.
- В модель ИИ уходят только данные о подарке, без имен и контактов.
- Удаление аккаунта: `DELETE /me`.
