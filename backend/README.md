# Backend — кредитный кабинет МСБ (FastAPI)

Реализованные модули:

| Модуль | Эндпоинты | Статус |
|---|---|---|
| 1. Авторизация | `/auth/login`, `/auth/me`, `/auth/logout` | ✅ |
| 2. Каталог и данные компании | `/products`, `/products/recommend`, `/companies/lookup`, `/companies/{id}/overview` | ✅ |
| Интеграции (внешние системы) | сервис `mock_services` + клиент `app/integrations` | ✅ |
| Скоринг и кредитная политика | `app/domain` (используется в обзоре компании, дальше — в конвейере) | ✅ |
| 3. Заявки и конвейер | `/applications/*` | следующий шаг |

Регистрации нет — пользователи и их компании загружаются в БД сидом (`python -m app.seed`).
Остальные модули пока отвечает мок фронтенда — см. «Гибридный режим».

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
  api/v1/products.py  /products, /products/recommend
  api/v1/companies.py /companies/lookup, /companies/{id}/overview
  domain/             чистая бизнес-логика без БД и HTTP: finance, inn, scoring, decision
  integrations/       клиент внешних систем: адаптеры, таймауты, повторы, кэш
  seed/               демо-пользователи и компании (идемпотентно)
mock_services/        отдельный сервис-имитатор ЕГРЮЛ, БКИ, ФНС и АБС (свой формат ответов)
alembic/              миграции: 0001 — авторизация, 0002 — справочник продуктов
tests/                52 теста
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

