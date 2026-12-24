"""In-app notifications: what changed for a curator or the owner since they last looked."""

from __future__ import annotations

import enum
import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import JSON, DateTime, ForeignKey, Index, String, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.modules.users.models import User


class NotificationKind(enum.StrEnum):
    APPROVAL_SENT = "approval_sent"
    APPROVAL_DECIDED = "approval_decided"
    HOMEWORK_SUBMITTED = "homework_submitted"
    OWNER_REQUEST_CREATED = "owner_request_created"
    OWNER_REQUEST_STATUS = "owner_request_status"
    OWNER_REQUEST_COMMENT = "owner_request_comment"
    THANKS = "thanks"
    STUDENT_TAKEN = "student_taken"


class NotificationTarget(enum.StrEnum):
    TASK = "task"
    HOMEWORK = "homework"
    OWNER_REQUEST = "owner_request"
    STUDENT = "student"


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (
        Index("ix_notifications_recipient_created", "recipient_user_id", "created_at", "id"),
        Index("ix_notifications_recipient_unread", "recipient_user_id", "read_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    recipient_user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="RESTRICT", onupdate="RESTRICT"),
        nullable=False,
    )
    actor_user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="RESTRICT", onupdate="RESTRICT"),
        nullable=False,
    )
    kind: Mapped[str] = mapped_column(String(48), nullable=False)
    student_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("students.id", ondelete="RESTRICT", onupdate="RESTRICT")
    )
    target_type: Mapped[str] = mapped_column(String(32), nullable=False)
    target_id: Mapped[str] = mapped_column(String(36), nullable=False)
    # Titles are snapshots: a notification keeps saying what happened even after a rename.
    title: Mapped[str] = mapped_column(String(255), nullable=False, default="", server_default="")
    details: Mapped[dict[str, Any]] = mapped_column(
        JSON, nullable=False, default=dict, server_default="{}"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    actor: Mapped[User] = relationship(foreign_keys=[actor_user_id])

    @property
    def actor_name(self) -> str:
        return self.actor.display_name or self.actor.login
