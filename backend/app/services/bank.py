"""Рабочее место кредитного аналитика: очередь, карточка заявки, решение."""

import uuid
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.domain.decision import client_reasons, make_offer, rate_for
from app.domain.finance import clamp, monthly_payment
from app.domain.scoring import avg_inflow
from app.models import Application, ApplicationEvent, User
from app.schemas.bank import AnalystDecisionIn, AnalystViewOut, ConsentRecordOut, QueueItemOut
from app.services.applications import assert_status, events, to_out
from app.services.companies import cash_forecast_out, overdraft_limits
from app.services.events import aware, fmt_money, now_utc, push_event
from app.services.pipeline import INITIAL_CHECKS, offer_json, run_scoring, sources_from_snapshot
from app.services.sources import age_months

DOC_TITLES = {
    "financial_statements": (
        "Бухгалтерская отчётность за последний период",
        "Нужна, чтобы подтвердить выручку и прибыль.",
    ),
    "bank_statement": (
        "Выписка по счетам в других банках за 6 месяцев",
        "Покажет обороты, которые идут не через Альфа-Банк.",
    ),
    "lease_contract": ("Договор аренды помещения", "Подтвердит место ведения бизнеса."),
    "equipment_invoice": ("Счёт или спецификация на оборудование", "Нужен, чтобы оценить предмет залога."),
}
FILTERS = {
    "manual": ("MANUAL_REVIEW",),
    "active": ("SUBMITTED", "CHECKING", "SCORING", "NEEDS_INFO", "MANUAL_REVIEW", "SIGNING", "DISBURSING"),
    "decided": ("APPROVED", "COUNTER_OFFER", "REJECTED", "ISSUED", "CLOSED", "CANCELLED"),
}


EMPTY_BKI = {"score": 0, "inquiries_90d": 0, "max_overdue_days": 0, "loans": []}


def snapshot(app: Application):
    """Снимок источников, даже если проверка ещё идёт (например, БКИ не ответило). None — данных ещё нет."""
    if not app.sources or "registry" not in app.sources or "transparent" not in app.sources:
        return None
    return sources_from_snapshot({**app.sources, "bki": app.sources.get("bki") or EMPTY_BKI})


def discrepancies(app: Application) -> list[dict]:
    if not app.sources or "account" not in app.sources or not app.financials:
        return []
    out: list[dict] = []
    src = snapshot(app)
    bank = avg_inflow(src.account.turnover) if src and src.account else 0
    declared = app.financials.get("monthlyRevenue", 0)
    if bank > 0:
        d = (declared - bank) / bank
        if abs(d) > 0.1:
            out.append(
                {
                    "field": "monthlyRevenue",
                    "label": "Выручка в месяц",
                    "declared": fmt_money(declared),
                    "actual": f"{fmt_money(bank)} (обороты в банке)",
                    "deltaPct": round(d * 100),
                    "severity": "high" if abs(d) > 0.2 else "low",
                }
            )
    bki = app.sources.get("bki")
    if bki is not None:
        pay = sum(x["monthly_payment"] for x in bki["loans"])
        declared_pay = app.financials.get("currentDebtPayment", 0)
        if abs(declared_pay - pay) > max(50_000, pay * 0.15):
            out.append(
                {
                    "field": "currentDebtPayment",
                    "label": "Платежи по кредитам",
                    "declared": fmt_money(declared_pay),
                    "actual": f"{fmt_money(pay)} (БКИ)",
                    "deltaPct": round((declared_pay - pay) / pay * 100) if pay else 100,
                    "severity": "high",
                }
            )
    return out


