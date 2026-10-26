from datetime import datetime

from sqlalchemy import DateTime, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class RateCounter(Base):
    """Счётчик запросов в окне времени: ключ «помощник:минута:<пользователь>» + начало окна.

    Хранится в базе, а не в памяти процесса — лимит общий для всех процессов API и переживает перезапуск.
    """

    __tablename__ = "rate_counters"

    key: Mapped[str] = mapped_column(String(80), primary_key=True)
    window_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), primary_key=True)
    count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