Swagger: http://localhost:8000/docs · OpenAPI: `docs/openapi.json` · Postman: `docs/postman/api.postman_collection.json`.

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
docker compose up --build      # из корня репозитория: db + integrations + backend + frontend
```

---

## Модуль 2. Каталог продуктов, данные компании, интеграции

### Шаг 11. Доменная логика на Python (`app/domain`)
Скоринг (`scoring.py`, scorecard-v1.2) и кредитная политика (`decision.py`) перенесены с фронтенд-мока один в один.
Это чистые функции без БД и HTTP — их легко тестировать и переиспользовать в конвейере заявок.
Совпадение проверено: на всех 8 демо-компаниях балл, грейд и предодобренный лимит совпадают с моком до рубля;
генератор оборотов в имитаторе даёт те же числа, что и во фронтенде.

### Шаг 12. Имитатор внешних систем (`mock_services`, порт 8100)
| Система | Путь | Формат (намеренно «чужой») |
|---|---|---|
| ЕГРЮЛ/ЕГРИП | `GET /egrul/{inn}` | `name_short`, `status: "ДЕЙСТВУЮЩЕЕ"`, `okved: {code, name}` … |
| Бюро кредитных историй | `GET /bki/{inn}` | `max_overdue_days`, `loans[]` |
| ФНС «Прозрачный бизнес» | `GET /fns/transparent/{inn}` | `mass_address`, `tax_arrears` … |
| АБС банка (счёт и обороты) | `GET /core-banking/accounts/{inn}` | `balance`, `turnover[]`; 404 — не клиент банка |
| Управление сбоями | `GET/PUT /_control` | `{"bki_down": true}`, `{"failure_rate": 0.3}`, `{"latency_ms": 2000}` |

Для любого корректного ИНН вне демо-набора ЕГРЮЛ отдаёт детерминированную запись.

### Шаг 13. Клиент интеграций (`app/integrations`)
- **Адаптеры** переводят формат поставщика в наши модели (`Registry`, `BkiReport`, …) — подключение настоящего источника меняет только адаптер.
- **Таймаут** `INTEGRATIONS_TIMEOUT_S` (3 с), **повторы** при сетевых ошибках и 5xx с паузой 0,2 → 0,4 с; 4xx не повторяются.
- **Кэш** ответов `INTEGRATIONS_CACHE_TTL_S` (30 с): кратковременный сбой источника клиент не заметит.
- Все 4 системы опрашиваются **параллельно**; если одна недоступна — `503 source_unavailable` с названием системы.

### Шаг 14. Справочник продуктов (миграция `0002`)
Таблица `products` (лимиты, сроки, ставка «от», порог автоматического решения, цели) заполняется миграцией —
это справочные данные, они нужны в любом окружении. Лимиты и ставки можно менять в БД без релиза.

### Шаг 15. API модуля
| Метод | Путь | Доступ | Ответ |
|---|---|---|---|
| GET | `/api/v1/products` | публичный | `Product[]` |
| POST | `/api/v1/products/recommend` | публичный; с токеном и `companyId` учитывает лимит | `Recommendation` |
| GET | `/api/v1/companies/lookup?inn=` | любой вошедший | данные ЕГРЮЛ; `422 invalid_inn` |
| GET | `/api/v1/companies/{id}/overview` | клиент, только свои компании (иначе 404) | счёт, обороты, динамика, предодобренный лимит или причина, почему его нет |

Попробовать имитатор и сбой:
```bash
uv run uvicorn mock_services.main:app --port 8100           # отдельный терминал
curl -X PUT localhost:8100/_control -H 'Content-Type: application/json' -d '{"bki_down": true}'
# обзор компании (вне кэша) вернёт 503 source_unavailable, на главной — «Данные по счёту временно недоступны»
```

## Модуль 3. Заявки, кредитный конвейер, кабинет аналитика

### Шаг 16. Модель данных (миграция `0003`)
`applications` (статус, `pipeline_stage`, `next_run_at`, попытки, `version` для оптимистичной блокировки, снимки источников,
скоринг, решение, оффер, подпись), `application_events` (журнал; флаг `notify` — событие становится уведомлением),
`documents` (файл, sha256, результат распознавания), `loans` (договор, график), `notification_reads`, `demo_settings`.

### Шаг 17. Конвейер как машина состояний в БД (`app/services/pipeline.py`)
Стадии: `start → egrul → transparent → turnover → bki → completeness → decide`, после подписи — `disburse`.
Каждый шаг идемпотентен: читает заявку, делает одно обращение к источнику, пишет результат и ставит `next_run_at`.
Если БКИ не отвечает — заявка не падает: событие «повторная попытка N» и повтор с паузой.
Решение: скоринг (`scorecard-v1.2`) + кредитная политика → одобрение / контрпредложение / отказ с причинами / запрос документов / ручная проверка.

### Шаг 18. Воркер (`app/worker.py`)
Отдельный процесс берёт «созревшие» заявки `SELECT … FOR UPDATE SKIP LOCKED` — можно запустить несколько воркеров, заявка не обработается дважды.
После простоя воркер догоняет все пропущенные шаги.
```bash
uv run python -m app.worker          # отдельный терминал
# или без отдельного процесса: EMBEDDED_WORKER=true uv run uvicorn app.main:app --reload
```
В Docker это контейнер `worker`.

### Шаг 19. API модуля
| Метод | Путь | Доступ | Что делает |
|---|---|---|---|
| GET / POST | `/api/v1/applications?companyId=` | клиент | список заявок компании / создать черновик (предзаполнен из ЕГРЮЛ, счёта, БКИ) |
| GET / PATCH | `/api/v1/applications/{id}` | клиент, свои | заявка / автосохранение черновика (только `DRAFT`, иначе `409`) |
| GET | `/api/v1/applications/{id}/events` | клиент, свои | журнал для таймлайна |
| POST | `/api/v1/applications/{id}/submit` | клиент | отправка; заголовок `Idempotency-Key` защищает от двойного клика |
| POST | `/api/v1/applications/{id}/documents` | клиент | загрузка файла (pdf/jpg/png/xlsx, до 15 МБ) + распознавание |
| POST | `/api/v1/applications/{id}/provide-info` | клиент | отправить документы на проверку |
| POST | `/api/v1/applications/{id}/offer/accept`, `/offer/decline` | клиент | принять (можно сменить срок контрпредложения) / отказаться |
| POST | `/api/v1/applications/{id}/sign` | клиент | ПЭП: пароль + согласие, хеш договора; затем выдача |
| POST | `/api/v1/applications/{id}/cancel` | клиент | отмена |
| GET | `/api/v1/loans?companyId=`, `/loans/{id}` | клиент | кредиты с остатком и графиком |
| GET / POST | `/api/v1/notifications`, `/notifications/read-all` | все | уведомления из событий |
| GET | `/api/v1/bank/queue?filter=` | аналитик | очередь: грейд, флаги, SLA |
| GET | `/api/v1/bank/applications/{id}` | аналитик | карточка: источники, факторы скоринга, расхождения, сводка |
| POST | `/api/v1/bank/applications/{id}/decision` | аналитик | решение; передаёт `version`, при гонке — `409 version_conflict` |
| GET / PUT / POST | `/api/v1/demo/settings`, `/demo/reset` | dev | сбой БКИ, ускорение, сброс (в `APP_ENV=prod` — 404) |

Недопустимый переход статуса → `409 invalid_transition`. Чужая заявка → `404`.

### Шаг 20. Демо-данные
Сид создаёт кредит кофейни (договор КД-2026-000817) и две заявки в работе (стройка и кузница) — очередь аналитика не пустая с первого запуска.

## Модуль 4. Персональная лента и финансовый помощник

### Шаг 21. Контент ленты (миграция `0004`)
`feed_news` — материалы банка с тегами таргетинга (ОКВЭД, сегмент, регион, продукты, цели), `feed_hidden` — скрытые
пользователем карточки. Демо-материалы загружает сид (`app/seed/news.py`); сброс демо делает их снова «свежими».

### Шаг 22. Лента (`app/services/feed.py`)
Карточки трёх видов: события по заявкам (всегда сверху), персональные подсказки (ближайший платёж, рост оборотов → кредитная
линия, долг по налогам из ФНС) и материалы по профилю. Формула релевантности прозрачная:
`3·ОКВЭД + 2·сегмент + 1·регион + 2,5·продукт, которым интересовались (или 1,5·цель заявки) + свежесть`,
и у каждой карточки есть объяснение «Почему вы это видите». Если внешние системы недоступны, лента всё равно открывается —
без подсказок по оборотам и налогам.

### Шаг 23. Помощник (`app/services/assistant`)
* **Правила** (`rules.py`, порт из фронта): разбор свободного текста («2 млн на оборудование, верну за 2 года» → сумма, срок, цель),
  подбор продукта, словарь терминов, статус заявки, объяснение решения и пересчёт контрпредложения по сроку.
* **LLM** (`llm.py`, необязательно): модель с открытыми весами через любой OpenAI-совместимый сервер (`/v1/chat/completions`) только *формулирует* ответ по проверенным фактам.
  Подбор и все цифры — от правил. Защита: ответ с числом, которого нет в фактах, отбрасывается; при ошибке или таймауте — ответ
  правил, и модель не вызывается 30 с. В модель не передаётся ФИО/название компании, у неё нет инструментов и доступа к данным.
* Ограничение 20 вопросов в минуту на пользователя (`429`), в журнал пишутся намерение, режим и задержка — без текста вопроса.

Включить LLM локально:
```bash
ollama pull qwen2.5:7b           # или qwen2.5:1.5b для слабого ноутбука
ASSISTANT_LLM_BASE_URL=http://localhost:11434/v1 uv run uvicorn app.main:app --reload
# свой сервер или провайдер: ASSISTANT_LLM_BASE_URL=https://…/v1 ASSISTANT_LLM_API_KEY=… ASSISTANT_LLM_MODEL=…
```
В Docker: `ASSISTANT_LLM_BASE_URL=http://ollama:11434/v1` в `.env` и `docker compose --profile llm up --build`.

