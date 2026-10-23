from datetime import date, datetime
from typing import Literal

from pydantic import Field

from app.schemas.catalog import ProductCode
from app.schemas.common import CamelModel
from app.schemas.company import PreApprovedOut
from synthetic.spec import ClientSpec


class CodeName(CamelModel):
    code: str
    name: str


class PresetOut(CamelModel):
    code: str
    title: str
    description: str
    expected: str


class ProductBoundsOut(CamelModel):
    code: ProductCode
    title: str
    min_amount: int
    max_amount: int
    min_term_months: int
    max_term_months: int
    rate_from: float


class ApplicationDraft(CamelModel):
    product_code: ProductCode = "working_capital"
    amount: int = Field(1_500_000, gt=0, le=1_000_000_000)
    term_months: int = Field(12, gt=0, le=120)


class StudioCatalogOut(CamelModel):
    okved: list[CodeName]
    regions: list[str]
    legal_forms: list[str]
    loan_types: list[str]
    creditors: list[str]
    presets: list[PresetOut]
    products: list[ProductBoundsOut]
    default_application: ApplicationDraft
    max_clients: int


class PreviewIn(CamelModel):
    spec: ClientSpec
    application: ApplicationDraft = Field(default_factory=ApplicationDraft)


class GeneratedCompanyOut(CamelModel):
    inn: str
    ogrn: str
    name: str
    full_name: str
    legal_form: str
    okved: str
    okved_name: str
    segment: Literal["micro", "small", "medium"]
    region: str
    director: str
    address: str
    employees: int
    registered_at: date


class TurnoverOut(CamelModel):
    month: str
    inflow: int
    outflow: int


class FactorOut(CamelModel):
    code: str
    label: str
    value: str
    points: int
    source: str


class OfferPreviewOut(CamelModel):
    kind: Literal["approved", "counter"]
    amount: int
    term_months: int
    min_term_months: int
    max_term_months: int
    rate: float
    monthly_payment: int


class OutcomeOut(CamelModel):
    status: Literal["APPROVED", "COUNTER_OFFER", "REJECTED", "MANUAL_REVIEW"]
    needs_documents: bool = Field(description="Перед решением система запросит документы (бизнесу меньше года)")
    title: str
    explanation: str
    reasons: list[dict]
    advice: list[str]
    offer: OfferPreviewOut | None
    application: ApplicationDraft
    notes: list[str]


class PreviewOut(CamelModel):
    company: GeneratedCompanyOut
    has_account: bool
    balance: int | None
    turnover: list[TurnoverOut]
    avg_inflow: int
    trend_pct: float
    bki_score: int
    loans_monthly_payments: int
    score: int
    grade: Literal["A", "B", "C", "D"]
    model_version: str
    factors: list[FactorOut]
    stop_factors: list[str]
    revenue: int
    revenue_source: str
    dti_pct: float
    safe_payment: int = Field(description="Безопасный платёж: 40% выручки минус текущие платежи")
    pre_approved: PreApprovedOut | None
    pre_approved_unavailable_reason: str | None
    outcome: OutcomeOut
    user_email: str | None
    warnings: list[str]


class StudioClientOut(CamelModel):
    id: str
    company_id: str
    inn: str
    name: str
    okved_name: str
    region: str
    email: str | None
    title: str | None
    created_at: datetime
    applications: int


class StudioClientDetailOut(StudioClientOut):
    spec: ClientSpec


class StudioCreatedOut(CamelModel):
    id: str
    company_id: str
    inn: str
    name: str
    email: str
    password: str = Field(description="Показывается один раз — в базе только хэш")
    title: str | None
    warnings: list[str]


class ImportIn(CamelModel):
    content: str = Field(min_length=2, max_length=200_000, description="Содержимое файла сценария: YAML или JSON")


class PersonaOut(CamelModel):
    title: str
    name: str
    email: str | None
    spec: ClientSpec
