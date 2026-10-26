"""Клиенты, созданные в студии синтетических данных: исходная спецификация для изменения и экспорта."""

import uuid
from typing import Any

from sqlalchemy import JSON, ForeignKey, Index, String, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin


class SyntheticClient(TimestampMixin, Base):
    __tablename__ = "synthetic_clients"
    __table_args__ = (Index("ix_synthetic_clients_company", "company_id", unique=True),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    company_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), nullable=False)
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    inn: Mapped[str] = mapped_column(String(12), nullable=False)
    title: Mapped[str | None] = mapped_column(String(200))
    spec: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)  # ClientSpec с зафиксированными ИНН и зерном

    company = relationship("Company", lazy="joined")
    user = relationship("User", lazy="joined")
