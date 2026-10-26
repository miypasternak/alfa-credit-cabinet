"""Заявка на кредит и всё, что с ней связано: журнал событий и документы."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Uuid,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin

STATUSES = (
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
)
STAGES = ("idle", "start", "egrul", "transparent", "turnover", "bki", "completeness", "decide", "disburse")


class Application(TimestampMixin, Base):
    __tablename__ = "applications"
    __table_args__ = (
        CheckConstraint(f"status IN {STATUSES}", name="status_allowed"),
        CheckConstraint(f"pipeline_stage IN {STAGES}", name="stage_allowed"),
        CheckConstraint("amount > 0 AND term_months > 0", name="positive_terms"),
        # воркер выбирает заявки, у которых подошло время следующего шага
        Index("ix_applications_due", "pipeline_stage", "next_run_at"),
        Index("ix_applications_company_updated", "company_id", "updated_at"),
        Index("ix_applications_status", "status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    number: Mapped[int] = mapped_column(Integer, unique=True, nullable=False)
    company_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("companies.id", ondelete="RESTRICT"), nullable=False)
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    product_code: Mapped[str] = mapped_column(ForeignKey("products.code"), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="DRAFT")
    # оптимистическая блокировка: решение аналитика по устаревшей версии отклоняется (409)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)

    amount: Mapped[int] = mapped_column(Integer, nullable=False)
    term_months: Mapped[int] = mapped_column(Integer, nullable=False)
    purpose: Mapped[str | None] = mapped_column(String(30))
    purpose_text: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    # Снимки данных в формате контракта API (camelCase JSON)
    company_data: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    company_confirmed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    financials: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    contact: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    consent_bki: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    consent_personal_data: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # фиксация согласий при отправке: {"version", "acceptedAt", "ip", "items"} — доказать, на что и когда согласился
    consent_record: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    draft_step: Mapped[int] = mapped_column(Integer, nullable=False, default=1)

    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    idempotency_key: Mapped[str | None] = mapped_column(String(100), unique=True)

    checks: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    decision: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    offer: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    required_documents: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    processing_note: Mapped[str | None] = mapped_column(String(300))
    signature: Mapped[dict[str, Any] | None] = mapped_column(JSON)

    # Внутреннее — клиенту не отдаётся
    scoring: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    sources: Mapped[dict[str, Any] | None] = mapped_column(JSON)  # снимок данных источников на момент проверки
    pipeline_stage: Mapped[str] = mapped_column(String(20), nullable=False, default="idle")
    next_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    docs_provided: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    sources_fetched: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # Клиент удалил заявку из своего списка (только отменённые/закрытые). Мягкое удаление: история и журнал
    # остаются у банка для аудита, клиент заявку больше не видит.
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    company = relationship("Company", lazy="joined")
    product = relationship("Product", lazy="joined")
    documents: Mapped[list["Document"]] = relationship(
        back_populates="application", lazy="selectin", order_by="Document.uploaded_at", cascade="all, delete-orphan"
    )
    loan: Mapped["Loan | None"] = relationship(back_populates="application", lazy="selectin", uselist=False)  # noqa: F821


class ApplicationEvent(Base):
    """Журнал событий заявки: аудит, таймлайн для клиента и аналитика, источник уведомлений."""

    __tablename__ = "application_events"
    __table_args__ = (
        Index("ix_application_events_app", "application_id", "id"),
        Index("ix_application_events_company_notify", "company_id", "notify"),
    )

    id: Mapped[int] = mapped_column(BigInteger().with_variant(Integer, "sqlite"), primary_key=True, autoincrement=True)
    application_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("applications.id", ondelete="CASCADE"), nullable=False)
    company_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    actor: Mapped[str] = mapped_column(String(10), nullable=False)  # client | system | analyst
    actor_name: Mapped[str | None] = mapped_column(String(200))
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    description: Mapped[str | None] = mapped_column(String(1000))
    from_status: Mapped[str | None] = mapped_column(String(20))
    to_status: Mapped[str | None] = mapped_column(String(20))
    tone: Mapped[str] = mapped_column(String(10), nullable=False, default="neutral")
    notify: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class Document(Base):
    __tablename__ = "documents"
    __table_args__ = (
        CheckConstraint(
            "code IN ('financial_statements', 'bank_statement', 'lease_contract', 'equipment_invoice')",
            name="code_allowed",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    application_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("applications.id", ondelete="CASCADE"), nullable=False)
    code: Mapped[str] = mapped_column(String(30), nullable=False)
    file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    content_type: Mapped[str] = mapped_column(String(100), nullable=False)
    size: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    storage_path: Mapped[str] = mapped_column(String(500), nullable=False)
    extracted: Mapped[dict[str, Any] | None] = mapped_column(JSON)  # распознанные поля для показа
    revenue_monthly: Mapped[int | None] = mapped_column(Integer)  # распознанная выручка — идёт в скоринг
    uploaded_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())

    application: Mapped[Application] = relationship(back_populates="documents")
