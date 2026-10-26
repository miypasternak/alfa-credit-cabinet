# Диаграмма состояний заявки

Переходы реализованы в FastAPI (`backend/app/services/applications.py`, `pipeline.py`, `bank.py`); тексты статусов для клиента —
`frontend/src/entities/application/statusMeta.ts`. Недопустимый переход — `409 invalid_transition`.

![Диаграмма состояний заявки](img/state-diagram.svg)

<details><summary>Исходник схемы (Mermaid) — правьте его и перерисуйте: <code>npx @mermaid-js/mermaid-cli -i … -o img/state-diagram.svg</code></summary>

```mermaid
stateDiagram-v2
    [*] --> DRAFT: клиент создаёт черновик
    DRAFT --> SUBMITTED: submit (Idempotency-Key)
    DRAFT --> CANCELLED: cancel
    SUBMITTED --> CHECKING: воркер
    CHECKING --> CHECKING: БКИ не отвечает — ретрай с backoff
    CHECKING --> NEEDS_INFO: не хватает данных
    CHECKING --> SCORING: проверки пройдены
    NEEDS_INFO --> SUBMITTED: provide-info (документы загружены)
    NEEDS_INFO --> CANCELLED: cancel
    SCORING --> APPROVED: авто
    SCORING --> COUNTER_OFFER: авто
    SCORING --> MANUAL_REVIEW: авто (грейд C / сумма > лимита автомата / бизнес < 1 года)
    SCORING --> REJECTED: стоп-фактор / грейд D
    MANUAL_REVIEW --> APPROVED: аналитик
    MANUAL_REVIEW --> COUNTER_OFFER: аналитик
    MANUAL_REVIEW --> NEEDS_INFO: аналитик запросил документы
    MANUAL_REVIEW --> REJECTED: аналитик
    APPROVED --> SIGNING: offer/accept
    COUNTER_OFFER --> SIGNING: offer/accept (клиент выбрал срок)
    APPROVED --> CLOSED: offer/decline
    COUNTER_OFFER --> CLOSED: offer/decline
    SIGNING --> DISBURSING: sign (ПЭП в кабинете)
    SIGNING --> CANCELLED: cancel
    DISBURSING --> ISSUED: мок выдачи
    REJECTED --> [*]
    ISSUED --> [*]
    CLOSED --> [*]
    CANCELLED --> [*]
```

</details>

Отменённую (`CANCELLED`) или закрытую (`CLOSED`) заявку клиент может удалить из своего списка — статус не меняется,
ставится `archived_at` (мягкое удаление, у банка заявка остаётся).

## Что видит клиент

14 внутренних статусов сведены в 5 этапов: **Заявка → Проверка → Решение → Подписание → Деньги**.
Для каждого статуса есть заголовок, объяснение простым языком, ожидаемое время и действие клиента (`STATUS_META`).

| Статус | Этап | Действие клиента | Опрос сервера |
|---|---|---|---|
| DRAFT | Заявка | продолжить заполнение | нет |
| SUBMITTED, CHECKING, SCORING | Проверка / Решение | — | каждые 1,2 с |
| NEEDS_INFO | Проверка | загрузить документы | нет |
| MANUAL_REVIEW | Решение | — | каждые 3 с |
| APPROVED, COUNTER_OFFER | Решение | принять / отказаться | нет |
| SIGNING | Подписание | подписать | нет |
| DISBURSING | Деньги | — | каждые 1,2 с |
| ISSUED, REJECTED, CLOSED, CANCELLED | финал | новая заявка | нет |
