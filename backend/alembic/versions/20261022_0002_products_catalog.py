"""products catalog

Revision ID: 0002
Revises: 0001
Create Date: 2026-10-22 06:17:12.249684+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

PRODUCTS = [
    {
        "code": "working_capital",
        "title": "Оборотный кредит",
        "sort_order": 1,
        "is_active": True,
        "tagline": "Закупка товара и сырья, подготовка к сезону, расширение ассортимента",
        "badge": "Популярный",
        "min_amount": 500_000,
        "max_amount": 30_000_000,
        "min_term_months": 3,
        "max_term_months": 36,
        "rate_from": 12.8,
        "requires_pledge": False,
        "auto_decision_limit": 10_000_000,
        "decision_time": "от 2 минут",
        "features": [
            "Вся сумма сразу на расчётный счёт",
            "До 10 млн ₽ — без залога и поручителей",
            "Отсрочка по основному долгу до 3 месяцев",
        ],
        "recommended_for": "Разовая крупная закупка, подготовка к высокому сезону",
        "purposes": ["stock", "expansion", "other"],
    },
    {
        "code": "overdraft",
        "title": "Овердрафт",
        "sort_order": 2,
        "is_active": True,
        "tagline": "Закрывает кассовые разрывы автоматически, когда на счёте не хватает денег",
        "badge": "Решение за 2 минуты",
        "min_amount": 100_000,
        "max_amount": 10_000_000,
        "min_term_months": 3,
        "max_term_months": 12,
        "rate_from": 13.5,
        "requires_pledge": False,
        "auto_decision_limit": 5_000_000,
        "decision_time": "от 2 минут",
        "features": [
            "Гасится автоматически из поступлений выручки",
            "Проценты — только за дни фактического пользования",
            "Без залога и визита в банк",
        ],
        "recommended_for": "Зарплата и налоги в срок, когда клиенты платят с задержкой",
        "purposes": ["cash_gap", "payroll_taxes"],
    },
    {
        "code": "credit_line",
        "title": "Кредитная линия",
        "sort_order": 3,
        "is_active": True,
        "tagline": "Возобновляемый лимит: берёте траншами, когда нужно, и возвращаете",
        "badge": "Гибкость",
        "min_amount": 1_000_000,
        "max_amount": 50_000_000,
        "min_term_months": 6,
        "max_term_months": 36,
        "rate_from": 13.0,
        "requires_pledge": False,
        "auto_decision_limit": 10_000_000,
        "decision_time": "от 10 минут",
        "features": [
            "Лимит восстанавливается по мере погашения",
            "Проценты — только на использованную часть",
            "Транши онлайн в кабинете",
        ],
        "recommended_for": "Регулярные контракты и постоянные оборотные расходы",
        "purposes": ["contracts", "stock", "cash_gap"],
    },
    {
        "code": "investment",
        "title": "Инвестиционный кредит",
        "sort_order": 4,
        "is_active": True,
        "tagline": "Оборудование, транспорт, коммерческая недвижимость, модернизация",
        "badge": "До 7 лет",
        "min_amount": 2_500_000,
        "max_amount": 100_000_000,
        "min_term_months": 12,
        "max_term_months": 84,
        "rate_from": 12.5,
        "requires_pledge": True,
        "auto_decision_limit": 15_000_000,
        "decision_time": "от 1 рабочего дня",
        "features": [
            "Срок до 7 лет — комфортный платёж",
            "Обеспечение — само приобретаемое имущество",
            "Можно с субсидией по программам поддержки МСП",
        ],
        "recommended_for": "Покупка станков, спецтехники, помещений",
        "purposes": ["equipment", "expansion"],
    },
]


def upgrade() -> None:
    products = op.create_table(
        "products",
        sa.Column("code", sa.String(length=30), nullable=False),
        sa.Column("title", sa.String(length=100), nullable=False),
        sa.Column("tagline", sa.String(length=300), nullable=False),
        sa.Column("badge", sa.String(length=50), nullable=True),
        sa.Column("min_amount", sa.Integer(), nullable=False),
        sa.Column("max_amount", sa.Integer(), nullable=False),
        sa.Column("min_term_months", sa.Integer(), nullable=False),
        sa.Column("max_term_months", sa.Integer(), nullable=False),
        sa.Column("rate_from", sa.Numeric(precision=5, scale=2, asdecimal=False), nullable=False),
        sa.Column("requires_pledge", sa.Boolean(), nullable=False),
        sa.Column("auto_decision_limit", sa.Integer(), nullable=False),
        sa.Column("decision_time", sa.String(length=50), nullable=False),
        sa.Column("features", sa.JSON(), nullable=False),
        sa.Column("recommended_for", sa.String(length=300), nullable=False),
        sa.Column("purposes", sa.JSON(), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("min_amount > 0 AND max_amount >= min_amount", name=op.f("ck_products_amount_range")),
        sa.CheckConstraint(
            "min_term_months > 0 AND max_term_months >= min_term_months", name=op.f("ck_products_term_range")
        ),
        sa.PrimaryKeyConstraint("code", name=op.f("pk_products")),
    )
    # Справочник продуктов — данные, а не демо: нужен в любом окружении
    op.bulk_insert(products, PRODUCTS)


def downgrade() -> None:
    op.drop_table("products")
