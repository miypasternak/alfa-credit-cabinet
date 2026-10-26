# Контракт API v1 (для бэкенда на FastAPI)

**Статус:** весь контракт реализован в `backend/` (✅). Мок фронтенда (`src/mocks`) повторяет его для режима без сервера.

Типы — в `frontend/src/api/types.ts` (это и есть контракт; в Pydantic используйте `alias_generator=to_camel`).
Эталонная реализация — мок в `frontend/src/mocks/handlers.ts`: бэкенд должен вести себя так же.
Все пути — с префиксом `/api/v1`. Авторизация — `Authorization: Bearer <token>`.

## Ошибки

```json
{ "code": "validation_error", "message": "Человекочитаемый текст", "details": { "consentBki": "..." } }
```

| HTTP | code | Когда |
|---|---|---|
| 400 | idempotency_key_required | submit без заголовка `Idempotency-Key` |
| 401 | unauthorized / invalid_credentials | нет/неверный токен, неверный пароль |
| 403 | forbidden | роль не подходит (клиент → /bank) |
| 404 | not_found | нет объекта **или объект чужой** (не раскрываем существование — защита от IDOR) |
| 409 | invalid_transition / version_conflict | недопустимый переход статуса; аналитик решает по устаревшей версии |
| 422 | validation_error, invalid_inn, invalid_password, documents_missing… | ошибки ввода; `details` — поле → текст |
| 429 | too_many_attempts | вход заблокирован после 5 ошибок; заголовок `Retry-After` |
| 429 | too_many_requests | помощник: больше 20 вопросов в минуту (`Retry-After`) или 200 в сутки; счётчики в базе, общие для всех процессов API |
| 503 | source_unavailable | внешняя система недоступна после повторов; `details.system` — какая |

## Служебные адреса (без префикса `/api/v1`, через nginx не публикуются)

| Путь | Что |
|---|---|
| `/health` | процесс жив |
| `/ready` | есть связь с базой |
| `/metrics` | метрики Prometheus — список в `architecture.md`, «Наблюдаемость» |

## Эндпоинты

