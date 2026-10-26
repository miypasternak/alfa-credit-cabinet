"""Метрики для Prometheus: GET /metrics на API (порт 8000, не через nginx).

Два вида метрик:
* счётчики процесса API — запросы и их время, вызовы языковой модели помощника и их время;
  при нескольких процессах API (WEB_CONCURRENCY > 1) каждый считает своё — для общей картины Prometheus
  собирает их со всех экземпляров;
* состояние конвейера из базы — считается при каждом запросе /metrics и не зависит от числа процессов:
  заявки по статусам, самая долгая ручная проверка, заявки с повторами к источникам, время до решения.
Персональных данных в метках нет: только статусы, коды систем, шаблоны маршрутов.
"""

import statistics
import time
from datetime import UTC, datetime, timedelta

from prometheus_client import CONTENT_TYPE_LATEST, CollectorRegistry, Counter, Gauge, Histogram, generate_latest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

REGISTRY = CollectorRegistry(auto_describe=True)

HTTP_REQUESTS = Counter("http_requests_total", "Запросы к API", ["method", "route", "status"], registry=REGISTRY)
HTTP_SECONDS = Histogram(
    "http_request_duration_seconds",
    "Время обработки запроса API",
    ["method", "route"],
    buckets=(0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5),
    registry=REGISTRY,
)
LLM_CALLS = Counter(
    "assistant_llm_calls_total",
    "Вызовы языковой модели помощника: result=ok или причина перехода в базовый режим",
    ["result"],
    registry=REGISTRY,
)
LLM_SECONDS = Histogram(
    "assistant_llm_seconds",
    "Время ответа языковой модели",
    buckets=(1, 2, 5, 10, 15, 20, 30, 45, 60),
    registry=REGISTRY,
)

APPLICATIONS = Gauge(
    "credit_applications", "Заявки по статусам (без черновиков и удалённых)", ["status"], registry=REGISTRY
)
MANUAL_REVIEW_OLDEST = Gauge(
    "credit_manual_review_oldest_seconds", "Сколько ждёт самая старая заявка у специалиста", registry=REGISTRY
)
SOURCE_RETRIES = Gauge(
    "credit_pipeline_source_retries",
    "Заявки на проверке, где внешняя система не ответила с первого раза",
    registry=REGISTRY,
)
DECISION_SECONDS = Gauge(
    "credit_decision_seconds",
    "Время от отправки заявки до первого решения за 24 часа (автомат или передача специалисту)",
    ["quantile"],
    registry=REGISTRY,
)
DECISION_COUNT = Gauge("credit_decisions_24h", "Решений по заявкам за 24 часа", registry=REGISTRY)

DECISION_STATUSES = ("APPROVED", "COUNTER_OFFER", "REJECTED", "MANUAL_REVIEW", "NEEDS_INFO")


def observe_request(method: str, route: str, status: int, started: float) -> None:
    HTTP_REQUESTS.labels(method, route, str(status)).inc()
    HTTP_SECONDS.labels(method, route).observe(time.perf_counter() - started)


def observe_llm(latency_ms: int, reason: str | None) -> None:
    LLM_CALLS.labels(reason or "ok").inc()
    if reason != "cooldown":  # в паузе предохранителя модель не вызывалась
        LLM_SECONDS.observe(latency_ms / 1000)


async def _collect_db(session: AsyncSession) -> None:
    from app.models import Application, ApplicationEvent  # поздний импорт: модели тянут всю схему

    APPLICATIONS.clear()
    rows = await session.execute(
        select(Application.status, func.count())
        .where(Application.status != "DRAFT", Application.archived_at.is_(None))
        .group_by(Application.status)
    )
    for status, n in rows:
        APPLICATIONS.labels(status).set(n)

    now = datetime.now(UTC)
    oldest = await session.scalar(select(func.min(Application.updated_at)).where(Application.status == "MANUAL_REVIEW"))
    if oldest is not None and oldest.tzinfo is None:
        oldest = oldest.replace(tzinfo=UTC)
    MANUAL_REVIEW_OLDEST.set((now - oldest).total_seconds() if oldest else 0)
    SOURCE_RETRIES.set(
        await session.scalar(
            select(func.count())
            .select_from(Application)
            .where(Application.status == "CHECKING", Application.attempts > 0)
        )
        or 0
    )

    first_decision = (
        select(ApplicationEvent.application_id, func.min(ApplicationEvent.at).label("at"))
        .where(ApplicationEvent.to_status.in_(DECISION_STATUSES), ApplicationEvent.at >= now - timedelta(days=1))
        .group_by(ApplicationEvent.application_id)
        .subquery()
    )
    pairs = await session.execute(
        select(Application.submitted_at, first_decision.c.at).join(
            first_decision, first_decision.c.application_id == Application.id
        )
    )
    secs = []
    for sub, dec in pairs:
        if sub is None or dec is None:
            continue
        sub = sub if sub.tzinfo else sub.replace(tzinfo=UTC)
        dec = dec if dec.tzinfo else dec.replace(tzinfo=UTC)
        secs.append(max(0.0, (dec - sub).total_seconds()))
    DECISION_COUNT.set(len(secs))
    cuts = statistics.quantiles(secs, n=100, method="inclusive") if len(secs) >= 2 else None
    for q in ("0.5", "0.95"):
        value = cuts[round(float(q) * 100) - 1] if cuts else (secs[0] if secs else 0)
        DECISION_SECONDS.labels(q).set(value)


async def render(session: AsyncSession) -> tuple[bytes, str]:
    await _collect_db(session)
    return generate_latest(REGISTRY), CONTENT_TYPE_LATEST