def ai_summary(app: Application, disc: list[dict]) -> list[str]:
    """Сводка для специалиста по правилам. Позже её может формулировать LLM — факты те же."""
    out: list[str] = []
    s = app.scoring
    if s:
        out.append(
            f"Скоринг {s['score']} (грейд {s['grade']}). Безопасный платёж до {fmt_money(s['maxMonthlyPayment'])}/мес., "
            f"расчётный лимит на {app.term_months} мес. — {fmt_money(s['limit'])}."
        )
    if (src := snapshot(app)) is not None:
        line = f"{src.registry.okved_name.lower()}, {age_months(src.registry.registered_at) // 12} г. на рынке, {src.transparent.employees} сотрудников."
        out.append(line[0].upper() + line[1:])
        for d in disc:
            ask = (
                "Уточнить, через какие счета идёт остальная выручка."
                if d["field"] == "monthlyRevenue"
                else "Клиент указал не все обязательства — опираться на данные БКИ."
            )
            out.append(
                f"⚠ {d['label']}: заявлено {d['declared']}, по данным — {d['actual']} ({'+' if d['deltaPct'] > 0 else ''}{d['deltaPct']}%). {ask}"
            )
        if src.bki.max_overdue_days > 0:
            out.append(f"⚠ Просрочка в БКИ до {src.bki.max_overdue_days} дн.")
        if src.bki.inquiries_90d >= 3:
            out.append(
                f"Запросов в БКИ за 90 дней: {src.bki.inquiries_90d} — клиент ищет финансирование в нескольких банках."
            )
    if app.documents:
        out.append(f"Загружено документов: {len(app.documents)}. Распознанная выручка учтена в оценке.")
    if s:
        out.append(
            "Рекомендация модели: можно одобрить в запрошенных параметрах."
            if s["limit"] >= app.amount
            else f"Рекомендация модели: одобрить не более {fmt_money(s['limit'])} или увеличить срок."
        )
    return out


async def _get(session: AsyncSession, app_id: uuid.UUID, lock: bool = False) -> Application:
    q = select(Application).where(Application.id == app_id)
    if lock and session.bind.dialect.name == "postgresql":
        q = q.with_for_update(of=Application)
    app = (await session.scalars(q)).unique().one_or_none()
    if app is None or app.status == "DRAFT":  # черновики банку не видны
        raise ApiError(404, "not_found", "Заявка не найдена.")
    return app


