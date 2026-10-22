from datetime import date
from typing import Literal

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


class CompanyOverviewOut(CamelModel):
    company: CompanyShortOut
    registry: RegistryOut
    account_balance: int
    turnover: list[TurnoverPointOut]
    avg_monthly_inflow: int
    turnover_trend_pct: float
    pre_approved: PreApprovedOut | None
    pre_approved_unavailable_reason: str | None = None
