"""Обзор компании для главной кабинета: счёт, обороты, предодобренный лимит."""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.domain.cashflow import forecast_cash
from app.domain.decision import ProductSpec, limit_at, rate_for
from app.domain.inn import is_valid_inn
from app.domain.scoring import avg_inflow, score, trend_pct
from app.integrations.client import SYSTEM_NAMES, IntegrationError, SourcesClient
from app.models import User
from app.repositories.companies import CompanyRepository
from app.repositories.products import ProductRepository
from app.schemas.auth import CompanyShortOut
from app.schemas.company import (
    CashForecastMonthOut,
    CashForecastOut,
    CompanyOverviewOut,
    PreApprovedOut,
    RegistryOut,
    TurnoverPointOut,
)
from app.services.sources import CompanySources, age_months, fetch_all, scoring_input

NOT_FOUND = ApiError(404, "not_found", "Компания не найдена.")
PRE_APPROVED_TERM = 12
PRE_APPROVED_PRODUCT = "working_capital"


def source_unavailable(e: IntegrationError) -> ApiError:
    return ApiError(
        503,
        "source_unavailable",
        f"Источник данных временно недоступен ({SYSTEM_NAMES.get(e.system, e.system)}). Попробуйте через минуту.",
        details={"system": e.system},
    )


def registry_out(r) -> RegistryOut:
    return RegistryOut(
        inn=r.inn,
        ogrn=r.ogrn,
        name=r.name,
        full_name=r.full_name,
        legal_form=r.legal_form,
        director=r.director,
        okved=r.okved,
        okved_name=r.okved_name,
        address=r.address,
        registered_at=r.registered_at,
        status=r.status,
    )


async def lookup(client: SourcesClient, inn: str) -> RegistryOut:
    if not is_valid_inn(inn):
        raise ApiError(
            422,
            "invalid_inn",
            "Некорректный ИНН: проверьте количество цифр и контрольную сумму.",
            details={"inn": "Некорректный ИНН"},
        )
    try:
        return registry_out(await client.registry(inn))
    except IntegrationError as e:
        raise source_unavailable(e) from e


def compute_pre_approved(src: CompanySources, spec: ProductSpec) -> tuple[PreApprovedOut | None, str | None]:
    """Предодобренная сумма по данным источников или причина, почему её нет (чистая функция — её же
    использует предпросмотр в студии данных)."""
    age = age_months(src.registry.registered_at)
    if src.account is None:
        return None, "Нет данных об оборотах: у компании нет расчётного счёта в банке"
    if src.bki.max_overdue_days >= 30:
        return None, "Предложение появится после погашения просроченной задолженности"
    if age < 12:
        return None, "Бизнесу меньше года — оценим индивидуально по заявке и документам"
    s = score(scoring_input(src, amount=1_000_000))
    max_pay = max(0.0, 0.4 * s.revenue - src.bki.monthly_payments)
    amount = min(spec.auto_decision_limit, limit_at(spec, max_pay, PRE_APPROVED_TERM, rate_for(spec, s.grade)))
    if amount >= spec.min_amount and not s.stop_factors:
        return (
            PreApprovedOut(
                amount=amount,
                product_code=PRE_APPROVED_PRODUCT,
                term_months=PRE_APPROVED_TERM,
                basis="Рассчитано по оборотам на расчётном счёте за 6 месяцев и текущим платежам по кредитам",
            ),
            None,
        )
    return None, "Текущие платежи по кредитам не оставляют запаса для нового регулярного платежа"


async def overdraft_limits(session: AsyncSession) -> tuple[int, int]:
    od = await ProductRepository(session).get("overdraft")
    return (od.min_amount, od.max_amount) if od else (100_000, 10_000_000)


def cash_forecast_out(turnover, balance: int, limits: tuple[int, int]) -> CashForecastOut:
    f = forecast_cash(turnover, balance, overdraft_min=limits[0], overdraft_max=limits[1])
    return CashForecastOut(
        status=f.status,
        balance=f.balance,
        reserve=f.reserve,
        months=[CashForecastMonthOut(**m.__dict__) for m in f.months],
        shortfall_pct=f.shortfall_pct,
        worst_month=f.worst_month,
        worst_balance=f.worst_balance,
        need=f.need,
        recommended_overdraft=f.recommended_overdraft,
        explanation=f.explanation,
    )


async def overview(
    session: AsyncSession, client: SourcesClient, user: User, company_id: uuid.UUID
) -> CompanyOverviewOut:
    repo = CompanyRepository(session)
    member = await repo.membership(user.id, company_id)
    if member is None:  # 404, а не 403 — не раскрываем существование чужих компаний
        raise NOT_FOUND
    company = member.company
    try:
        src = await fetch_all(client, company.inn)
    except IntegrationError as e:
        raise source_unavailable(e) from e

    turnover = src.account.turnover if src.account else []
    product = await ProductRepository(session).get(PRE_APPROVED_PRODUCT)
    assert product is not None
    pre_approved, reason = compute_pre_approved(src, product.spec())

    return CompanyOverviewOut(
        company=CompanyShortOut(
            id=company.id,
            name=company.name,
            inn=company.inn,
            legal_form=company.legal_form,
            okved=company.okved,
            okved_name=company.okved_name,
            segment=company.segment,
            region=company.region,
            position=member.position,
        ),
        registry=registry_out(src.registry),
        account_balance=src.account.balance if src.account else 0,
        turnover=[TurnoverPointOut(month=t.month, inflow=t.inflow, outflow=t.outflow) for t in turnover],
        avg_monthly_inflow=round(avg_inflow(turnover)),
        turnover_trend_pct=round(trend_pct(turnover), 1),
        pre_approved=pre_approved,
        pre_approved_unavailable_reason=reason,
        cash_forecast=cash_forecast_out(turnover, src.account.balance, await overdraft_limits(session))
        if src.account
        else None,
    )
