"""Add emoji reactions to owner request comments."""

import sqlalchemy as sa
from alembic import op

revision = "20261206_0023"
down_revision = "20261206_0022"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "owner_request_reactions",
        sa.Column("activity_id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("emoji", sa.String(length=8), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.ForeignKeyConstraint(
            ["activity_id"],
            ["owner_request_activity.id"],
            name="fk_owner_request_reactions_activity_id_owner_request_activity",
            onupdate="RESTRICT",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="fk_owner_request_reactions_user_id_users",
            onupdate="RESTRICT",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("activity_id", "user_id", "emoji", name="pk_owner_request_reactions"),
    )


def downgrade() -> None:
    op.drop_table("owner_request_reactions")
