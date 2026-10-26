from typing import Literal

from pydantic import Field

from app.schemas.common import CamelModel

ProductCode = Literal["working_capital", "overdraft", "credit_line", "investment"]
Purpose = Literal["stock", "cash_gap", "payroll_taxes", "equipment", "contracts", "expansion", "other"]


class ProductOut(CamelModel):
    """Совпадает с типом Product во frontend/src/api/types.ts."""

    code: ProductCode
    title: str
    tagline: str
    badge: str | None = None
    min_amount: int
    max_amount: int
    min_term_months: int
    max_term_months: int
    rate_from: float
    requires_pledge: bool
    auto_decision_limit: int
    decision_time: str
    features: list[str]
    recommended_for: str
    purposes: list[Purpose]


class RecommendRequest(CamelModel):
    purpose: Purpose
    amount: int | None = Field(default=None, gt=0, le=1_000_000_000)
    term_months: int | None = Field(default=None, gt=0, le=120)
    urgency: Literal["today", "week", "month"] | None = None
    company_id: str | None = None


class RecommendationOut(CamelModel):
    product_code: ProductCode
    product_title: str
    amount: int
    term_months: int
    rate: float
    monthly_payment: int
    why: list[str]
    alternatives: list[ProductCode]
