"""Add job-search milestones to students: portfolio ready, first response, offer."""

import sqlalchemy as sa
from alembic import op

revision = "20261206_0022"
down_revision = "20261206_0021"
branch_labels = None
depends_on = None

COLUMNS = ("portfolio_ready_on", "first_response_on", "offer_on")


def upgrade() -> None:
    # Plain ADD COLUMN keeps the students triggers and indexes untouched.
    for name in COLUMNS:
        op.add_column("students", sa.Column(name, sa.Date(), nullable=True))


def downgrade() -> None:
    for name in reversed(COLUMNS):
        op.drop_column("students", name)
