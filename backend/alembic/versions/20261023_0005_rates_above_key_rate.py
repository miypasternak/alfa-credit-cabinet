"""Ставки выше ключевой ставки ЦБ (14% на 23.10.2026): рыночная надбавка по продукту.

Revision ID: 0005
Revises: 0004
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

KEY_RATE = 14.0
# «от» — для лучшего грейда A; к грейдам B/C/D добавляется надбавка за риск (app/domain/decision.py)
RATES = {
    "investment": 17.5,  # есть залог (приобретаемое имущество) — минимальная надбавка
    "working_capital": 18.5,
    "credit_line": 19.0,
    "overdraft": 20.0,  # без залога, деньги доступны в любой момент — самая высокая
}
OLD_RATES = {"investment": 12.5, "working_capital": 12.8, "credit_line": 13.0, "overdraft": 13.5}

products = sa.table("products", sa.column("code", sa.String), sa.column("rate_from", sa.Numeric))


def _apply(rates: dict[str, float]) -> None:
    for code, rate in rates.items():
        op.execute(products.update().where(products.c.code == code).values(rate_from=rate))


def upgrade() -> None:
    _apply(RATES)


def downgrade() -> None:
    _apply(OLD_RATES)
