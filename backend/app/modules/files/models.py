"""Files attached to a student profile: resumes, portfolios and other documents."""

from __future__ import annotations

import enum
import uuid
from datetime import datetime

from sqlalchemy import (
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    func,
)
from sqlalchemy.orm import Mapped, deferred, mapped_column, relationship

from app.db.base import Base
from app.modules.users.models import User


class StudentFileKind(enum.StrEnum):
    RESUME = "resume"
    PORTFOLIO = "portfolio"
    OTHER = "other"


class StudentFileCompression(enum.StrEnum):
    NONE = "none"
    ZLIB = "zlib"


def _enum(values: type[enum.StrEnum], name: str) -> Enum:
    return Enum(
        values,
        name=name,
        native_enum=False,
        create_constraint=True,
        validate_strings=True,
        values_callable=lambda items: [item.value for item in items],
    )


class StudentFile(Base):
    """File bytes live in PostgreSQL so regular database backups and restores cover them."""

    __tablename__ = "student_files"
    __table_args__ = (Index("ix_student_files_student_created", "student_id", "created_at"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    student_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("students.id", ondelete="RESTRICT", onupdate="RESTRICT"),
        nullable=False,
    )
    kind: Mapped[StudentFileKind] = mapped_column(
        _enum(StudentFileKind, "student_file_kind"), nullable=False
    )
    tag: Mapped[str] = mapped_column(String(120), nullable=False, default="", server_default="")
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    content_type: Mapped[str] = mapped_column(String(127), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    stored_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    compression: Mapped[StudentFileCompression] = mapped_column(
        _enum(StudentFileCompression, "student_file_compression"), nullable=False
    )
    # Deferred: lists never load file bytes.
    content: Mapped[bytes] = deferred(mapped_column(LargeBinary, nullable=False))
    uploaded_by_user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="RESTRICT", onupdate="RESTRICT"),
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    uploaded_by: Mapped[User] = relationship()

    @property
    def uploaded_by_name(self) -> str:
        return self.uploaded_by.display_name or self.uploaded_by.login
