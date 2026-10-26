# THIRD_PARTY_NOTICES

## Сторонние компоненты (фронтенд)
| Компонент | Лицензия | Назначение |
|---|---|---|
| React, React DOM | MIT | UI |
| React Router | MIT | маршрутизация |
| TanStack Query | MIT | серверное состояние, опрос |
| Tailwind CSS | MIT | стили |
| shadcn/ui (код компонентов) | MIT | UI-компоненты |
| Radix UI | MIT | доступные примитивы |
| lucide-react | ISC | иконки |
| Recharts | MIT | графики |
| Sonner | MIT | уведомления |
| Zod | MIT | валидация |
| date-fns | MIT | даты |
| class-variance-authority, clsx, tailwind-merge | Apache-2.0 / MIT / MIT | утилиты классов |
| MSW (Mock Service Worker) | MIT | мок-бэкенд в браузере |
| Vite, TypeScript, Vitest, oxlint | MIT / Apache-2.0 / MIT / MIT | сборка и проверка |
| Playwright (ставится только для сквозного теста, в поставку не входит) | Apache-2.0 | сквозной тест |
| Шрифты Inter, Manrope (Google Fonts) | SIL OFL 1.1 | типографика |
| nginx (Docker-образ) | BSD-2-Clause | раздача статики |

## Сторонние компоненты (бэкенд)
| Компонент | Лицензия | Назначение |
|---|---|---|
| FastAPI, Starlette | MIT / BSD-3-Clause | веб-фреймворк |
| Pydantic, pydantic-settings | MIT | схемы и конфигурация |
| SQLAlchemy, Alembic | MIT | ORM и миграции |
| asyncpg | Apache-2.0 | драйвер PostgreSQL |
| PyJWT | MIT | JWT |
| pwdlib, argon2-cffi | MIT | хэширование паролей (argon2id) |
| email-validator | Unlicense | проверка email |
| Uvicorn | BSD-3-Clause | ASGI-сервер |
| HTTPX | BSD-3-Clause | HTTP-клиент к внешним системам |
| python-multipart | Apache-2.0 | загрузка документов (multipart/form-data) |
| PyYAML | MIT | файлы сценариев синтетических клиентов (студия данных) |
| prometheus-client | Apache-2.0 | метрики `/metrics` |
| pytest, pytest-asyncio, aiosqlite, Ruff (dev) | MIT / Apache-2.0 / MIT / MIT | тесты и линтер |
| uv | MIT / Apache-2.0 | менеджер зависимостей |
| PostgreSQL (Docker-образ) | PostgreSQL License | СУБД |

## Инструменты CI (не входят в поставку)
| Инструмент | Лицензия | Назначение |
|---|---|---|
| pip-audit | Apache-2.0 | уязвимости Python-зависимостей |
| Trivy, trivy-action | Apache-2.0 | сканер уязвимостей, конфигурации и секретов; SBOM CycloneDX |
| Playwright, Chromium | Apache-2.0 / BSD-3-Clause | сквозной сценарий в браузере |

## Смоделированные интеграции
Все внешние источники заменены локальными моками с синтетическими данными (сервис `backend/mock_services`, в compose — `integrations`): ЕГРЮЛ/ЕГРИП, бюро кредитных историй,
сервис ФНС «Прозрачный бизнес», обороты по расчётному счёту, подписание (ПЭП), выдача средств, распознавание документов (OCR — без модели, подготовленные ответы).

## Данные
Все компании, люди, ИНН, обороты, кредитные истории и новости — синтетические. ИНН и ОГРН сгенерированы с корректными контрольными суммами; новых клиентов можно создать в студии данных (`docs/studio.md`).

## Модели
По умолчанию помощник работает в режиме правил. Необязательный режим LLM (профиль `llm` в docker-compose):

| Компонент | Лицензия | Назначение |
|---|---|---|
| Ollama (Docker-образ `ollama/ollama:0.40.7`) | MIT | локальный сервер модели с OpenAI-совместимым API |
| [Qwen2.5-1.5B-Instruct](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct) (`qwen2.5:1.5b` в Ollama), автор — Qwen Team, Alibaba Cloud | Apache-2.0 | формулировка ответов помощника, модель по умолчанию (процессор) |
| [Qwen2.5-7B-Instruct](https://huggingface.co/Qwen/Qwen2.5-7B-Instruct) (`qwen2.5:7b`) — вариант для видеокарты NVIDIA 6+ ГБ и Mac M1+ | Apache-2.0 | то же |

Модель подключается по OpenAI-совместимому API (`ASSISTANT_LLM_BASE_URL`, `ASSISTANT_LLM_API_KEY`, `ASSISTANT_LLM_MODEL`),
поэтому её можно заменить на другую модель с открытыми весами без изменения кода. Модель запускается внутри контура;
ФИО и название компании в неё не передаются.

**OCR.** Моделей распознавания документов в решении нет: распознавание смоделировано имитатором (`backend/mock_services`)
и возвращает подготовленные значения для синтетических документов. Закрытые OCR-сервисы не используются.
