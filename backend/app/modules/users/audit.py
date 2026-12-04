from __future__ import annotations

import enum
import uuid
from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, Index, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class AuditAction(enum.StrEnum):
    OWNER_CREDENTIAL_RECOVERED = "owner_credential_recovered"
    CURATOR_CREATED = "curator_created"
    STUDENT_ACCOUNT_CREATED = "student_account_created"
    PASSWORD_RESET = "password_reset"
    USER_DEACTIVATED = "user_deactivated"
    USER_REACTIVATED = "user_reactivated"
    USER_RENAMED = "user_renamed"
    CURATOR_REASSIGNED = "curator_reassigned"
    CURATOR_OFFBOARDED = "curator_offboarded"
    OWNER_TRANSFERRED = "owner_transferred"
    GROUP_CREATED = "group_created"
    GROUP_UPDATED = "group_updated"
    GROUP_ARCHIVED = "group_archived"
    GROUP_RESTORED = "group_restored"
    STUDENT_CREATED = "student_created"
    STUDENT_UPDATED = "student_updated"
    STUDENT_TRANSFERRED = "student_transferred"
    STUDENT_ARCHIVED = "student_archived"
    STUDENT_RESTORED = "student_restored"
    STRATEGY_CREATED = "strategy_created"
    STRATEGY_IMPORTED = "strategy_imported"
    STRATEGY_TEMPLATE_CREATED = "strategy_template_created"
    STRATEGY_TEMPLATE_DELETED = "strategy_template_deleted"
    STRATEGY_TEMPLATE_APPLIED = "strategy_template_applied"
    SECTION_CREATED = "section_created"
    SECTION_UPDATED = "section_updated"
    SECTION_REMOVED = "section_removed"
    SECTIONS_REORDERED = "sections_reordered"
    TASK_CREATED = "task_created"
    TASK_UPDATED = "task_updated"
    TASK_MOVED = "task_moved"
    TASK_STATUS_CHANGED = "task_status_changed"
    TASK_ARCHIVED = "task_archived"
    TASK_RESTORED = "task_restored"
    TASK_DELETED = "task_deleted"
    APPROVAL_CREATED = "approval_created"
    APPROVAL_CHANGED = "approval_changed"
    MEETING_CREATED = "meeting_created"
    MEETING_UPDATED = "meeting_updated"
    MEETING_ARCHIVED = "meeting_archived"
    MEETING_RESTORED = "meeting_restored"
    OWNER_REQUEST_CREATED = "owner_request_created"
    OWNER_REQUEST_UPDATED = "owner_request_updated"
    OWNER_REQUEST_TRANSITIONED = "owner_request_transitioned"
    OWNER_REQUEST_COMMENTED = "owner_request_commented"
    STUDENT_FILE_UPLOADED = "student_file_uploaded"
    STUDENT_FILE_DELETED = "student_file_deleted"
    HOMEWORK_CREATED = "homework_created"
    HOMEWORK_UPDATED = "homework_updated"
    HOMEWORK_TRANSITIONED = "homework_transitioned"
    HOMEWORK_ARCHIVED = "homework_archived"
    HOMEWORK_RESTORED = "homework_restored"
    LEGACY_IMPORTED = "legacy_imported"
    KNOWLEDGE_CREATED = "knowledge_created"
    KNOWLEDGE_UPDATED = "knowledge_updated"
    KNOWLEDGE_ARCHIVED = "knowledge_archived"
    KNOWLEDGE_RESTORED = "knowledge_restored"
    KNOWLEDGE_IMPORTED = "knowledge_imported"
    KNOWLEDGE_LIBRARY_ACTIVATED = "knowledge_library_activated"


class AuditEvent(Base):
    __tablename__ = "audit_events"
    __table_args__ = (
        Index("ix_audit_events_actor_user_id", "actor_user_id"),
        Index("ix_audit_events_target_user_id", "target_user_id"),
        Index("ix_audit_events_target_group_id", "target_group_id"),
        Index("ix_audit_events_action_created_at", "action", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    actor_user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="RESTRICT", onupdate="RESTRICT"),
        nullable=False,
    )
    target_user_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="RESTRICT", onupdate="RESTRICT"),
    )
    target_group_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("groups.id", ondelete="RESTRICT", onupdate="RESTRICT"),
    )
    action: Mapped[AuditAction] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    details: Mapped[dict[str, object]] = mapped_column(
        JSON, nullable=False, default=dict, server_default="{}"
    )
