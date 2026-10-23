import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, Numeric, String, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin


class Loan(TimestampMixin, Base):
    """Выданный кредит. Остаток и ближайший платёж считаются по графику на текущую дату."""

    __tablename__ = "loans"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    application_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("applications.id", ondelete="RESTRICT"), unique=True)
    company_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("companies.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    contract_number: Mapped[str] = mapped_column(String(30), unique=True, nullable=False)
    product_code: Mapped[str] = mapped_column(String(30), nullable=False)
    product_title: Mapped[str] = mapped_column(String(100), nullable=False)
    amount: Mapped[int] = mapped_column(Integer, nullable=False)
    term_months: Mapped[int] = mapped_column(Integer, nullable=False)
    rate: Mapped[float] = mapped_column(Numeric(5, 2, asdecimal=False), nullable=False)
    monthly_payment: Mapped[int] = mapped_column(Integer, nullable=False)
    signed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    signature_id: Mapped[str] = mapped_column(String(40), nullable=False)
    document_hash: Mapped[str] = mapped_column(String(80), nullable=False)
    schedule: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False)

    application = relationship("Application", back_populates="loan")
