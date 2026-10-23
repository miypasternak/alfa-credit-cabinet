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
| Playwright (только e2e, dev) | Apache-2.0 | сквозной тест |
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
| pytest, pytest-asyncio, aiosqlite, Ruff (dev) | MIT / Apache-2.0 / MIT / MIT | тесты и линтер |
| uv | MIT / Apache-2.0 | менеджер зависимостей |
| PostgreSQL (Docker-образ) | PostgreSQL License | СУБД |

## Смоделированные интеграции
Все внешние источники заменены локальными моками с синтетическими данными (сервис `backend/mock_services`, в compose — `integrations`): ЕГРЮЛ/ЕГРИП, бюро кредитных историй,
сервис ФНС «Прозрачный бизнес», обороты по расчётному счёту, подписание (ПЭП), выдача средств, распознавание документов.

## Данные
Все компании, люди, ИНН, обороты, кредитные истории и новости — синтетические. ИНН сгенерированы с корректной контрольной суммой.

## Модели
По умолчанию помощник работает в режиме правил. Необязательный режим LLM (профиль `llm` в docker-compose):

| Компонент | Лицензия | Назначение |
|---|---|---|
| Ollama (Docker-образ `ollama/ollama`) | MIT | локальный запуск модели |
| Qwen2.5-7B-Instruct (`qwen2.5:7b`), для слабых машин Qwen2.5-1.5B-Instruct | Apache-2.0 | формулировка ответов помощника |

Модель запускается внутри контура, без обращения к внешним API; ФИО и название компании в неё не передаются.
