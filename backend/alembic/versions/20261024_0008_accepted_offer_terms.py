"""Сумма и срок заявки — принятые условия (после контрпредложения), а не исходный запрос

Исходный запрос хранится в offer.requestedAmount / offer.requestedTermMonths.

Revision ID: 0008
Revises: 0007
Create Date: 2026-10-24 07:15:00+00:00
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Условия приняты: заявка на подписании, выдаче, выдана — или закрыта, но по ней есть кредит
ACCEPTED = """
    offer IS NOT NULL
    AND (status IN ('SIGNING', 'DISBURSING', 'ISSUED')
         OR EXISTS (SELECT 1 FROM loans l WHERE l.application_id = applications.id))
"""


def upgrade() -> None:
    op.execute(
        f"""
        UPDATE applications
        SET amount = CAST(offer ->> 'amount' AS INTEGER),
            term_months = CAST(offer ->> 'termMonths' AS INTEGER)
        WHERE {ACCEPTED}
          AND offer ->> 'amount' IS NOT NULL AND offer ->> 'termMonths' IS NOT NULL
        """,  # noqa: S608 — подставляется константа ACCEPTED, не ввод пользователя
    )


def downgrade() -> None:
    op.execute(
        f"""
        UPDATE applications
        SET amount = CAST(offer ->> 'requestedAmount' AS INTEGER),
            term_months = CAST(offer ->> 'requestedTermMonths' AS INTEGER)
        WHERE {ACCEPTED}
          AND offer ->> 'requestedAmount' IS NOT NULL AND offer ->> 'requestedTermMonths' IS NOT NULL
        """,  # noqa: S608 — подставляется константа ACCEPTED, не ввод пользователя
    )