| Метод | Путь | Роль | Описание |
|---|---|---|---|
| POST | /auth/login | — | `{email,password}` → `Session` ✅ (429 `too_many_attempts` после 5 ошибок) |
| GET | /auth/me | любой | текущая сессия ✅ |
| POST | /auth/logout | любой | 204, отзыв всех токенов пользователя ✅ |
| GET | /products | — | каталог `Product[]` ✅ |
| POST | /products/recommend | — / client | `RecommendRequest` → `Recommendation` ✅ |
| GET | /companies/lookup?inn= | любой | данные ЕГРЮЛ/ЕГРИП по ИНН ✅ |
| GET | /companies/{id}/overview | client | счёт, обороты, предодобренный лимит, `cashForecast` — прогноз денег на счёте на 3 месяца (`status` ok / thin / gap / unknown, остатки по месяцам, резерв, нехватка, рекомендованный овердрафт, пояснение) ✅ (503 `source_unavailable`) |
| GET | /applications?companyId=&scope=&limit=&offset= | client | заявки компании без удалённых ✅ |
| GET | /applications/page?companyId=&scope=&limit=&offset= | client | страница + счётчики разделов ✅ |
| DELETE | /applications/{id} | client | удалить отменённую/закрытую заявку из списка ✅ |
| POST | /applications/delete-finished?companyId= | client | удалить все отменённые и закрытые ✅ |
| POST | /applications | client | создать черновик (предзаполнение из ЕГРЮЛ и оборотов) ✅ |
| GET / PATCH | /applications/{id} | client | заявка / автосохранение черновика (только DRAFT) ✅ |
| GET | /applications/{id}/events | client | журнал событий (аудит + таймлайн) ✅ |
| POST | /applications/{id}/submit | client | отправка; **Idempotency-Key** ✅ |
| POST | /applications/{id}/documents | client | multipart `code`, `file` (только NEEDS_INFO) ✅ |
| POST | /applications/{id}/provide-info | client | вернуть на проверку ✅ |
| POST | /applications/{id}/offer/accept | client | `{termMonths?}` — для контрпредложения сумма пересчитывается по сроку; принятые сумма и срок записываются в `amount` / `termMonths` заявки, запрос остаётся в `offer.requested*` ✅ |
| POST | /applications/{id}/offer/decline | client | отказаться ✅ |
| POST | /applications/{id}/sign | client | `{agree:true,password}` — симуляция ПЭП ✅ |
| POST | /applications/{id}/cancel | client | отмена ✅ |
| GET | /loans?companyId=, /loans/{id} | client | кредиты и график ✅ |
| GET | /feed?companyId= | client | персональная лента `FeedItem[]` ✅ |
| POST / DELETE | /feed/{id}/hide | client | скрыть / вернуть карточку ✅ (422 `not_hideable`) |
| GET | /feed/hidden?companyId= | client | скрытые карточки ✅ |
| GET | /notifications, POST /notifications/read-all | любой | уведомления внутри продукта ✅ |
| POST | /assistant/chat | client | `AssistantRequest` → `AssistantReply` (LLM или правила); вопрос и ответ сохраняются в переписке, история диалога берётся из неё (поле `history` в запросе устарело и игнорируется) ✅ (429 `too_many_requests`) |
| GET | /assistant/history?companyId= | client | сохранённая переписка: последние 50 сообщений за 30 дней + подсказки из последнего ответа ✅ |
| DELETE | /assistant/history?companyId= | client | «Новый диалог»: очистить переписку (204) ✅ |
| GET | /assistant/status | client, analyst | подключена ли модель, какая, последний вызов (без текстов вопросов) ✅ |
| POST | /assistant/status/check | client, analyst | короткий вопрос модели: связь и скорость ✅ |
| GET | /bank/queue?filter=manual\|active\|decided\|all | analyst | очередь ✅ |
| GET | /bank/applications/{id} | analyst | `AnalystView`: источники, скоринг, расхождения, сводка, `cashForecast`, `consents` — фиксация согласий (`given`, `recorded`, `version`, `acceptedAt`, `ip`) ✅ |
| POST | /bank/applications/{id}/decision | analyst | `AnalystDecisionRequest` (обязателен `version`). `approve` — ровно на условиях заявки: другие `amount` / `termMonths` → 422 `approve_terms_fixed`. `counter` — сумма или срок должны отличаться от запроса, иначе 422 `counter_same_as_request` ✅ |
| GET / POST | /bank/news, PATCH /bank/news/{id} | analyst | редакция ленты ✅ |
| GET | /demo/studio/catalog, /demo/studio/presets/{code}, /demo/studio/personas | — | студия данных: справочники и заготовки ✅ |
| POST | /demo/studio/preview | — | предпросмотр оценки и решения ✅ |
| GET / POST / PUT / DELETE | /demo/studio/clients[/{id}], GET …/{id}/export, POST /demo/studio/import | — | клиенты студии, импорт и экспорт ✅ (только демо-режим) |
| GET/PUT | /demo/settings, POST /demo/reset | — | только в демо-режиме ✅ |

## Где логика

| Логика | Бэкенд | Мок фронтенда (режим без сервера) |
|---|---|---|
| Скоринг `scorecard-v1.2` | `backend/app/domain/scoring.py` | `src/mocks/engine/scoring.ts` |
| Кредитная политика | `backend/app/domain/decision.py` | `src/mocks/engine/decision.ts` |
| Конвейер: start → egrul → transparent → turnover → bki → completeness → decide; disburse | `backend/app/services/pipeline.py` + `app/worker.py` | `src/mocks/pipeline.ts` |
| Лента | `backend/app/services/feed.py` | `src/mocks/feed.ts` |
| Помощник (правила + LLM) | `backend/app/services/assistant/` | `src/mocks/assistant.ts` (только правила) |

Исходы демо-персон зафиксированы тестами с обеих сторон (`backend/tests`, `src/mocks/engine/engine.test.ts`). Подробно — `docs/scoring.md`.

## Демо-персоны (пароль у всех `demo`)

| Email | Компания | Сценарий | Исход |
|---|---|---|---|
| coffee@demo.ru | ИП Смирнова, кофейня | оборотный 1,5 млн / 12 мес | APPROVED → подпись → ISSUED |
| vector@demo.ru | ООО «Вектор Логистик» | оборотный 8 млн / 12 мес | COUNTER_OFFER (выбор срока) |
| start@demo.ru | ООО «Старт Маркет», 5 мес. | линия 3 млн / 12 мес | NEEDS_INFO → документы → MANUAL_REVIEW |
| romashka@demo.ru | ООО «Ромашка», просрочка 95 дн. | оборотный 2 млн | REJECTED с советами |
| factory@demo.ru | ООО «СтанкоПром» + «СтанкоПром Сервис» | инвест. 25 млн / 60 мес, выручка 12 млн | MANUAL_REVIEW, расхождение +32% |
| analyst@demo.ru | банк | очередь ручной проверки | решения видны клиенту сразу |
