import uuid

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, Uuid, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin

LEGAL_FORMS = ("ООО", "ИП", "АО")
SEGMENTS = ("micro", "small", "medium")


class Company(TimestampMixin, Base):
    """Компания клиента. Здесь — только поля, нужные для сессии; остальное добавят следующие модули."""

    __tablename__ = "companies"
    __table_args__ = (
        CheckConstraint(f"legal_form IN {LEGAL_FORMS}", name="legal_form_allowed"),
        CheckConstraint(f"segment IN {SEGMENTS}", name="segment_allowed"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    inn: Mapped[str] = mapped_column(String(12), unique=True, nullable=False)
    ogrn: Mapped[str] = mapped_column(String(15), nullable=False)
    name: Mapped[str] = mapped_column(String(300), nullable=False)
    legal_form: Mapped[str] = mapped_column(String(3), nullable=False)
    okved: Mapped[str] = mapped_column(String(10), nullable=False)
    okved_name: Mapped[str] = mapped_column(String(300), nullable=False)
    segment: Mapped[str] = mapped_column(String(10), nullable=False)
    region: Mapped[str] = mapped_column(String(100), nullable=False)
    # Откуда компания: demo — встроенная персона, studio — создана в студии синтетических данных
    # (в рабочей системе здесь будет загрузка из клиентской базы банка)
    source: Mapped[str] = mapped_column(String(10), nullable=False, default="demo", server_default=text("'demo'"))

    members: Mapped[list["CompanyMember"]] = relationship(back_populates="company", cascade="all, delete-orphan")


class CompanyMember(Base):
    """Связь «пользователь — компания» с должностью. Один человек может представлять несколько компаний."""

    __tablename__ = "company_members"
    __table_args__ = (Index("ix_company_members_company_id", "company_id"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    company_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), primary_key=True)
    position: Mapped[str] = mapped_column(String(200), nullable=False)

    user: Mapped["User"] = relationship(back_populates="memberships")  # noqa: F821
    company: Mapped[Company] = relationship(back_populates="members", lazy="joined")
