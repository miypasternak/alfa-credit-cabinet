"""Кредитный конвейер: проверки по шагам → скоринг → решение; после подписи — выдача.

Каждый шаг идемпотентен и коротко держит заявку: состояние хранится в БД (`pipeline_stage`, `next_run_at`),
поэтому процесс переживает перезапуск, а несколько воркеров не обработают одну заявку дважды
(`SELECT … FOR UPDATE SKIP LOCKED`). Если источник недоступен — шаг повторяется с нарастающей паузой,
заявка не падает.
"""

import logging
import random
from dataclasses import asdict
from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.domain.decision import ProductSpec, client_reasons, decide
from app.domain.finance import build_schedule
from app.domain.scoring import MODEL_VERSION, TurnoverPoint, avg_inflow, score
from app.integrations.client import SYSTEM_NAMES, IntegrationError, SourcesClient
from app.integrations.models import Account, BkiLoan, BkiReport, Registry, TransparentBusiness
from app.models import Application, DemoSettings, Loan
from app.services.events import aware, fmt_money, push_event
from app.services.sources import CompanySources, age_months, scoring_input

log = logging.getLogger(__name__)

INITIAL_CHECKS = [
    {"code": "egrul", "label": "Данные компании в ЕГРЮЛ / ЕГРИП", "state": "pending"},
    {"code": "transparent", "label": "Риск-признаки («Прозрачный бизнес» ФНС)", "state": "pending"},
    {"code": "turnover", "label": "Обороты по расчётному счёту", "state": "pending"},
    {"code": "bki", "label": "Кредитная история (БКИ)", "state": "pending"},
    {"code": "completeness", "label": "Полнота данных", "state": "pending"},
    {"code": "scoring", "label": "Оценка и подбор условий", "state": "pending"},
]

YOUNG_BUSINESS_DOCS = [
    {
        "code": "financial_statements",
        "title": "Бухгалтерская отчётность за последний период",
        "why": "Бизнесу меньше года и истории оборотов мало — по отчётности оценим выручку и расходы.",
        "uploaded": False,
    },
    {
        "code": "bank_statement",
        "title": "Выписка по счетам в других банках за 6 месяцев",
        "why": "Покажет полные обороты, если часть выручки поступает не в Альфа-Банк.",
        "uploaded": False,
    },
]


# ------------------------------------------------------------------ настройки скорости


async def demo_settings(session: AsyncSession) -> DemoSettings:
    row = await session.get(DemoSettings, 1)
    if row is None:
        row = DemoSettings(id=1, speed=1, bki_down=False)
        session.add(row)
        await session.flush()
    return row


def step_delay(speed: int, k: float = 1.0) -> timedelta:
    return timedelta(seconds=get_settings().pipeline_step_seconds * k / max(1, speed))


# ------------------------------------------------------------------ снимок источников


def _snap_registry(r: Registry) -> dict:
    return {**asdict(r), "registered_at": r.registered_at.isoformat()}


def _snap_bki(b: BkiReport) -> dict:
    return {**asdict(b), "loans": [{**asdict(x), "opened_at": x.opened_at.isoformat()} for x in b.loans]}


def _snap_account(a: Account | None) -> dict | None:
    return None if a is None else {"balance": a.balance, "turnover": [asdict(t) for t in a.turnover]}


def sources_from_snapshot(s: dict[str, Any]) -> CompanySources:
    r = s["registry"]
    b = s["bki"]
    t = s["transparent"]
    a = s.get("account")
    return CompanySources(
        registry=Registry(**{**r, "registered_at": date.fromisoformat(r["registered_at"])}),
        bki=BkiReport(
            score=b["score"],
            inquiries_90d=b["inquiries_90d"],
            max_overdue_days=b["max_overdue_days"],
            loans=[BkiLoan(**{**x, "opened_at": date.fromisoformat(x["opened_at"])}) for x in b["loans"]],
        ),
        transparent=TransparentBusiness(**t),
        account=None if a is None else Account(a["balance"], [TurnoverPoint(**p) for p in a["turnover"]]),
    )


# ------------------------------------------------------------------ управление заявкой в конвейере


def _set_check(app: Application, code: str, state: str, note: str | None = None) -> None:
    checks = [dict(c) for c in app.checks]
    for c in checks:
        if c["code"] == code:
            c["state"] = state
            c["note"] = note
    app.checks = checks  # новый список — SQLAlchemy увидит изменение JSON


