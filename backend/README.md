# Backend — кредитный кабинет МСБ (FastAPI)

Реализован модуль **авторизации**: вход по email и паролю, сессия, отзыв токенов.
Регистрации нет — пользователи и их компании загружаются в БД сидом (`python -m app.seed`).
Остальные модули (заявки, скоринг, лента…) пока отвечает мок фронтенда — см. «Гибридный режим».

Стек: Python 3.13 · FastAPI · Pydantic v2 · SQLAlchemy 2 (async) + asyncpg · Alembic · PostgreSQL 16 · PyJWT · argon2 (pwdlib) · uv · pytest · ruff.

---

## Пошаговый план (как это собрано с нуля)

### Шаг 1. Проект и зависимости (uv)
```bash
cd backend
uv init --app --name alfa-credit-backend --python 3.13
uv add fastapi "uvicorn[standard]" pydantic-settings "sqlalchemy[asyncio]" asyncpg alembic pyjwt "pwdlib[argon2]" email-validator
uv add --dev pytest pytest-asyncio httpx aiosqlite ruff
```
Версии зафиксированы в `uv.lock` (требование кейса о lock-файлах). Установка у коллеги: `uv sync`.

### Шаг 2. Структура
```
app/
  core/config.py      настройки из окружения (pydantic-settings); JWT_SECRET обязателен, ≥ 32 символов
  core/security.py    argon2id-хэши, выпуск и проверка JWT
  core/errors.py      единый формат ошибок {code, message, details} — как ждёт фронт
  core/logging.py     JSON-логи, X-Request-ID, маскирование email и ИНН
  db/base.py          Declarative Base + единые имена ограничений
  db/session.py       async engine, сессия на запрос
  models/             users, companies, company_members, auth_events
  schemas/            Pydantic-модели в camelCase (контракт frontend/src/api/types.ts)
  repositories/       доступ к данным
  services/auth.py    логика входа: пароль, блокировка, аудит, токен
  api/deps.py         текущий пользователь, проверка роли
  api/v1/auth.py      /auth/login, /auth/me, /auth/logout
  seed/               демо-пользователи и компании (идемпотентно)
alembic/              миграции
tests/                23 теста
```

### Шаг 3. Модель данных
| Таблица | Назначение | Ключевые поля |
|---|---|---|
| `users` | учётные записи | `email` (уникальный, только нижний регистр — CHECK), `password_hash` (argon2id), `role` (client/analyst — CHECK), `is_active`, `failed_login_attempts`, `locked_until`, `token_version`, `last_login_at` |
| `companies` | компании клиентов | `inn` (уникальный), `ogrn`, `name`, `legal_form`, `okved`, `segment`, `region` |
| `company_members` | кто какую компанию представляет | PK (`user_id`, `company_id`), `position` — один человек может быть в нескольких компаниях |
| `auth_events` | аудит входов | `email`, `event` (login_success / login_failed / login_locked / logout), `ip`, `user_agent`, `created_at` |

### Шаг 4. База и миграции
```bash
# PostgreSQL можно поднять из compose: docker compose up -d db
cp .env.example .env                 # DATABASE_URL, JWT_SECRET
uv run alembic upgrade head          # создаёт таблицы (миграция 0001)
# новые изменения моделей → новая миграция:
uv run alembic revision --autogenerate -m "описание"
```

### Шаг 5. Демо-пользователи (вместо регистрации)
```bash
uv run python -m app.seed                    # создаст 8 компаний и 6 пользователей; повторный запуск дублей не создаёт
uv run python -m app.seed --reset-passwords  # вернуть всем пароль SEED_DEMO_PASSWORD (по умолчанию demo)
```
В `APP_ENV=prod` или при `SEED_DEMO_DATA=false` сид не выполняется.
ID пользователей и компаний фиксированы и совпадают с моком фронтенда (`frontend/src/mocks/data/ids.ts`).

