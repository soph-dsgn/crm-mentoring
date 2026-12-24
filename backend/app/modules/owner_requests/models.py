"""Free-form tasks that curators file for the owner (Anya), Jira-style."""

from __future__ import annotations

import enum
import uuid
from datetime import date, datetime

from sqlalchemy import (
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.modules.users.models import User


class OwnerRequestStatus(enum.StrEnum):
    NEW = "new"
    IN_PROGRESS = "in_progress"
    DONE = "done"
    DECLINED = "declined"
    CANCELED = "canceled"


CLOSED_STATUSES = frozenset(
    {OwnerRequestStatus.DONE, OwnerRequestStatus.DECLINED, OwnerRequestStatus.CANCELED}
)


class OwnerRequestActivityKind(enum.StrEnum):
    COMMENT = "comment"
    STATUS = "status"


def _enum(values: type[enum.StrEnum], name: str) -> Enum:
    return Enum(
        values,
        name=name,
        native_enum=False,
        create_constraint=True,
        validate_strings=True,
        values_callable=lambda items: [item.value for item in items],
    )


class OwnerRequest(Base):
    __tablename__ = "owner_requests"
    __table_args__ = (
        Index("ix_owner_requests_status", "status"),
        Index("ix_owner_requests_author_user_id", "author_user_id"),
        Index("ix_owner_requests_created_at_id", "created_at", "id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="", server_default="")
    priority: Mapped[str] = mapped_column(String(16), nullable=False, default="", server_default="")
    due_date: Mapped[date | None] = mapped_column(Date)
    status: Mapped[OwnerRequestStatus] = mapped_column(
        _enum(OwnerRequestStatus, "owner_request_status"),
        nullable=False,
        default=OwnerRequestStatus.NEW,
        server_default=OwnerRequestStatus.NEW.value,
    )
    resolution: Mapped[str] = mapped_column(Text, nullable=False, default="", server_default="")
    author_user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="RESTRICT", onupdate="RESTRICT"),
        nullable=False,
    )
    student_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("students.id", ondelete="RESTRICT", onupdate="RESTRICT")
    )
    group_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("groups.id", ondelete="RESTRICT", onupdate="RESTRICT")
    )
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")

    author: Mapped[User] = relationship()

    @property
    def author_name(self) -> str:
        return self.author.display_name or self.author.login


class OwnerRequestActivity(Base):
    """Append-only thread of comments and status changes of one request."""

    __tablename__ = "owner_request_activity"
    __table_args__ = (
        Index("ix_owner_request_activity_request_created", "request_id", "created_at", "id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    request_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("owner_requests.id", ondelete="RESTRICT", onupdate="RESTRICT"),
        nullable=False,
    )
    author_user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="RESTRICT", onupdate="RESTRICT"),
        nullable=False,
    )
    kind: Mapped[OwnerRequestActivityKind] = mapped_column(
        _enum(OwnerRequestActivityKind, "owner_request_activity_kind"), nullable=False
    )
    body: Mapped[str] = mapped_column(Text, nullable=False, default="", server_default="")
    from_status: Mapped[str | None] = mapped_column(String(16))
    to_status: Mapped[str | None] = mapped_column(String(16))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    author: Mapped[User] = relationship()

    @property
    def author_name(self) -> str:
        return self.author.display_name or self.author.login


REACTIONS = ("👍", "❤️", "🔥")


class OwnerRequestReaction(Base):
    """One person's emoji on one comment; pressing it again takes it back."""

    __tablename__ = "owner_request_reactions"

    activity_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("owner_request_activity.id", ondelete="RESTRICT", onupdate="RESTRICT"),
        primary_key=True,
    )
    user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="RESTRICT", onupdate="RESTRICT"),
        primary_key=True,
    )
    emoji: Mapped[str] = mapped_column(String(8), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