### Шаг 24. API модуля
| Метод | Путь | Доступ | Что делает |
|---|---|---|---|
| GET | `/api/v1/feed?companyId=` | клиент, своя компания | персональная лента с объяснениями |
| POST | `/api/v1/feed/{id}/hide` | клиент | скрыть карточку (повтор — не ошибка) |
| POST | `/api/v1/assistant/chat` | клиент | ответ помощника: `mode=llm` или `rules`; `429` при частых вопросах |
| GET / POST | `/api/v1/bank/news` | аналитик | редакция ленты: список, новый материал (ссылки — только внутрь кабинета) |
| PATCH | `/api/v1/bank/news/{id}` | аналитик | изменить или снять материал (`isActive: false`) |

## Пакет доработок по ответам организаторов

### Шаг 25. Рыночные ставки (миграция `0005`)
Ставки «от» подняты выше ключевой ставки ЦБ (14%): инвестиционный 17,5%, оборотный 18,5%, кредитная линия 19%, овердрафт 20%.
Обоснование — `docs/scoring.md`.

### Шаг 26. Удаление заявок из списка и постраничный вывод (миграция `0006`)
| Метод | Путь | Что делает |
|---|---|---|
| GET | `/api/v1/applications?companyId=&scope=active\|finished\|all&limit=&offset=` | список без удалённых клиентом |
| GET | `/api/v1/applications/page?companyId=&scope=&limit=12&offset=` | страница + счётчики разделов (`counts.active / finished / deletable`) |
| DELETE | `/api/v1/applications/{id}` | убрать отменённую (`CANCELLED`) или закрытую (`CLOSED`) заявку из списка; иначе `409` |
| POST | `/api/v1/applications/delete-finished?companyId=` | убрать все отменённые и закрытые разом |

