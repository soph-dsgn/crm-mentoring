"""Add personal settings to users: birth date and display preferences."""

import sqlalchemy as sa
from alembic import op

revision = "20261206_0021"
down_revision = "20261205_0020"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Plain ADD COLUMN: no table rebuild, so foreign keys and triggers on users stay untouched.
    op.add_column("users", sa.Column("birth_date", sa.Date(), nullable=True))
    op.add_column("users", sa.Column("preferences", sa.JSON(), server_default="{}", nullable=False))


def downgrade() -> None:
    op.drop_column("users", "preferences")
    op.drop_column("users", "birth_date")