def start_pipeline(app: Application, now: datetime, speed: int) -> None:
    app.checks = [dict(c) for c in INITIAL_CHECKS]
    app.pipeline_stage = "start"
    app.next_run_at = now + step_delay(speed)
    app.attempts = 0
    app.processing_note = "Ставим заявку в очередь на проверку"


def schedule_disbursement(app: Application, now: datetime, speed: int) -> None:
    app.pipeline_stage = "disburse"
    app.next_run_at = now + step_delay(speed, 2.5)
    app.attempts = 0


def document_revenue(app: Application) -> float | None:
    vals = [
        d.revenue_monthly
        for d in app.documents
        if d.code in ("financial_statements", "bank_statement") and d.revenue_monthly
    ]
    return max(vals) if vals else None


def declared_revenue(app: Application) -> float:
    f = app.financials or {}
    return f.get("monthlyRevenue", 0) if f.get("monthlyRevenueSource") == "client" else 0


def run_scoring(app: Application, now: datetime):
    """Скоринг + политика по снимку источников. Возвращает (scoring_output, decision_output, scoring_json)."""
    src = sources_from_snapshot(app.sources)
    s = score(
        scoring_input(
            src, amount=app.amount, declared_revenue=declared_revenue(app), document_revenue=document_revenue(app)
        )
    )
    spec: ProductSpec = app.product.spec()
    d = decide(
        s,
        spec,
        amount=app.amount,
        term_months=app.term_months,
        age_months=age_months(src.registry.registered_at),
        bki_monthly_payments=src.bki.monthly_payments,
        now=now,
    )
    scoring_json = {
        "score": s.score,
        "grade": s.grade,
        "modelVersion": MODEL_VERSION,
        "factors": [
            {"code": f.code, "label": f.label, "value": f.value, "points": f.points, "source": f.source}
            for f in s.factors
        ],
        "stopFactors": s.stop_factors,
        "maxMonthlyPayment": round(d.max_monthly_payment),
        "limit": d.limit,
        "rate": d.rate,
    }
    return s, d, scoring_json


def decision_json(d, decided_by: str, at: datetime, analyst_comment: str | None = None) -> dict:
    out = {
        "outcome": d.outcome,
        "decidedBy": decided_by,
        "decidedAt": at.isoformat(),
        "explanation": d.explanation,
        "reasons": [{"kind": r.kind, "text": r.text} for r in d.reasons],
        "advice": list(d.advice),
    }
    if getattr(d, "alternative_product", None):
        out["alternativeProduct"] = d.alternative_product
    if analyst_comment:
        out["analystComment"] = analyst_comment
    return out


def offer_json(o) -> dict:
    return {
        "productCode": o.product_code,
        "productTitle": o.product_title,
        "kind": o.kind,
        "requestedAmount": o.requested_amount,
        "requestedTermMonths": o.requested_term_months,
        "amount": o.amount,
        "termMonths": o.term_months,
        "minTermMonths": o.min_term_months,
        "maxTermMonths": o.max_term_months,
        "maxMonthlyPayment": o.max_monthly_payment,
        "maxAmount": o.max_amount,
        "rate": o.rate,
        "monthlyPayment": o.monthly_payment,
        "expiresAt": o.expires_at.isoformat(),
    }


# ------------------------------------------------------------------ шаги


# Повторы при недоступности источника: экспоненциальная пауза с потолком и разбросом
RETRY_FIRST_S = 3.0  # пауза перед 2-й попыткой при обычной скорости
RETRY_MAX_S = 30.0  # потолок: дальше пытаемся раз в 30 с, пока источник не ответит
RETRY_JITTER = 0.2  # ±20%, чтобы при массовом сбое заявки не стучались одновременно
LONG_OUTAGE_AFTER = 10  # после 10-й попытки — без счётчика, «восстанавливаем соединение»


def retry_delay_s(n: int, speed: int, jitter: float = 1.0) -> float:
    """Пауза после n-й неудачной попытки: 3 → 6 → 12 → 24 → 30 → 30 … с (делится на скорость демо).

    Масштабируется вместе с PIPELINE_STEP_SECONDS (база 1,5 с), чтобы тесты и демо-ускорение работали одинаково.
    """
    scale = get_settings().pipeline_step_seconds / 1.5
    base = min(RETRY_FIRST_S * 2 ** (n - 1), RETRY_MAX_S)
    return base * scale * jitter / max(1, speed)


def _fmt_delay(sec: float) -> str:
    return f"{sec:.0f} с" if sec >= 10 else f"{sec:.1f} с".replace(".", ",")