Удаление мягкое (`archived_at`): клиент заявку больше не видит (в том числе в уведомлениях и помощнике), у банка она остаётся
с записью «Клиент удалил заявку из своего списка». Отменённые сами пропадают из списка через `CANCELLED_AUTOHIDE_DAYS` дней.

### Шаг 27. Лента и помощник
* `GET /api/v1/feed/hidden`, `DELETE /api/v1/feed/{id}/hide` — список скрытых карточек и возврат. Поле `hideable`:
  события по заявкам и напоминание о платеже скрыть нельзя (`422 not_hideable`).
* Помощник понимает вопросы с кнопок-подсказок (что происходит, сколько ждать, чем рискую при отказе, как подготовиться),
  термины без «что такое» («Нужен ли залог?») и уточнения с памятью диалога: запрос принимает `history` — последние реплики.
* LLM — по OpenAI-совместимому API; защита от выдуманных чисел проверяет и проценты любого размера.

### Шаг 28. Нагрузочный прогон
`uv run python scripts/loadtest.py` — задержки чтения и пропускная способность конвейера. Цели и результаты — `docs/performance.md`.

## Студия синтетических данных

### Шаг 29. Единый формат и генератор (`synthetic/`)
`spec.py` — формат клиента (компания, счёт, БКИ, ФНС, пользователь), `generate.py` — согласованные данные для базы и
«внешних систем» (ИНН и ОГРН с контрольными суммами, обороты под заданные среднюю выручку и динамику), `presets.py` — профили,
`clients/personas.yaml` — встроенные персоны (единый источник для сида и имитатора).

### Шаг 30. Имитатор хранит клиентов студии на диске
`SIM_STORE_PATH` (в Docker — том `simdata`), методы `/_admin/clients/{inn}`, открытие счёта `POST /core-banking/accounts/{inn}`:
при выдаче кредита клиенту без счёта счёт открывается автоматически.

### Шаг 31. API студии (миграция `0007`)
`/api/v1/demo/studio/*`: справочники, профили, предпросмотр решения, клиенты (создать, изменить, удалить), импорт и экспорт YAML.
Таблица `synthetic_clients`, поле `source` у компаний и пользователей (`demo` / `studio`). Подробно — `docs/studio.md`.

### Шаг 32. Отдельный адрес у каждой внешней системы
`INTEGRATIONS_EGRUL_URL`, `INTEGRATIONS_BKI_URL`, `INTEGRATIONS_FNS_URL`, `INTEGRATIONS_CORE_URL`, `INTEGRATIONS_OCR_URL` —
реальные источники подключаются по одному, остальные продолжают работать через имитатор.

## Режимы фронтенда

Бэкенд реализует весь контракт, поэтому в Docker фронт собирается с `VITE_API_MODE=http`: все запросы идут в FastAPI,
мок в браузере не загружается. `VITE_API_MODE=mock` остаётся для показа фронта без сервера,
`hybrid` + `VITE_REAL_API` — для разработки нового модуля, пока его часть ещё в моке.

## Переменные окружения
См. `.env.example`. Главное: `DATABASE_URL`, `JWT_SECRET` (обязательно, ≥ 32 символов), `ACCESS_TOKEN_TTL_MINUTES` (480),
`MAX_FAILED_LOGINS` (5), `LOCKOUT_MINUTES` (15), `SEED_DEMO_DATA`, `SEED_DEMO_PASSWORD`, `CORS_ORIGINS`,
`INTEGRATIONS_URL` (http://localhost:8100), `INTEGRATIONS_TIMEOUT_S`, `INTEGRATIONS_RETRIES`, `INTEGRATIONS_CACHE_TTL_S`,
`PIPELINE_STEP_SECONDS` (1.5), `WORKER_POLL_SECONDS`, `EMBEDDED_WORKER`, `UPLOAD_DIR`, `MAX_UPLOAD_MB`,
`ASSISTANT_LLM_BASE_URL` (пусто — режим правил), `ASSISTANT_LLM_API_KEY`, `ASSISTANT_LLM_MODEL` (qwen2.5:7b), `ASSISTANT_LLM_TIMEOUT_S`, `ASSISTANT_RATE_PER_MINUTE`,
`CANCELLED_AUTOHIDE_DAYS` (30), `WEB_CONCURRENCY` (число процессов API в Docker, 1),
`STUDIO_MAX_CLIENTS` (200), `INTEGRATIONS_<СИСТЕМА>_URL` (свой адрес у системы), `SYNTHETIC_CLIENTS_DIR` (доп. файлы сценариев);
у имитатора — `SIM_STORE_PATH`.
