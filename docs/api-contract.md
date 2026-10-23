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
| 503 | source_unavailable | внешняя система недоступна после повторов; `details.system` — какая |

## Эндпоинты

| Метод | Путь | Роль | Описание |
|---|---|---|---|
| POST | /auth/login | — | `{email,password}` → `Session` ✅ (429 `too_many_attempts` после 5 ошибок) |
| GET | /auth/me | любой | текущая сессия ✅ |
| POST | /auth/logout | любой | 204, отзыв всех токенов пользователя ✅ |
| GET | /products | — | каталог `Product[]` ✅ |
| POST | /products/recommend | — / client | `RecommendRequest` → `Recommendation` ✅ |
| GET | /companies/lookup?inn= | любой | данные ЕГРЮЛ/ЕГРИП по ИНН ✅ |
| GET | /companies/{id}/overview | client | счёт, обороты, предодобренный лимит ✅ (503 `source_unavailable`) |
| GET | /applications?companyId= | client | заявки компании ✅ |
| POST | /applications | client | создать черновик (предзаполнение из ЕГРЮЛ и оборотов) ✅ |
| GET / PATCH | /applications/{id} | client | заявка / автосохранение черновика (только DRAFT) ✅ |
| GET | /applications/{id}/events | client | журнал событий (аудит + таймлайн) ✅ |
| POST | /applications/{id}/submit | client | отправка; **Idempotency-Key** ✅ |
| POST | /applications/{id}/documents | client | multipart `code`, `file` (только NEEDS_INFO) ✅ |
| POST | /applications/{id}/provide-info | client | вернуть на проверку ✅ |
| POST | /applications/{id}/offer/accept | client | `{termMonths?}` — для контрпредложения сумма пересчитывается по сроку ✅ |
| POST | /applications/{id}/offer/decline | client | отказаться ✅ |
| POST | /applications/{id}/sign | client | `{agree:true,password}` — симуляция ПЭП ✅ |
| POST | /applications/{id}/cancel | client | отмена ✅ |
| GET | /loans?companyId=, /loans/{id} | client | кредиты и график ✅ |
| GET | /feed?companyId= | client | персональная лента `FeedItem[]` ✅ |
| POST | /feed/{id}/hide | client | скрыть карточку ✅ |
| GET | /notifications, POST /notifications/read-all | любой | уведомления внутри продукта ✅ |
| POST | /assistant/chat | client | `AssistantRequest` → `AssistantReply` (LLM или правила) ✅ (429 `too_many_requests`) |
| GET | /bank/queue?filter=manual\|active\|decided\|all | analyst | очередь ✅ |
| GET | /bank/applications/{id} | analyst | `AnalystView`: источники, скоринг, расхождения, сводка ✅ |
| POST | /bank/applications/{id}/decision | analyst | `AnalystDecisionRequest` (обязателен `version`) ✅ |
| GET / POST | /bank/news, PATCH /bank/news/{id} | analyst | редакция ленты ✅ |
| GET/PUT | /demo/settings, POST /demo/reset | — | только в демо-режиме ✅ |

## Логика, которую нужно перенести 1:1

- `src/mocks/engine/scoring.ts` — скоркарта `scorecard-v1.2` (база 600, факторы, грейды A ≥ 720, B ≥ 640, C ≥ 560).
- `src/mocks/engine/decision.ts` — кредитная политика: стоп-факторы → ручная проверка → одобрение → контрпредложение.
  Безопасный платёж = 40% выручки − текущие платежи; лимит = аннуитетная сумма под этот платёж.
- `src/mocks/pipeline.ts` — шаги воркера: egrul → transparent → turnover → bki (ретраи) → completeness → decide; disburse.
- `src/mocks/feed.ts` — ранжирование ленты; `src/mocks/assistant.ts` — режим «правила» для помощника.
- Тесты `src/mocks/engine/engine.test.ts` фиксируют ожидаемые исходы демо-персон — перенесите их в pytest.

## Демо-персоны (пароль у всех `demo`)

| Email | Компания | Сценарий | Исход |
|---|---|---|---|
| coffee@demo.ru | ИП Смирнова, кофейня | оборотный 1,5 млн / 12 мес | APPROVED → подпись → ISSUED |
| vector@demo.ru | ООО «Вектор Логистик» | оборотный 8 млн / 12 мес | COUNTER_OFFER (выбор срока) |
| start@demo.ru | ООО «Старт Маркет», 5 мес. | линия 3 млн / 12 мес | NEEDS_INFO → документы → MANUAL_REVIEW |
| romashka@demo.ru | ООО «Ромашка», просрочка 95 дн. | оборотный 2 млн | REJECTED с советами |
| factory@demo.ru | ООО «СтанкоПром» + «СтанкоПром Сервис» | инвест. 25 млн / 60 мес, выручка 12 млн | MANUAL_REVIEW, расхождение +32% |
| analyst@demo.ru | банк | очередь ручной проверки | решения видны клиенту сразу |
