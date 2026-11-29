"""Store resume, portfolio and other files of a student in the database."""

import sqlalchemy as sa
from alembic import op

revision = "20261202_0017"
down_revision = "20261201_0016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "student_files",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("student_id", sa.String(length=36), nullable=False),
        sa.Column(
            "kind",
            sa.Enum(
                "resume",
                "portfolio",
                "other",
                name="student_file_kind",
                native_enum=False,
                create_constraint=True,
            ),
            nullable=False,
        ),
        sa.Column("tag", sa.String(length=120), server_default="", nullable=False),
        sa.Column("filename", sa.String(length=255), nullable=False),
        sa.Column("content_type", sa.String(length=127), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("stored_bytes", sa.Integer(), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.Column(
            "compression",
            sa.Enum(
                "none",
                "zlib",
                name="student_file_compression",
                native_enum=False,
                create_constraint=True,
            ),
            nullable=False,
        ),
        sa.Column("content", sa.LargeBinary(), nullable=False),
        sa.Column("uploaded_by_user_id", sa.String(length=36), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.ForeignKeyConstraint(
            ["student_id"],
            ["students.id"],
            name="fk_student_files_student_id_students",
            onupdate="RESTRICT",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["uploaded_by_user_id"],
            ["users.id"],
            name="fk_student_files_uploaded_by_user_id_users",
            onupdate="RESTRICT",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_student_files"),
    )
    op.create_index(
        "ix_student_files_student_created", "student_files", ["student_id", "created_at"]
    )


def downgrade() -> None:
    op.drop_index("ix_student_files_student_created", table_name="student_files")
    op.drop_table("student_files")