| Email | Роль | Компании |
|---|---|---|
| coffee@demo.ru | client | ИП Смирнова А. С. |
| vector@demo.ru | client | ООО «Вектор Логистик» |
| start@demo.ru | client | ООО «Старт Маркет» |
| romashka@demo.ru | client | ООО «Ромашка» |
| factory@demo.ru | client | ООО «СтанкоПром», ООО «СтанкоПром Сервис» |
| analyst@demo.ru | analyst | — |

Пароль у всех — `demo`.

### Шаг 6. Безопасность входа
- Пароли — **argon2id**; при устаревании параметров хэш тихо обновляется при входе.
- Одинаковый ответ и одинаковое время для «нет такого email» и «неверный пароль» (проверка хэша-пустышки).
- **Блокировка**: после `MAX_FAILED_LOGINS` (5) ошибок — 429 `too_many_attempts` на `LOCKOUT_MINUTES` (15) с заголовком `Retry-After`.
- JWT HS256: `sub`, `role`, `tv` (версия токенов), `iss`, `aud`, `iat`, `exp`, `jti`; список алгоритмов задан явно (защита от `alg=none`).
- При каждом запросе с токеном пользователь перечитывается из БД: заблокированная учётка или `POST /auth/logout` (увеличивает `token_version`) мгновенно делают старые токены недействительными.
- Аудит каждой попытки в `auth_events`; в логах email и ИНН маскируются.

### Шаг 7. API
| Метод | Путь | Ответ |
|---|---|---|
| POST | `/api/v1/auth/login` | `{email, password}` → `Session` (`token`, `expiresAt`, `user`, `companies[]`) |
| GET | `/api/v1/auth/me` | текущая `Session` (тот же токен) |
| POST | `/api/v1/auth/logout` | 204, отзывает все токены пользователя |
| GET | `/health`, `/ready` | liveness; readiness с проверкой БД |

Swagger: http://localhost:8000/docs · OpenAPI: `docs/openapi.json` · Postman: `docs/postman/auth.postman_collection.json`.

Ошибки: `401 invalid_credentials`, `401 unauthorized`, `403 forbidden`, `422 validation_error` (`details`: поле → текст), `429 too_many_attempts`.

### Шаг 8. Запуск
```bash
uv run uvicorn app.main:app --reload --port 8000
```

### Шаг 9. Тесты и линтер
```bash
uv run pytest -q                                    # на SQLite — без настройки
TEST_DATABASE_URL=postgresql+asyncpg://app:app@localhost:5432/credit_test uv run pytest -q   # на PostgreSQL
uv run ruff check . && uv run ruff format --check .
```
Покрыто: формат сессии по контракту, регистр email, одинаковые ошибки, argon2 в БД, просроченный/подделанный токен,
чужой issuer/audience, `alg=none`, чужой секрет, блокировка и её снятие, деактивация, отзыв токенов, аудит, идемпотентность сида, health/ready.

### Шаг 10. Docker
`docker-entrypoint.sh`: `alembic upgrade head` → `python -m app.seed` → `uvicorn`. Образ на `python:3.13-slim`, зависимости строго по `uv.lock`, без dev-пакетов, запуск не от root, healthcheck по `/ready`.
```bash
docker compose up --build      # из корня репозитория: db + backend + frontend
```

## Гибридный режим фронтенда

Пока бэкенд реализует не всё, фронт можно собрать так:
```
VITE_API_MODE=hybrid
VITE_REAL_API=/auth            # префиксы, которые обслуживает FastAPI; через запятую
```
Запросы `/api/v1/auth/*` идут в FastAPI, остальные — в мок в браузере (мок понимает настоящий JWT).
Реализовали следующий модуль — добавьте его префикс: `VITE_REAL_API=/auth,/products`. Когда готово всё — `VITE_API_MODE=http`.

## Переменные окружения
См. `.env.example`. Главное: `DATABASE_URL`, `JWT_SECRET` (обязательно, ≥ 32 символов), `ACCESS_TOKEN_TTL_MINUTES` (480),
`MAX_FAILED_LOGINS` (5), `LOCKOUT_MINUTES` (15), `SEED_DEMO_DATA`, `SEED_DEMO_PASSWORD`, `CORS_ORIGINS`.