async def queue(session: AsyncSession, flt: str) -> list[QueueItemOut]:
    q = select(Application).where(Application.status != "DRAFT")
    if flt in FILTERS:
        q = q.where(Application.status.in_(FILTERS[flt]))
    apps = (await session.scalars(q)).unique().all()
    now = datetime.now(UTC)
    items: list[QueueItemOut] = []
    for a in apps:
        since = await session.scalar(
            select(ApplicationEvent.at)
            .where(ApplicationEvent.application_id == a.id, ApplicationEvent.to_status == a.status)
            .order_by(ApplicationEvent.id.desc())
            .limit(1)
        )
        flags: list[str] = []
        if discrepancies(a):
            flags.append("Расхождение данных")
        if a.sources and a.sources.get("bki") and a.sources["bki"]["max_overdue_days"] > 0:
            flags.append(f"Просрочка {a.sources['bki']['max_overdue_days']} дн.")
        if a.company_data and age_months(datetime.fromisoformat(a.company_data["registeredAt"]).date()) < 12:
            flags.append("Бизнес < 1 года")
        if a.amount > a.product.auto_decision_limit:
            flags.append("Выше лимита автомата")
        if a.documents:
            flags.append(f"Документы: {len(a.documents)}")
        ref = aware(since) or aware(a.updated_at)
        items.append(
            QueueItemOut(
                id=a.id,
                number=str(a.number),
                company_name=a.company.name,
                inn=a.company.inn,
                product_title=a.product.title,
                amount=a.amount,
                term_months=a.term_months,
                status=a.status,
                submitted_at=aware(a.submitted_at),
                updated_at=aware(a.updated_at),
                waiting_minutes=max(0, int((now - ref).total_seconds() // 60)),
                grade=a.scoring["grade"] if a.scoring else None,
                score=a.scoring["score"] if a.scoring else None,
                flags=flags,
            )
        )
    return sorted(items, key=lambda x: -x.waiting_minutes)


async def view(session: AsyncSession, app_id: uuid.UUID) -> AnalystViewOut:
    app = await _get(session, app_id)
    disc = discrepancies(app)
    sources = None
    if (src := snapshot(app)) is not None:
        fetched = app.sources.get("fetchedAt", "")
        r = src.registry
        sources = {
            "egrul": {
                "inn": r.inn,
                "ogrn": r.ogrn,
                "name": r.name,
                "full_name": r.full_name,
                "legal_form": r.legal_form,
                "director": r.director,
                "okved": r.okved,
                "okved_name": r.okved_name,
                "address": r.address,
                "registered_at": r.registered_at,
                "status": r.status,
            },
            "bki": None
            if not app.sources.get("bki")
            else {
                "score": src.bki.score,
                "inquiries90d": src.bki.inquiries_90d,
                "max_overdue_days": src.bki.max_overdue_days,
                "loans": [
                    {
                        "creditor": x.creditor,
                        "type": x.type,
                        "amount": x.amount,
                        "outstanding": x.outstanding,
                        "monthly_payment": x.monthly_payment,
                        "max_overdue_days": x.max_overdue_days,
                        "opened_at": x.opened_at.isoformat(),
                    }
                    for x in src.bki.loans
                ],
                "fetched_at": fetched,
            },
            "transparent": {
                "mass_address": src.transparent.mass_address,
                "tax_arrears": src.transparent.tax_arrears,
                "employees": src.transparent.employees,
                "disqualified_director": src.transparent.disqualified_director,
                "fetched_at": fetched,
            },
            "turnover": [
                {"month": t.month, "inflow": t.inflow, "outflow": t.outflow}
                for t in (src.account.turnover if src.account else [])
            ],
        }
    cash = None
    if src is not None and src.account is not None:
        cash = cash_forecast_out(src.account.turnover, src.account.balance, await overdraft_limits(session))
    return AnalystViewOut(
        application=to_out(app),
        scoring=app.scoring,
        sources=sources,
        cash_forecast=cash,
        discrepancies=disc,
        ai_summary=ai_summary(app, disc),
        events=await events(session, app),
        source_attempts=app.attempts if app.status == "CHECKING" else 0,
        consents=_consents(app),
    )


def _consents(app: Application) -> ConsentRecordOut:
    rec = app.consent_record or {}
    return ConsentRecordOut(
        given=app.consent_bki and app.consent_personal_data,
        recorded=bool(rec),
        version=rec.get("version"),
        accepted_at=rec.get("acceptedAt"),
        ip=rec.get("ip"),
    )


async def decide(session: AsyncSession, analyst: User, app_id: uuid.UUID, body: AnalystDecisionIn) -> AnalystViewOut:
    app = await _get(session, app_id, lock=True)
    if body.version != app.version:
        raise ApiError(
            409,
            "version_conflict",
            "Заявка изменилась, пока вы её смотрели. Мы обновили данные — проверьте и примите решение ещё раз.",
        )
    assert_status(app, ("MANUAL_REVIEW",), "решение аналитика")
    comment = body.comment.strip()
    if not comment:
        raise ApiError(
            422, "validation_error", "Добавьте комментарий к решению.", details={"comment": "Обязательное поле"}
        )

    now = now_utc()
    spec = app.product.spec()
    s, _, _ = run_scoring(app, now)
    rate = rate_for(spec, s.grade)
    if body.action == "approve":
        # одобрение — ровно на запрошенных условиях; другие сумма или срок — это контрпредложение
        changed = {
            k: "При одобрении не меняется"
            for k, v, cur in (("amount", body.amount, app.amount), ("termMonths", body.term_months, app.term_months))
            if v is not None and v != cur
        }
        if changed:
            raise ApiError(
                422,
                "approve_terms_fixed",
                "При одобрении сумма и срок не меняются — для других условий используйте контрпредложение.",
                details=changed,
            )
        amount, term = app.amount, app.term_months
    elif body.action == "counter":
        # контрпредложение — в границах продукта и не больше, чем просит клиент; молча не подрезаем,
        # иначе клиент получит не ту сумму, которую видел специалист
        amount = body.amount or app.amount
        term = body.term_months or app.term_months
        max_amount = min(spec.max_amount, app.amount)
        problems = {}
        if amount < spec.min_amount:
            problems["amount"] = f"Минимум для продукта — {fmt_money(spec.min_amount)}"
        elif amount > max_amount:
            problems["amount"] = (
                f"Не больше запрошенной суммы — {fmt_money(app.amount)}"
                if max_amount == app.amount
                else f"Максимум для продукта — {fmt_money(spec.max_amount)}"
            )
        if not spec.min_term_months <= term <= spec.max_term_months:
            problems["termMonths"] = f"Срок — от {spec.min_term_months} до {spec.max_term_months} мес."
        if problems:
            raise ApiError(422, "counter_out_of_range", next(iter(problems.values())), details=problems)
    else:
        amount = int(clamp(body.amount or app.amount, spec.min_amount, spec.max_amount))
        term = int(clamp(body.term_months or app.term_months, spec.min_term_months, spec.max_term_months))
    if body.action == "counter" and (amount, term) == (app.amount, app.term_months):
        raise ApiError(
            422,
            "counter_same_as_request",
            "Условия совпадают с запросом клиента — выберите «Одобрить» или измените сумму или срок.",
            details={"amount": "Совпадает с запросом", "termMonths": "Совпадает с запросом"},
        )
    max_pay = monthly_payment(amount, term, rate)
    reasons = [{"kind": r.kind, "text": r.text} for r in client_reasons(s)]

    def dec(outcome: str, explanation: str, advice: list[str] | None = None) -> dict:
        return {
            "outcome": outcome,
            "decidedBy": "analyst",
            "decidedAt": now.isoformat(),
            "explanation": explanation,
            "reasons": reasons,
            "advice": advice or [],
            "analystComment": comment,
        }

    frm = app.status
    match body.action:
        case "approve":
            app.status = "APPROVED"
            app.offer = offer_json(
                make_offer(
                    spec,
                    "approved",
                    requested_amount=app.amount,
                    requested_term=app.term_months,
                    amount=amount,
                    term=term,
                    min_term=term,
                    max_term=term,
                    max_pay=max_pay,
                    max_amount=amount,
                    rate=rate,
                    now=now,
                )
            )
            app.decision = dec(
                "APPROVED",
                f"Кредитный специалист одобрил {fmt_money(amount)} на {term} мес. по ставке {rate}% годовых.",
            )
        case "counter":
            app.status = "COUNTER_OFFER"
            app.offer = offer_json(
                make_offer(
                    spec,
                    "counter",
                    requested_amount=app.amount,
                    requested_term=app.term_months,
                    amount=amount,
                    term=term,
                    min_term=term,
                    max_term=term,
                    max_pay=max_pay,
                    max_amount=amount,
                    rate=rate,
                    now=now,
                )
            )
            app.decision = dec(
                "COUNTER_OFFER",
                f"Специалист предлагает {fmt_money(amount)} на {term} мес. по ставке {rate}% годовых.",
                ["Если условия не подходят — можно отказаться и подать новую заявку позже."],
            )
        case "request_info":
            codes = body.documents or ["financial_statements"]
            app.status = "NEEDS_INFO"
            app.docs_provided = False
            app.required_documents = [
                {"code": c, "title": DOC_TITLES[c][0], "why": DOC_TITLES[c][1], "uploaded": False} for c in codes
            ]
            app.decision = dec("NEEDS_INFO", "Специалисту нужны дополнительные документы, чтобы принять решение.")
            app.checks = [
                {
                    **c,
                    "state": "pending"
                    if c["code"] == "scoring"
                    else "failed"
                    if c["code"] == "completeness"
                    else "done",
                }
                for c in INITIAL_CHECKS
            ]
        case "reject":
            app.status = "REJECTED"
            app.offer = None
            app.decision = dec(
                "REJECTED",
                "Кредитный специалист не смог одобрить заявку в текущих параметрах.",
                ["Можно подать новую заявку на меньшую сумму или после изменения показателей."],
            )
    app.version += 1
    app.updated_at = now
    titles = {
        "approve": "Финансирование одобрено специалистом",
        "counter": "Специалист предложил другие условия",
        "request_info": "Специалист запросил документы",
        "reject": "Специалист принял решение по заявке",
    }
    tones = {"approve": "success", "counter": "action", "request_info": "action", "reject": "negative"}
    push_event(
        session,
        app,
        actor="analyst",
        actor_name=analyst.full_name,
        title=titles[body.action],
        description=f"Комментарий: {comment}",
        from_status=frm,
        to_status=app.status,
        tone=tones[body.action],
        notify=True,
        at=now,
    )
    await session.commit()
    await session.refresh(app)
    return await view(session, app.id)
