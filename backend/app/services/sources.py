"""Сбор данных о компании из всех внешних систем параллельно и подготовка входа для скоринга."""

import asyncio
from dataclasses import dataclass
from datetime import date

from app.domain.scoring import ScoringInput
from app.integrations.client import SourcesClient
from app.integrations.models import Account, BkiReport, Registry, TransparentBusiness


@dataclass
class CompanySources:
    registry: Registry
    bki: BkiReport
    transparent: TransparentBusiness
    account: Account | None


async def fetch_all(client: SourcesClient, inn: str) -> CompanySources:
    registry, bki, transparent, account = await asyncio.gather(
        client.registry(inn), client.bki(inn), client.transparent(inn), client.account(inn)
    )
    return CompanySources(registry, bki, transparent, account)


def age_months(registered_at: date, today: date | None = None) -> int:
    """Как в TS: полных «средних месяцев» (30,44 дня) с даты регистрации."""
    today = today or date.today()
    return max(0, int((today - registered_at).days // 30.44))


def scoring_input(
    src: CompanySources, *, amount: float, declared_revenue: float = 0, document_revenue: float | None = None
) -> ScoringInput:
    return ScoringInput(
        age_months=age_months(src.registry.registered_at),
        liquidating=src.registry.status == "liquidating",
        max_overdue_days=src.bki.max_overdue_days,
        has_credit_history=bool(src.bki.loans),
        has_microloans=src.bki.has_microloans,
        inquiries_90d=src.bki.inquiries_90d,
        bki_monthly_payments=src.bki.monthly_payments,
        mass_address=src.transparent.mass_address,
        tax_arrears=src.transparent.tax_arrears,
        disqualified_director=src.transparent.disqualified_director,
        turnover=src.account.turnover if src.account else [],
        declared_revenue=declared_revenue,
        document_revenue=document_revenue,
        amount=amount,
    )
