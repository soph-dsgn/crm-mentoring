"""Allow students without a group and remember who created them."""

import re

import sqlalchemy as sa
from alembic import op

revision = "20261130_0015"
down_revision = "20261129_0014"
branch_labels = None
depends_on = None

# The creator column and its named foreign key are added inside the rebuilt table definition so
# SQLite stores them like every other constraint of the table.
SQLITE_CHANGES = [
    ("group_id VARCHAR(36) NOT NULL,", "group_id VARCHAR(36), created_by_user_id VARCHAR(36),"),
    (
        "CONSTRAINT pk_students PRIMARY KEY (id), ",
        "CONSTRAINT pk_students PRIMARY KEY (id), "
        "CONSTRAINT fk_students_created_by_user_id_users FOREIGN KEY(created_by_user_id) "
        "REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT, ",
    ),
]
STUDENTS_TRIGGER = """
    CREATE TRIGGER trg_students_reject_archived_group_insert
    BEFORE INSERT ON students
    FOR EACH ROW
    WHEN EXISTS (
        SELECT 1 FROM groups
        WHERE id = NEW.group_id AND status = 'archived'
    )
    BEGIN
        SELECT RAISE(ABORT, 'group_archived');
    END
"""


def _rebuild_sqlite_students(replacements: list[tuple[str, str]]) -> None:
    """Change one column definition with SQLite's documented table-rebuild procedure.

    SQLite cannot alter NOT NULL in place. The table is recreated from its own stored DDL so
    every CHECK and FOREIGN KEY stays exactly as it was; foreign keys are switched off only for
    the swap and verified with foreign_key_check before they are switched back on.
    """
    with op.get_context().autocommit_block():
        connection = op.get_bind()
        ddl = connection.execute(
            sa.text("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'students'")
        ).scalar_one()
        rebuilt = ddl
        for old, new in replacements:
            if old not in rebuilt:
                raise RuntimeError("Unexpected students table definition")
            rebuilt = rebuilt.replace(old, new, 1)
        # After a rebuild SQLite stores the name quoted: CREATE TABLE "students".
        rebuilt = re.sub(
            r'^CREATE TABLE "?students"?', "CREATE TABLE students_new", rebuilt, count=1
        )
        old_columns = [row[1] for row in connection.execute(sa.text("PRAGMA table_info(students)"))]
        # Restore the caller's setting afterwards: Alembic connections run with foreign keys off.
        foreign_keys_were_on = bool(connection.execute(sa.text("PRAGMA foreign_keys")).scalar())
        connection.execute(sa.text("PRAGMA foreign_keys=OFF"))
        try:
            connection.execute(sa.text("BEGIN"))
            connection.execute(sa.text(rebuilt))
            new_columns = {
                row[1] for row in connection.execute(sa.text("PRAGMA table_info(students_new)"))
            }
            column_list = ", ".join(f'"{name}"' for name in old_columns if name in new_columns)
            copy = f"INSERT INTO students_new ({column_list}) SELECT {column_list} FROM students"
            connection.execute(sa.text(copy))
            connection.execute(sa.text("DROP TABLE students"))
            connection.execute(sa.text("ALTER TABLE students_new RENAME TO students"))
            connection.execute(sa.text("CREATE INDEX ix_students_group_id ON students (group_id)"))
            connection.execute(sa.text(STUDENTS_TRIGGER))
            violations = connection.execute(sa.text("PRAGMA foreign_key_check")).fetchall()
            if violations:
                raise RuntimeError(f"Foreign key violations after rebuild: {violations[:3]}")
            connection.execute(sa.text("COMMIT"))
        except Exception:
            connection.execute(sa.text("ROLLBACK"))
            raise
        finally:
            if foreign_keys_were_on:
                connection.execute(sa.text("PRAGMA foreign_keys=ON"))


def upgrade() -> None:
    dialect = op.get_bind().dialect.name
    if dialect == "sqlite":
        _rebuild_sqlite_students(SQLITE_CHANGES)
    else:
        op.alter_column("students", "group_id", existing_type=sa.String(length=36), nullable=True)
        op.add_column("students", sa.Column("created_by_user_id", sa.String(length=36)))
        op.create_foreign_key(
            "fk_students_created_by_user_id_users",
            "students",
            "users",
            ["created_by_user_id"],
            ["id"],
            ondelete="RESTRICT",
            onupdate="RESTRICT",
        )


def downgrade() -> None:
    connection = op.get_bind()
    if connection.execute(sa.text("SELECT 1 FROM students WHERE group_id IS NULL")).first():
        raise RuntimeError("Assign every student to a group before downgrading")
    if connection.dialect.name == "sqlite":
        _rebuild_sqlite_students([(new, old) for old, new in SQLITE_CHANGES])
    else:
        op.drop_constraint("fk_students_created_by_user_id_users", "students", type_="foreignkey")
        op.drop_column("students", "created_by_user_id")
        op.alter_column("students", "group_id", existing_type=sa.String(length=36), nullable=False)
