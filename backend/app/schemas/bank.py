"""Кабинет аналитика банка."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import Field

from app.schemas.application import ApplicationOut, DocCode, EventOut, Status
from app.schemas.common import CamelModel
from app.schemas.company import CashForecastOut, RegistryOut, TurnoverPointOut

Grade = Literal["A", "B", "C", "D"]


class ScoringFactorOut(CamelModel):
    code: str
    label: str
    value: str
    points: int
    source: str


class ScoringOut(CamelModel):
    score: int
    grade: Grade
    model_version: str
    factors: list[ScoringFactorOut]
    stop_factors: list[str]
    max_monthly_payment: int
    limit: int
    rate: float


class BkiLoanOut(CamelModel):
    creditor: str
    type: str
    amount: int
    outstanding: int
    monthly_payment: int
    max_overdue_days: int
    opened_at: str


class BkiOut(CamelModel):
    score: int
    inquiries_90d: int = Field(serialization_alias="inquiries90d", validation_alias="inquiries90d")
    max_overdue_days: int
    loans: list[BkiLoanOut]
    fetched_at: str


class TransparentOut(CamelModel):
    mass_address: bool
    tax_arrears: int
    employees: int
    disqualified_director: bool
    fetched_at: str


class SourcesOut(CamelModel):
    egrul: RegistryOut
    bki: BkiOut | None
    transparent: TransparentOut
    turnover: list[TurnoverPointOut]


class DiscrepancyOut(CamelModel):
    field: str
    label: str
    declared: str
    actual: str
    delta_pct: int
    severity: Literal["low", "high"]


class QueueItemOut(CamelModel):
    id: uuid.UUID
    number: str
    company_name: str
    inn: str
    product_title: str
    amount: int
    term_months: int
    status: Status
    submitted_at: datetime | None
    updated_at: datetime
    waiting_minutes: int
    grade: Grade | None = None
    score: int | None = None
    flags: list[str]


class ConsentRecordOut(CamelModel):
    """Как получены согласия на обработку ПД и запрос в БКИ. recorded=False — заявка отправлена до фиксации."""

    given: bool
    recorded: bool
    version: str | None = None
    accepted_at: str | None = None
    ip: str | None = None


class AnalystViewOut(CamelModel):
    application: ApplicationOut
    scoring: ScoringOut | None
    sources: SourcesOut | None
    discrepancies: list[DiscrepancyOut]
    ai_summary: list[str]
    events: list[EventOut]
    source_attempts: int = Field(0, description="Сколько раз подряд не ответил источник на текущем шаге проверки")
    cash_forecast: CashForecastOut | None = Field(None, description="Прогноз денег на счёте клиента на 3 месяца")
    consents: ConsentRecordOut | None = Field(None, description="Фиксация согласий при отправке заявки")


class AnalystDecisionIn(CamelModel):
    action: Literal["approve", "counter", "request_info", "reject"]
    version: int
    comment: str = Field(default="", max_length=1000)
    amount: int | None = Field(
        default=None, gt=0, le=1_000_000_000, description="Только для counter; при approve — условия из заявки"
    )
    term_months: int | None = Field(
        default=None, gt=0, le=120, description="Только для counter; при approve — условия из заявки"
    )
    documents: list[DocCode] | None = None
