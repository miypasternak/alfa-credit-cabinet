from datetime import date
from typing import Literal

from pydantic import Field

from app.schemas.auth import CompanyShortOut
from app.schemas.catalog import ProductCode
from app.schemas.common import CamelModel


class RegistryOut(CamelModel):
    """CompanyRegistryData во frontend/src/api/types.ts."""

    inn: str
    ogrn: str
    name: str
    full_name: str
    legal_form: Literal["ООО", "ИП", "АО"]
    director: str
    okved: str
    okved_name: str
    address: str
    registered_at: date
    status: Literal["active", "liquidating"]


class TurnoverPointOut(CamelModel):
    month: str
    inflow: int
    outflow: int


class PreApprovedOut(CamelModel):
    amount: int
    product_code: ProductCode
    term_months: int
    basis: str


class CashForecastMonthOut(CamelModel):
    month: str = Field(description="Месяц прогноза, YYYY-MM-01")
    inflow: int = Field(description="Поступления в осторожном сценарии, ₽")
    outflow: int = Field(description="Списания, ₽")
    balance_expected: int = Field(description="Остаток на конец месяца, если всё как обычно, ₽")
    balance_low: int = Field(description="Остаток на конец месяца в осторожном сценарии, ₽")


class CashForecastOut(CamelModel):
    """Прогноз денег на счёте на 3 месяца (docs/scoring.md, «Прогноз кассового разрыва»)."""

    status: Literal["ok", "thin", "gap", "unknown"] = Field(
        description="ok — запаса хватает; thin — остаток ниже резерва (двух недель расходов); gap — уходит в минус; "
        "unknown — мало истории"
    )
    balance: int
    reserve: int = Field(description="Резерв — две недели расходов, ₽")
    months: list[CashForecastMonthOut]
    shortfall_pct: float = Field(description="Заложенный недобор поступлений в осторожном сценарии, %")
    worst_month: str | None = None
    worst_balance: int | None = None
    need: int = Field(description="Сколько не хватает до резерва, ₽")
    recommended_overdraft: int = Field(description="Рекомендованный лимит овердрафта, ₽ (0 — не нужен)")
    explanation: list[str]


class CompanyOverviewOut(CamelModel):
    company: CompanyShortOut
    registry: RegistryOut
    account_balance: int
    turnover: list[TurnoverPointOut]
    avg_monthly_inflow: int
    turnover_trend_pct: float
    pre_approved: PreApprovedOut | None
    pre_approved_unavailable_reason: str | None = None
    cash_forecast: CashForecastOut | None = Field(default=None, description="Прогноз денег на счёте; нет счёта — null")
