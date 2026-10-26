# Модель данных

PostgreSQL 16, схема создаётся миграциями Alembic (`backend/alembic/versions`, 0001–0011). Модели SQLAlchemy — `backend/app/models`.
Все данные синтетические. Деньги хранятся в рублях целыми числами, ставки — в процентах годовых.

![Модель данных](img/data-model.svg)

<details><summary>Исходник схемы (Mermaid) — правьте его и перерисуйте: <code>npx @mermaid-js/mermaid-cli -i … -o img/data-model.svg</code></summary>

```mermaid
erDiagram
    users ||--o{ company_members : "представляет"
    companies ||--o{ company_members : ""
    users ||--o{ auth_events : "журнал входов"
    companies ||--o{ applications : "подаёт"
    products ||--o{ applications : "продукт"
    users ||--o{ applications : "created_by"
    applications ||--o{ application_events : "журнал"
    applications ||--o{ documents : "документы"
    applications ||--o| loans : "выдача"
    companies ||--o{ loans : ""
    users ||--o| notification_reads : "прочитано до"
    users ||--o{ feed_hidden : "скрытые карточки"
    companies ||--o| synthetic_clients : "создана в студии"
    users ||--o{ assistant_messages : "переписка с помощником"
    companies ||--o{ assistant_messages : ""
    rate_counters {
        string key PK "вид окна + пользователь"
        datetime window_start PK
        int count
    }
```

</details>

## Таблицы

| Таблица | Назначение | Ключевые поля |
|---|---|---|
| `users` | Пользователи (клиенты и аналитики). Регистрации нет — клиенты банка заведены заранее | `email` (уникальный), `password_hash` (argon2id), `role` (client / analyst), `failed_login_attempts`, `locked_until`, `token_version` (отзыв всех сессий) |
| `companies` | Компании-клиенты банка | `inn` (уникальный, с проверкой контрольной суммы), `ogrn`, `legal_form` (ООО / ИП / АО), `okved`, `segment` (micro / small / medium), `region`, `source` (demo — персона, studio — создана в студии) |
| `company_members` | Кто какую компанию представляет (один человек — несколько компаний) | `user_id`, `company_id`, `position` |
| `auth_events` | Аудит входов и выходов | `event` (login_success, login_failed, locked, logout), `ip`, `user_agent` |
| `products` | Справочник кредитных продуктов | `code`, лимиты суммы и срока, `rate_from` (ставка «от», выше ключевой), `auto_decision_limit` (до этой суммы решает автомат), `purposes` |
| `applications` | Заявка — центральная сущность | см. ниже |
| `application_events` | Журнал заявки: аудит, таймлайн, источник уведомлений | `actor` (client / system / analyst), `from_status` → `to_status`, `notify` (показывать как уведомление) |
| `documents` | Загруженные клиентом файлы | `code` (тип), `sha256`, `storage_path` (файл на диске, том `uploads`), `extracted` (распознанные поля), `revenue_monthly` |
| `loans` | Выданный кредит | `contract_number`, `amount`, `rate`, `monthly_payment`, `schedule` (график JSON), `signature_id`, `document_hash` |
| `notification_reads` | До какого момента пользователь прочитал уведомления | `read_at` |
| `demo_settings` | Демо-режим (одна строка) | `speed`, `bki_down` |
| `feed_news` | Материалы ленты с таргетингом | `category`, `okved` / `segments` / `regions` / `products` / `purposes` (пусто — для всех), `is_active` |
| `feed_hidden` | Скрытые пользователем карточки ленты | `user_id`, `item_id` |
| `assistant_messages` | Переписка клиента с помощником — одна на пару «пользователь + компания», не больше 50 сообщений и не старше 30 дней | `role` (user / assistant), `content`, `mode` (llm / rules), `fallback_reason`, `recommendation` (карточка продукта), `suggestions`, `application_id` |
| `rate_counters` | Лимиты помощника: счётчик вопросов в окне (минута, сутки) — общий для всех процессов API | `key` (вид окна + пользователь), `window_start`, `count` |
| `synthetic_clients` | Клиенты, созданные в студии данных | `company_id`, `user_id`, `inn`, `spec` (исходная спецификация для изменения и экспорта) |

## Заявка (`applications`)

| Группа | Поля | Зачем |
|---|---|---|
| Параметры | `product_code`, `amount`, `term_months`, `purpose`, `purpose_text` | что и на сколько нужно; после принятия условий — принятые сумма и срок (исходный запрос — в `offer.requestedAmount` / `requestedTermMonths`) |
| Анкета (снимки JSON) | `company_data`, `company_confirmed`, `financials`, `contact`, `consent_bki`, `consent_personal_data`, `consent_record` (редакция текста, время, IP при отправке) | данные заполнены из ЕГРЮЛ и оборотов, клиент только подтверждает |
| Статус | `status` (14 значений, CHECK), `version` | `version` — оптимистическая блокировка: решение по устаревшей версии отклоняется (409) |
| Отправка | `submitted_at`, `idempotency_key` (уникальный) | повторная отправка с тем же ключом не создаёт дубль |
| Конвейер | `pipeline_stage`, `next_run_at`, `attempts`, `sources_fetched`, `docs_provided` | состояние фонового процесса хранится в БД — переживает перезапуск; индекс `(pipeline_stage, next_run_at)` |
| Результаты | `checks`, `sources` (снимок источников), `scoring`, `decision`, `offer`, `required_documents`, `signature` | `scoring` и `sources` — внутренние, клиенту не отдаются |
| Удаление клиентом | `archived_at` | мягкое удаление отменённой/закрытой заявки из списка клиента; у банка остаётся с записью в журнале |

Почему часть данных — JSON: анкета, решение и предложение — это снимок на момент события, он не должен меняться
задним числом при изменении справочников; для аналитики их структура зафиксирована в `docs/api-contract.md`.

## Хранение и защита

* Пароли — только хэш argon2id. Токены — JWT с `token_version`: выход завершает все сессии пользователя.
* В журналах приложения email и ИНН маскируются (`c***@demo.ru`, `77******63`).
* Файлы документов — на диске в томе `uploads`, в БД — путь и SHA-256.
* Удаление заявки клиентом мягкое: банк обязан хранить историю обращений, поэтому запись и журнал остаются.
* Переписка с помощником хранится у банка (не в браузере): аналитику не показывается, в журналы приложения тексты
  вопросов не пишутся, старше 30 дней удаляется автоматически; клиент очищает её кнопкой «Новый диалог».
