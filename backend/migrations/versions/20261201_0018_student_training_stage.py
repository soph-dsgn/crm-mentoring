"""Add the «02. Практика» learning stage and rename the «02 Тренировки» strategy section.

Students can now be on any of the four programme stages 01–04. Sections that still carry the
original base title are renamed; sections a curator renamed are left as they are.
"""

import re

import sqlalchemy as sa
from alembic import op

revision = "20261201_0018"
down_revision = "20261202_0017"
branch_labels = None
depends_on = None

OLD_CHECK = "CONSTRAINT ck_students_student_stage CHECK (stage IN ('start', 'portfolio', 'search'))"
NEW_CHECK = (
    "CONSTRAINT ck_students_student_stage "
    "CHECK (stage IN ('start', 'training', 'portfolio', 'search'))"
)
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


def _rebuild_sqlite_students(old: str, new: str) -> None:
    """SQLite cannot alter a CHECK in place: rebuild the table from its own stored DDL.

    Same procedure as migration 0015: foreign keys are off only for the swap and verified with
    foreign_key_check; the index and trigger of the table are recreated.
    """
    with op.get_context().autocommit_block():
        connection = op.get_bind()
        ddl = connection.execute(
            sa.text("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'students'")
        ).scalar_one()
        if old not in ddl:
            raise RuntimeError("Unexpected students table definition")
        rebuilt = re.sub(
            r'^CREATE TABLE "?students"?',
            "CREATE TABLE students_new",
            ddl.replace(old, new, 1),
            count=1,
        )
        columns = ", ".join(
            f'"{row[1]}"' for row in connection.execute(sa.text("PRAGMA table_info(students)"))
        )
        foreign_keys_were_on = bool(connection.execute(sa.text("PRAGMA foreign_keys")).scalar())
        connection.execute(sa.text("PRAGMA foreign_keys=OFF"))
        try:
            connection.execute(sa.text("BEGIN"))
            connection.execute(sa.text(rebuilt))
            connection.execute(
                sa.text(f"INSERT INTO students_new ({columns}) SELECT {columns} FROM students")
            )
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


def _replace_postgres_check(values: tuple[str, ...]) -> None:
    # op.f(): the name is final; the naming convention must not prefix it a second time.
    op.drop_constraint(op.f("ck_students_student_stage"), "students", type_="check")
    listed = ", ".join(f"'{value}'" for value in values)
    op.create_check_constraint(
        op.f("ck_students_student_stage"), "students", f"stage IN ({listed})"
    )


OLD_SECTION = "02 Тренировки"
NEW_SECTION = "02 Практика"


def _rename_sections(old: str, new: str) -> None:
    op.execute(
        sa.text("UPDATE strategy_sections SET title = :new WHERE title = :old").bindparams(
            old=old, new=new
        )
    )


def upgrade() -> None:
    _rename_sections(OLD_SECTION, NEW_SECTION)
    if op.get_bind().dialect.name == "sqlite":
        _rebuild_sqlite_students(OLD_CHECK, NEW_CHECK)
    else:
        _replace_postgres_check(("start", "training", "portfolio", "search"))


def downgrade() -> None:
    connection = op.get_bind()
    if connection.execute(sa.text("SELECT 1 FROM students WHERE stage = 'training'")).first():
        raise RuntimeError("Move students off the «training» stage before downgrading")
    _rename_sections(NEW_SECTION, OLD_SECTION)
    if connection.dialect.name == "sqlite":
        _rebuild_sqlite_students(NEW_CHECK, OLD_CHECK)
    else:
        _replace_postgres_check(("start", "portfolio", "search"))
