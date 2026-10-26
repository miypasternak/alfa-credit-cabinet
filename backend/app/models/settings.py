import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class NotificationRead(Base):
    """До какого момента пользователь прочитал уведомления (сами уведомления — это события заявок)."""

    __tablename__ = "notification_reads"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    read_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class DemoSettings(Base):
    """Настройки демо-режима (одна строка): скорость конвейера и сбой БКИ."""

    __tablename__ = "demo_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    speed: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    bki_down: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