async def _source_failure(
    session: AsyncSession, app: Application, stage: str, err: IntegrationError, at: datetime, speed: int
) -> None:
    """Источник недоступен: повторяем бесконечно с растущей паузой (потолок 30 с).

    В журнал — первые 3 попытки и одно событие, когда сбой затянулся (после 10-й); дальше без счётчика.
    """
    app.attempts += 1
    n = app.attempts
    code = {"egrul": "egrul", "transparent": "transparent", "turnover": "turnover", "bki": "bki"}[stage]
    delay = retry_delay_s(n, speed, random.uniform(1 - RETRY_JITTER, 1 + RETRY_JITTER))  # noqa: S311 — не криптография
    long_outage = n > LONG_OUTAGE_AFTER
    if stage == "bki":
        who, whom = "Бюро кредитных историй", "бюро"
        title = f"БКИ не отвечает — повторная попытка {n}"
    else:
        name = SYSTEM_NAMES.get(err.system, err.system)
        who, whom = f"Источник «{name}»", "источником"
        title = f"{name[0].upper()}{name[1:]}: нет ответа — повторная попытка {n}"
    if long_outage:
        _set_check(
            app, code, "retrying", f"пытаемся восстановить соединение с {whom} — проверка продолжится автоматически"
        )
        app.processing_note = (
            f"{who} не отвечает дольше обычного. Заявка не потеряется — мы продолжаем попытки "
            "и сразу продолжим проверку, когда он ответит."
            if stage != "bki"
            else "Бюро кредитных историй не отвечает дольше обычного. Заявка не потеряется — мы продолжаем попытки "
            "и сразу продолжим проверку, когда бюро ответит."
        )
    else:
        target = "бюро не отвечает" if stage == "bki" else "источник не отвечает"
        _set_check(app, code, "retrying", f"{target} — повторим автоматически (попытка {n})")
        app.processing_note = f"{who} временно не отвечает. Заявка не потеряется — повторяем запрос автоматически."
    if n <= 3:
        push_event(
            session,
            app,
            actor="system",
            title=title,
            description=f"Нет ответа. Следующая попытка через {_fmt_delay(delay)}.",
            tone="action",
            notify=n == 1,
            at=at,
        )
    elif n == LONG_OUTAGE_AFTER + 1:
        push_event(
            session,
            app,
            actor="system",
            title=f"{'Бюро' if stage == 'bki' else who} не отвечает дольше обычного — продолжаем попытки",
            description="Проверка продолжится автоматически, как только источник ответит. Ничего делать не нужно.",
            tone="action",
            notify=True,
            at=at,
        )
    app.next_run_at = max(at, datetime.now(UTC)) + timedelta(seconds=delay)


