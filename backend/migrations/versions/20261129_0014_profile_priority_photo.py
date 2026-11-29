"""Add student birthday, positions and documents, task priority and user photo."""

import sqlalchemy as sa
from alembic import op

revision = "20261129_0014"
down_revision = "20261126_0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Plain ADD COLUMN keeps SQLite triggers on these tables intact.
    op.add_column("students", sa.Column("birth_date", sa.Date(), nullable=True))
    op.add_column(
        "students", sa.Column("positions", sa.JSON(), server_default="[]", nullable=False)
    )
    op.add_column(
        "students", sa.Column("documents", sa.JSON(), server_default="[]", nullable=False)
    )
    op.add_column(
        "strategy_tasks",
        sa.Column("priority", sa.String(length=16), server_default="", nullable=False),
    )
    op.add_column("users", sa.Column("photo", sa.Text(), server_default="", nullable=False))
    _allow_history_delete_for_archived_tasks()
    # Move existing single portfolio/resume links into the tagged document list.
    connection = op.get_bind()
    students = sa.table(
        "students",
        sa.column("id", sa.String),
        sa.column("links", sa.JSON),
        sa.column("documents", sa.JSON),
    )
    for row in connection.execute(sa.select(students.c.id, students.c.links)):
        links = dict(row.links or {})
        documents = [
            {"kind": kind, "url": links.pop(kind), "tag": ""}
            for kind in ("portfolio", "resume")
            if links.get(kind)
        ]
        if documents:
            connection.execute(
                students.update()
                .where(students.c.id == row.id)
                .values(links=links, documents=documents)
            )


# Task history stays append-only. The only allowed deletion removes the history of a task that is
# already archived, as part of deleting that task; the audit log keeps a snapshot of it.
SQLITE_ARCHIVED_ONLY = """
    CREATE TRIGGER trg_task_history_append_only_delete
    BEFORE DELETE ON task_history
    WHEN (SELECT archived_at FROM strategy_tasks WHERE id = OLD.task_id) IS NULL
    BEGIN
        SELECT RAISE(ABORT, 'task_history_append_only');
    END
"""
SQLITE_STRICT = """
    CREATE TRIGGER trg_task_history_append_only_delete
    BEFORE DELETE ON task_history
    BEGIN
        SELECT RAISE(ABORT, 'task_history_append_only');
    END
"""


def _allow_history_delete_for_archived_tasks() -> None:
    dialect = op.get_bind().dialect.name
    if dialect == "sqlite":
        op.execute("DROP TRIGGER IF EXISTS trg_task_history_append_only_delete")
        op.execute(SQLITE_ARCHIVED_ONLY)
    elif dialect == "postgresql":
        op.execute("DROP TRIGGER IF EXISTS trg_task_history_append_only_delete ON task_history")
        op.execute(
            """
            CREATE FUNCTION kuratorskaya_reject_active_task_history_delete() RETURNS trigger
            LANGUAGE plpgsql AS $$
            BEGIN
                IF (SELECT archived_at FROM strategy_tasks WHERE id = OLD.task_id) IS NULL THEN
                    RAISE EXCEPTION 'task_history_append_only' USING ERRCODE = '23514';
                END IF;
                RETURN OLD;
            END
            $$
            """
        )
        op.execute(
            """
            CREATE TRIGGER trg_task_history_append_only_delete
            BEFORE DELETE ON task_history
            FOR EACH ROW EXECUTE FUNCTION kuratorskaya_reject_active_task_history_delete()
            """
        )


def _restore_strict_history_delete() -> None:
    dialect = op.get_bind().dialect.name
    if dialect == "sqlite":
        op.execute("DROP TRIGGER IF EXISTS trg_task_history_append_only_delete")
        op.execute(SQLITE_STRICT)
    elif dialect == "postgresql":
        op.execute("DROP TRIGGER IF EXISTS trg_task_history_append_only_delete ON task_history")
        op.execute("DROP FUNCTION IF EXISTS kuratorskaya_reject_active_task_history_delete()")
        op.execute(
            """
            CREATE TRIGGER trg_task_history_append_only_delete
            BEFORE DELETE ON task_history
            FOR EACH ROW EXECUTE FUNCTION kuratorskaya_reject_immutable_change()
            """
        )


def downgrade() -> None:
    _restore_strict_history_delete()
    # Restore the first portfolio and resume of each student into links before dropping data.
    connection = op.get_bind()
    students = sa.table(
        "students",
        sa.column("id", sa.String),
        sa.column("links", sa.JSON),
        sa.column("documents", sa.JSON),
    )
    rows = connection.execute(sa.select(students.c.id, students.c.links, students.c.documents))
    for row in rows:
        links = dict(row.links or {})
        for document in row.documents or []:
            links.setdefault(document.get("kind"), document.get("url"))
        if links != (row.links or {}):
            connection.execute(students.update().where(students.c.id == row.id).values(links=links))
    op.drop_column("users", "photo")
    op.drop_column("strategy_tasks", "priority")
    op.drop_column("students", "documents")
    op.drop_column("students", "positions")
    op.drop_column("students", "birth_date")
