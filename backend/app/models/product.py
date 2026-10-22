from sqlalchemy import JSON, Boolean, CheckConstraint, Integer, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin
from app.domain.decision import ProductSpec


class Product(TimestampMixin, Base):
    """Кредитный продукт. Справочник: заполняется миграцией, меняется без релиза."""

    __tablename__ = "products"
    __table_args__ = (
        CheckConstraint("min_amount > 0 AND max_amount >= min_amount", name="amount_range"),
        CheckConstraint("min_term_months > 0 AND max_term_months >= min_term_months", name="term_range"),
    )

    code: Mapped[str] = mapped_column(String(30), primary_key=True)
    title: Mapped[str] = mapped_column(String(100), nullable=False)
    tagline: Mapped[str] = mapped_column(String(300), nullable=False)
    badge: Mapped[str | None] = mapped_column(String(50))
    min_amount: Mapped[int] = mapped_column(Integer, nullable=False)
    max_amount: Mapped[int] = mapped_column(Integer, nullable=False)
    min_term_months: Mapped[int] = mapped_column(Integer, nullable=False)
    max_term_months: Mapped[int] = mapped_column(Integer, nullable=False)
    rate_from: Mapped[float] = mapped_column(Numeric(5, 2, asdecimal=False), nullable=False)
    requires_pledge: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    auto_decision_limit: Mapped[int] = mapped_column(Integer, nullable=False)
    decision_time: Mapped[str] = mapped_column(String(50), nullable=False)
    features: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    recommended_for: Mapped[str] = mapped_column(String(300), nullable=False)
    purposes: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    def spec(self) -> ProductSpec:
        return ProductSpec(
            code=self.code,
            title=self.title,
            min_amount=self.min_amount,
            max_amount=self.max_amount,
            min_term_months=self.min_term_months,
            max_term_months=self.max_term_months,
            rate_from=float(self.rate_from),
            requires_pledge=self.requires_pledge,
            auto_decision_limit=self.auto_decision_limit,
        )