async def run_step(session: AsyncSession, sources: SourcesClient, app: Application, at: datetime, speed: int) -> bool:
    """Выполняет один шаг. Возвращает False, если делать нечего."""
    inn = app.company.inn
    stage = app.pipeline_stage

    def nxt(st: str, k: float = 1.0) -> None:
        app.pipeline_stage = st
        app.next_run_at = at + step_delay(speed, k)

    if stage == "start":
        app.status = "CHECKING"
        if app.sources_fetched:
            # повторная проверка после дозагрузки документов: источники уже получены — не запрашиваем снова
            for code in ("egrul", "transparent", "turnover", "bki"):
                _set_check(app, code, "done", "данные уже получены")
            _set_check(app, "completeness", "running")
            app.processing_note = "Изучаем загруженные документы"
            push_event(
                session,
                app,
                actor="system",
                title="Проверка продолжена",
                description="Получили документы. Данные из ЕГРЮЛ и БКИ уже есть — повторно не запрашиваем.",
                to_status="CHECKING",
                tone="progress",
                at=at,
            )
            nxt("completeness", 1.5)
        else:
            app.sources = {}
            _set_check(app, "egrul", "running")
            app.processing_note = "Запрашиваем данные компании в ЕГРЮЛ"
            push_event(
                session,
                app,
                actor="system",
                title="Начали проверку",
                from_status="SUBMITTED",
                to_status="CHECKING",
                tone="progress",
                at=at,
            )
            nxt("egrul")
        return True

    try:
        if stage == "egrul":
            reg = await sources.registry(inn, fresh=True)
            app.sources = {**(app.sources or {}), "registry": _snap_registry(reg), "fetchedAt": at.isoformat()}
            _set_check(
                app,
                "egrul",
                "done",
                "компания действующая, данные совпадают"
                if reg.status == "active"
                else "компания в процессе ликвидации",
            )
            _set_check(app, "transparent", "running")
            app.processing_note = "Проверяем риск-признаки в сервисе «Прозрачный бизнес»"
            push_event(
                session,
                app,
                actor="system",
                title="Данные компании подтверждены",
                description=f"ЕГРЮЛ: {reg.name}, ОГРН {reg.ogrn}",
                tone="success",
                at=at,
            )
            app.attempts = 0
            nxt("transparent")
            return True

        if stage == "transparent":
            t = await sources.transparent(inn, fresh=True)
            app.sources = {**app.sources, "transparent": asdict(t)}
            risks = [
                x
                for x in (
                    "массовый адрес" if t.mass_address else "",
                    "налоговая задолженность" if t.tax_arrears > 0 else "",
                )
                if x
            ]
            _set_check(app, "transparent", "done", f"найдено: {', '.join(risks)}" if risks else "риск-признаков нет")
            _set_check(app, "turnover", "running")
            app.processing_note = "Анализируем обороты по расчётному счёту"
            app.attempts = 0
            nxt("turnover")
            return True

        if stage == "turnover":
            acc = await sources.account(inn, fresh=True)
            app.sources = {**app.sources, "account": _snap_account(acc)}
            note = f"в среднем {fmt_money(avg_inflow(acc.turnover))} в месяц" if acc else "счёта в банке нет"
            _set_check(app, "turnover", "done", note)
            _set_check(app, "bki", "running")
            app.processing_note = "Запрашиваем кредитную историю в бюро"
            app.attempts = 0
            nxt("bki")
            return True

        if stage == "bki":
            settings = await demo_settings(session)
            if settings.bki_down:  # демо-переключатель дублирует сбой и на стороне имитатора
                raise IntegrationError("bki", "HTTP 503")
            b = await sources.bki(inn, fresh=True)
            app.sources = {**app.sources, "bki": _snap_bki(b)}
            title = (
                "БКИ снова доступно — кредитная история получена" if app.attempts > 0 else "Кредитная история получена"
            )
            push_event(session, app, actor="system", title=title, tone="success", at=at)
            _set_check(app, "bki", "done", f"{len(b.loans)} действующ. кредит(а)" if b.loans else "кредитов нет")
            _set_check(app, "completeness", "running")
            app.sources_fetched = True
            app.processing_note = "Проверяем, хватает ли данных для решения"
            app.attempts = 0
            nxt("completeness")
            return True
    except IntegrationError as e:
        await _source_failure(session, app, stage, e, at, speed)
        return True

    if stage == "completeness":
        src = sources_from_snapshot(app.sources)
        if age_months(src.registry.registered_at) < 12 and not app.docs_provided:
            app.status = "NEEDS_INFO"
            app.required_documents = [dict(d) for d in YOUNG_BUSINESS_DOCS]
            app.processing_note = None
            _set_check(app, "completeness", "failed", "нужны документы")
            app.decision = {
                "outcome": "NEEDS_INFO",
                "decidedBy": "auto",
                "decidedAt": at.isoformat(),
                "reasons": [],
                "advice": [],
                "explanation": "Компании меньше года, поэтому одних оборотов по счёту недостаточно для решения. "
                "Пожалуйста, загрузите документы — это займёт пару минут.",
            }
            push_event(
                session,
                app,
                actor="system",
                title="Нужны документы",
                description="; ".join(d["title"] for d in YOUNG_BUSINESS_DOCS),
                from_status="CHECKING",
                to_status="NEEDS_INFO",
                tone="action",
                notify=True,
                at=at,
            )
            app.pipeline_stage = "idle"
            app.next_run_at = None
            return True
        _set_check(app, "completeness", "done", "данных достаточно")
        _set_check(app, "scoring", "running")
        app.status = "SCORING"
        app.processing_note = "Оцениваем параметры и подбираем условия"
        push_event(
            session,
            app,
            actor="system",
            title="Проверки пройдены, готовим решение",
            from_status="CHECKING",
            to_status="SCORING",
            tone="progress",
            at=at,
        )
        nxt("decide", 1.5)
        return True

    if stage == "decide":
        _, d, scoring_json = run_scoring(app, at)
        app.scoring = scoring_json
        app.decision = decision_json(d.decision, "auto", at)
        app.offer = offer_json(d.offer) if d.offer else None
        app.status = d.status
        app.processing_note = None
        app.pipeline_stage = "idle"
        app.next_run_at = None
        _set_check(app, "scoring", "done")
        titles = {
            "APPROVED": "Финансирование одобрено",
            "COUNTER_OFFER": "Готово предложение на других условиях",
            "MANUAL_REVIEW": "Заявка передана кредитному специалисту",
            "REJECTED": "Принято решение по заявке",
        }
        tones = {"APPROVED": "success", "COUNTER_OFFER": "action", "MANUAL_REVIEW": "progress", "REJECTED": "negative"}
        push_event(
            session,
            app,
            actor="system",
            title=titles[d.status],
            description=d.decision.explanation,
            from_status="SCORING",
            to_status=d.status,
            tone=tones[d.status],
            notify=True,
            at=at,
        )
        return True

    if stage == "disburse":
        o = app.offer
        try:
            try:
                await sources.credit_account(inn, o["amount"], reference=f"loan-{app.id}")
            except IntegrationError as e:
                if e.reason != "HTTP 404":
                    raise
                # У клиента нет расчётного счёта в банке — открываем его и зачисляем (повтор безопасен)
                await sources.open_account(inn)
                push_event(
                    session,
                    app,
                    actor="system",
                    title="Открыт расчётный счёт для зачисления кредита",
                    description="У компании не было счёта в банке — он открыт автоматически.",
                    tone="neutral",
                    at=at,
                )
                await sources.credit_account(inn, o["amount"], reference=f"loan-{app.id}")
        except IntegrationError as e:
            app.attempts += 1
            app.processing_note = "Банковская система временно недоступна — зачисление повторится автоматически."
            if app.attempts == 1:
                push_event(
                    session,
                    app,
                    actor="system",
                    title="Зачисление задерживается",
                    description=str(e),
                    tone="action",
                    at=at,
                )
            app.next_run_at = max(at, datetime.now(UTC)) + step_delay(speed, min(4, 1 + app.attempts))
            return True
        signed_at = aware(datetime.fromisoformat(app.signature["signedAt"]))
        loan = Loan(
            application_id=app.id,
            company_id=app.company_id,
            contract_number=f"КД-{at.year}-{app.number * 7:06d}",
            product_code=o["productCode"],
            product_title=o["productTitle"],
            amount=o["amount"],
            term_months=o["termMonths"],
            rate=o["rate"],
            monthly_payment=o["monthlyPayment"],
            signed_at=signed_at,
            issued_at=at,
            signature_id=app.signature["id"],
            document_hash=app.signature["hash"],
            schedule=build_schedule(o["amount"], o["termMonths"], o["rate"], at),
        )
        session.add(loan)
        app.status = "ISSUED"
        app.processing_note = None
        app.pipeline_stage = "idle"
        app.next_run_at = None
        await session.flush()
        push_event(
            session,
            app,
            actor="system",
            title="Деньги зачислены на расчётный счёт",
            description=f"{fmt_money(o['amount'])} · договор {loan.contract_number}",
            from_status="DISBURSING",
            to_status="ISSUED",
            tone="success",
            notify=True,
            at=at,
        )
        return True

    return False


