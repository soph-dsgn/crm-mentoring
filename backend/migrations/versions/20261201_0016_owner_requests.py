"""Add free-form tasks for the owner and their append-only activity thread."""

import sqlalchemy as sa
from alembic import op

revision = "20261201_0016"
down_revision = "20261130_0015"
branch_labels = None
depends_on = None

STATUSES = ("new", "in_progress", "done", "declined", "canceled")


def _fk(table: str, column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column],
        [f"{target}.id"],
        name=f"fk_{table}_{column}_{target}",
        onupdate="RESTRICT",
        ondelete="RESTRICT",
    )


def upgrade() -> None:
    op.create_table(
        "owner_requests",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("description", sa.Text(), server_default="", nullable=False),
        sa.Column("priority", sa.String(length=16), server_default="", nullable=False),
        sa.Column("due_date", sa.Date(), nullable=True),
        sa.Column(
            "status",
            sa.Enum(
                *STATUSES, name="owner_request_status", native_enum=False, create_constraint=True
            ),
            server_default="new",
            nullable=False,
        ),
        sa.Column("resolution", sa.Text(), server_default="", nullable=False),
        sa.Column("author_user_id", sa.String(length=36), nullable=False),
        sa.Column("student_id", sa.String(length=36), nullable=True),
        sa.Column("group_id", sa.String(length=36), nullable=True),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        _fk("owner_requests", "author_user_id", "users"),
        _fk("owner_requests", "group_id", "groups"),
        _fk("owner_requests", "student_id", "students"),
        sa.PrimaryKeyConstraint("id", name="pk_owner_requests"),
    )
    op.create_index("ix_owner_requests_author_user_id", "owner_requests", ["author_user_id"])
    op.create_index("ix_owner_requests_created_at_id", "owner_requests", ["created_at", "id"])
    op.create_index("ix_owner_requests_status", "owner_requests", ["status"])

    op.create_table(
        "owner_request_activity",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("request_id", sa.String(length=36), nullable=False),
        sa.Column("author_user_id", sa.String(length=36), nullable=False),
        sa.Column(
            "kind",
            sa.Enum(
                "comment",
                "status",
                name="owner_request_activity_kind",
                native_enum=False,
                create_constraint=True,
            ),
            nullable=False,
        ),
        sa.Column("body", sa.Text(), server_default="", nullable=False),
        sa.Column("from_status", sa.String(length=16), nullable=True),
        sa.Column("to_status", sa.String(length=16), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        _fk("owner_request_activity", "author_user_id", "users"),
        sa.ForeignKeyConstraint(
            ["request_id"],
            ["owner_requests.id"],
            name="fk_owner_request_activity_request_id_owner_requests",
            onupdate="RESTRICT",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_owner_request_activity"),
    )
    op.create_index(
        "ix_owner_request_activity_request_created",
        "owner_request_activity",
        ["request_id", "created_at", "id"],
    )
    # The thread is the history of the request: it is never edited or deleted.
    for operation in ("update", "delete"):
        if op.get_bind().dialect.name == "postgresql":
            op.execute(
                f"""
                CREATE TRIGGER trg_owner_request_activity_append_only_{operation}
                BEFORE {operation.upper()} ON owner_request_activity
                FOR EACH ROW EXECUTE FUNCTION kuratorskaya_reject_immutable_change()
                """
            )
        else:
            op.execute(
                f"""
                CREATE TRIGGER trg_owner_request_activity_append_only_{operation}
                BEFORE {operation.upper()} ON owner_request_activity
                BEGIN
                    SELECT RAISE(ABORT, 'owner_request_activity_append_only');
                END
                """
            )


def downgrade() -> None:
    postgres = op.get_bind().dialect.name == "postgresql"
    for operation in ("delete", "update"):
        name = f"trg_owner_request_activity_append_only_{operation}"
        op.execute(f"DROP TRIGGER IF EXISTS {name}{' ON owner_request_activity' if postgres else ''}")
    op.drop_index("ix_owner_request_activity_request_created", table_name="owner_request_activity")
    op.drop_table("owner_request_activity")
    op.drop_index("ix_owner_requests_status", table_name="owner_requests")
    op.drop_index("ix_owner_requests_created_at_id", table_name="owner_requests")
    op.drop_index("ix_owner_requests_author_user_id", table_name="owner_requests")
    op.drop_table("owner_requests")
