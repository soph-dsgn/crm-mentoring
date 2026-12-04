"""Add shared strategy templates."""

import sqlalchemy as sa
from alembic import op

revision = "20261205_0020"
down_revision = "20261203_0019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "strategy_templates",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("sections", sa.JSON(), server_default="[]", nullable=False),
        sa.Column("author_user_id", sa.String(length=36), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.ForeignKeyConstraint(
            ["author_user_id"],
            ["users.id"],
            name="fk_strategy_templates_author_user_id_users",
            onupdate="RESTRICT",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_strategy_templates"),
    )
    op.create_index("ix_strategy_templates_name", "strategy_templates", ["name"])


def downgrade() -> None:
    op.drop_index("ix_strategy_templates_name", table_name="strategy_templates")
    op.drop_table("strategy_templates")