async def run_due(session: AsyncSession, sources: SourcesClient, now: datetime | None = None, limit: int = 20) -> int:
    """Обрабатывает заявки, у которых подошло время шага. Возвращает число выполненных шагов."""
    now = now or datetime.now(UTC)
    q = (
        select(Application)
        .where(Application.pipeline_stage != "idle", Application.next_run_at <= now)
        .order_by(Application.next_run_at)
        .limit(limit)
    )
    if session.bind.dialect.name == "postgresql":
        q = q.with_for_update(skip_locked=True, of=Application)  # несколько воркеров не возьмут одну заявку
    apps = list((await session.scalars(q)).unique())
    speed = (await demo_settings(session)).speed
    done = 0
    for app in apps:
        guard = 0
        # «догоняем» заявку до текущего момента: события получают время по расписанию
        while app.pipeline_stage != "idle" and app.next_run_at and aware(app.next_run_at) <= now and guard < 40:
            guard += 1
            at = aware(app.next_run_at)
            try:
                if not await run_step(session, sources, app, at, speed):
                    break
            except Exception:
                log.exception(f"pipeline_step_failed app={app.id} stage={app.pipeline_stage}")
                app.next_run_at = now + step_delay(speed, 4)
                break
            app.version += 1
            done += 1
            if "retrying" in {c.get("state") for c in app.checks} and app.pipeline_stage in (
                "egrul",
                "transparent",
                "turnover",
                "bki",
            ):
                break  # не крутим ретраи пачкой
    await session.commit()
    return done


__all__ = [
    "INITIAL_CHECKS",
    "client_reasons",
    "decision_json",
    "demo_settings",
    "offer_json",
    "run_due",
    "run_scoring",
    "schedule_disbursement",
    "sources_from_snapshot",
    "start_pipeline",
    "step_delay",
]
