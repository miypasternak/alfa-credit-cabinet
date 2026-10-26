"""Фиксация согласий при отправке заявки: редакция текста, время, IP-адрес

152-ФЗ ст. 9 ч. 3: обязанность доказать получение согласия лежит на операторе — галочки «да/нет» для этого мало.
Старые заявки остаются без записи (в карточке аналитика — «отметки есть, журнала нет»).

Revision ID: 0010
Revises: 0009
Create Date: 2026-10-26 08:00:00+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0010"
down_revision: str | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("applications", sa.Column("consent_record", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("applications", "consent_record")
