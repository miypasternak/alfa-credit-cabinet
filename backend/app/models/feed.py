"""Контент ленты (новости и материалы банка) и скрытые клиентом карточки.

Персональные карточки (события по заявкам, подсказки по оборотам и налогам) не хранятся —
они вычисляются при запросе из заявок, кредитов и данных источников.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import JSON, Boolean, CheckConstraint, DateTime, ForeignKey, Index, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin

CATEGORIES = ("Ставки", "Господдержка", "Налоги", "Отрасль", "Финграмотность")


class FeedNews(TimestampMixin, Base):
    """Материал ленты с тегами таргетинга. Пустой тег — материал релевантен всем."""

    __tablename__ = "feed_news"
    __table_args__ = (
        CheckConstraint(f"category IN {CATEGORIES}", name="category_allowed"),
        Index("ix_feed_news_active_published", "is_active", "published_at"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    category: Mapped[str] = mapped_column(String(30), nullable=False)
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    body: Mapped[str] = mapped_column(String(2000), nullable=False)
    published_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    # Таргетинг: префиксы ОКВЭД, сегменты, регионы, связанные продукты и цели финансирования
    okved: Mapped[list[str] | None] = mapped_column(JSON)
    okved_label: Mapped[str | None] = mapped_column(String(200))
    segments: Mapped[list[str] | None] = mapped_column(JSON)
    regions: Mapped[list[str] | None] = mapped_column(JSON)
    products: Mapped[list[str] | None] = mapped_column(JSON)
    purposes: Mapped[list[str] | None] = mapped_column(JSON)
    link: Mapped[dict[str, Any] | None] = mapped_column(JSON)  # {"label", "to"}
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)


class FeedHidden(Base):
    """Карточка, которую пользователь скрыл («Не показывать»). id карточки — строка из ленты."""

    __tablename__ = "feed_hidden"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    item_id: Mapped[str] = mapped_column(String(120), primary_key=True)
    hidden_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
