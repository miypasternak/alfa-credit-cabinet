"""Схемы модуля заявок. Совпадают с типами frontend/src/api/types.ts."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import Field

from app.schemas.catalog import ProductCode, Purpose
from app.schemas.common import CamelModel

Status = Literal[
    "DRAFT",
    "SUBMITTED",
    "CHECKING",
    "NEEDS_INFO",
    "SCORING",
    "MANUAL_REVIEW",
    "APPROVED",
    "COUNTER_OFFER",
    "REJECTED",
    "SIGNING",
    "DISBURSING",
    "ISSUED",
    "CANCELLED",
    "CLOSED",
]
DataSource = Literal["egrul", "bank", "client", "document"]
Tone = Literal["progress", "action", "success", "negative", "neutral"]
DocCode = Literal["financial_statements", "bank_statement", "lease_contract", "equipment_invoice"]
ClientAction = Literal[
    "edit", "submit", "cancel", "upload_docs", "provide_info", "accept_offer", "decline_offer", "sign", "delete"
]


class ApplicationCompanyData(CamelModel):
    inn: str
    ogrn: str
    name: str
    director: str
    okved: str
    okved_name: str
    address: str
    registered_at: str
    source: DataSource


# Кабинет для малого и среднего бизнеса (выручка до 2 млрд ₽ в год): больше 200 млн ₽ в месяц — опечатка
MONTHLY_MONEY_LIMIT = 200_000_000


class Financials(CamelModel):
    monthly_revenue: int = Field(ge=0, le=MONTHLY_MONEY_LIMIT, description="Выручка в месяц, ₽ — до 200 млн")
    monthly_revenue_source: DataSource
    current_debt_payment: int = Field(ge=0, le=MONTHLY_MONEY_LIMIT, description="Платежи по кредитам в месяц, ₽")
    employees: int | None = Field(default=None, ge=0, le=100_000)


class Contact(CamelModel):
    full_name: str = Field(max_length=200)
    position: str = Field(max_length=200)


class CheckItem(CamelModel):
    code: Literal["egrul", "transparent", "turnover", "bki", "completeness", "scoring"]
    label: str
    state: Literal["pending", "running", "done", "retrying", "failed"]
    note: str | None = None


class Reason(CamelModel):
    kind: Literal["positive", "negative", "neutral"]
    text: str


class DecisionOut(CamelModel):
    outcome: Literal["APPROVED", "COUNTER_OFFER", "MANUAL_REVIEW", "REJECTED", "NEEDS_INFO"]
    decided_by: Literal["auto", "analyst"]
    decided_at: str
    explanation: str
    reasons: list[Reason]
    advice: list[str]
    alternative_product: ProductCode | None = None
    analyst_comment: str | None = None


class OfferOut(CamelModel):
    product_code: ProductCode
    product_title: str
    kind: Literal["approved", "counter"]
    requested_amount: int
    requested_term_months: int
    amount: int
    term_months: int
    min_term_months: int
    max_term_months: int
    max_monthly_payment: int
    max_amount: int
    rate: float
    monthly_payment: int
    expires_at: str


class RequiredDocument(CamelModel):
    code: DocCode
    title: str
    why: str
    uploaded: bool


class UploadedDocument(CamelModel):
    id: uuid.UUID
    code: DocCode
    file_name: str
    size: int
    uploaded_at: datetime
    extracted: dict[str, str] | None = None


class ApplicationOut(CamelModel):
    id: uuid.UUID
    number: str
    company_id: uuid.UUID
    company_name: str
    product_code: ProductCode
    product_title: str
    status: Status
    version: int
    amount: int
    term_months: int
    purpose: Purpose | None
    purpose_text: str
    company: ApplicationCompanyData | None
    company_confirmed: bool
    financials: Financials | None
    contact: Contact | None
    consent_bki: bool
    consent_personal_data: bool
    draft_step: int
    created_at: datetime
    updated_at: datetime
    submitted_at: datetime | None
    checks: list[CheckItem]
    decision: DecisionOut | None
    offer: OfferOut | None
    required_documents: list[RequiredDocument]
    documents: list[UploadedDocument]
    loan_id: uuid.UUID | None
    processing_note: str | None
    eta_note: str | None = Field(
        default=None, description="Своё «ожидаемое время», когда источник долго не отвечает (иначе — по статусу)"
    )
    allowed_actions: list[ClientAction]


class CreateApplication(CamelModel):
    company_id: uuid.UUID
    product_code: ProductCode
    amount: int = Field(gt=0, le=1_000_000_000)
    term_months: int = Field(gt=0, le=120)
    purpose: Purpose | None = None
    purpose_text: str = Field(default="", max_length=500)


class ApplicationPatch(CamelModel):
    product_code: ProductCode | None = None
    amount: int | None = Field(default=None, gt=0, le=1_000_000_000)
    term_months: int | None = Field(default=None, gt=0, le=120)
    purpose: Purpose | None = None
    purpose_text: str | None = Field(default=None, max_length=500)
    company_confirmed: bool | None = None
    financials: Financials | None = None
    contact: Contact | None = None
    consent_bki: bool | None = None
    consent_personal_data: bool | None = None
    draft_step: int | None = Field(default=None, ge=1, le=4)


class AcceptOffer(CamelModel):
    term_months: int | None = Field(default=None, gt=0, le=120)


class SignRequest(CamelModel):
    agree: bool = False
    password: str = Field(default="", max_length=128)


class EventOut(CamelModel):
    id: str
    application_id: uuid.UUID
    at: datetime
    actor: Literal["client", "system", "analyst"]
    actor_name: str | None = None
    title: str
    description: str | None = None
    from_status: Status | None = None
    to_status: Status | None = None
    tone: Tone


class ScheduleRow(CamelModel):
    n: int
    date: str
    payment: int
    principal: int
    interest: int
    balance: int


class LoanOut(CamelModel):
    id: uuid.UUID
    application_id: uuid.UUID
    company_id: uuid.UUID
    contract_number: str
    product_code: ProductCode
    product_title: str
    amount: int
    term_months: int
    rate: float
    monthly_payment: int
    signed_at: datetime
    issued_at: datetime
    signature_id: str
    document_hash: str
    outstanding: int
    next_payment_date: str
    next_payment_amount: int
    schedule: list[ScheduleRow]


class NotificationOut(CamelModel):
    id: str
    at: datetime
    title: str
    body: str
    tone: Tone
    application_id: uuid.UUID | None = None
    read: bool


class DemoSettingsOut(CamelModel):
    bki_down: bool
    speed: Literal[1, 3, 10]


class DemoSettingsPatch(CamelModel):
    bki_down: bool | None = None
    speed: Literal[1, 3, 10] | None = None


class ApplicationCounts(CamelModel):
    active: int
    finished: int
    deletable: int = Field(description="Отменённые и закрытые — их можно удалить из списка")


class ApplicationPageOut(CamelModel):
    items: list[ApplicationOut]
    total: int = Field(description="Сколько заявок в выбранном разделе")
    next_offset: int | None = Field(description="Смещение следующей страницы; null — это последняя")
    counts: ApplicationCounts


class ArchivedOut(CamelModel):
    archived: int
