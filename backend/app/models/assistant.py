"""Переписка клиента с помощником — у банка, а не в браузере.

Одна переписка на пару «пользователь + компания». Хранится 30 дней и не больше 50 сообщений на пару
(ASSISTANT_HISTORY_DAYS, ASSISTANT_HISTORY_LIMIT). Аналитику не показывается, в журналы тексты не пишутся.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import JSON, CheckConstraint, DateTime, ForeignKey, Index, String, Text, Uuid, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class AssistantMessage(Base):
    __tablename__ = "assistant_messages"
    __table_args__ = (
        CheckConstraint("role IN ('user', 'assistant')", name="role_allowed"),
        Index("ix_assistant_messages_owner", "user_id", "company_id", "created_at"),
        Index("ix_assistant_messages_created", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    company_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), nullable=False)
    role: Mapped[str] = mapped_column(String(10), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    # для ответов помощника — чтобы после перезагрузки показать то же, что и сразу
    mode: Mapped[str | None] = mapped_column(String(10))  # llm | rules
    fallback_reason: Mapped[str | None] = mapped_column(String(20))
    recommendation: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    suggestions: Mapped[list[str] | None] = mapped_column(JSON)
    # вопрос задан на странице заявки (контекст), заявка может быть потом удалена из списка
    application_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("applications.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
