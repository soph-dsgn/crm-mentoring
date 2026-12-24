"""Who gets told about what, and reading one's own notifications.

Notifications are written in the same transaction as the event that causes them, so an event and
its notifications are committed or rolled back together. Nobody is notified about their own action.
"""

from __future__ import annotations

from collections.abc import Iterable
from datetime import datetime
from typing import Any

from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.orm import Session

from app.api.errors import ApiError
from app.api.pagination import decode_cursor, encode_cursor
from app.modules.auth.dependencies import utc_now
from app.modules.groups.models import Group
from app.modules.notifications.models import Notification, NotificationKind, NotificationTarget
from app.modules.students.models import Student
from app.modules.users.models import User, UserRole
from app.modules.users.service import ensure_admin


def owner_ids(database: Session) -> list[str]:
    return list(
        database.scalars(
            select(User.id).where(
                User.is_owner.is_(True), User.is_active.is_(True), User.role == UserRole.ADMIN
            )
        )
    )


def responsible_curator_id(database: Session, student: Student) -> str | None:
    """The curator of the student's group, or whoever created a student without a group."""
    if student.group_id is None:
        return student.created_by_user_id
    group = database.get(Group, student.group_id)
    return group.curator_id if group else None


def student_of_strategy(database: Session, strategy_id: str) -> Student | None:
    from app.modules.strategies.models import Strategy

    return database.scalar(
        select(Student)
        .join(Strategy, Strategy.student_id == Student.id)
        .where(Strategy.id == strategy_id)
    )


def notify(
    database: Session,
    recipients: Iterable[str | None],
    *,
    actor: User,
    kind: NotificationKind,
    target_type: NotificationTarget,
    target_id: str,
    title: str,
    student_id: str | None = None,
    details: dict[str, Any] | None = None,
) -> None:
    for recipient in dict.fromkeys(item for item in recipients if item and item != actor.id):
        database.add(
            Notification(
                recipient_user_id=recipient,
                actor_user_id=actor.id,
                kind=kind.value,
                student_id=student_id,
                target_type=target_type.value,
                target_id=target_id,
                title=title[:255],
                details=details or {},
                # Sub-second time keeps the order of events made within one second.
                created_at=utc_now(),
            )
        )


def _unread(database: Session, actor: User) -> int:
    return (
        database.scalar(
            select(func.count())
            .select_from(Notification)
            .where(Notification.recipient_user_id == actor.id, Notification.read_at.is_(None))
        )
        or 0
    )


def unread_count(database: Session, actor: User) -> int:
    ensure_admin(actor)
    return _unread(database, actor)


def list_notifications(
    database: Session, actor: User, *, cursor: str | None, limit: int, unread_only: bool
) -> tuple[list[tuple[Notification, str | None]], str | None, int]:
    ensure_admin(actor)
    statement = (
        select(Notification, Student.name)
        .outerjoin(Student, Student.id == Notification.student_id)
        .where(Notification.recipient_user_id == actor.id)
    )
    if unread_only:
        statement = statement.where(Notification.read_at.is_(None))
    cursor_id = decode_cursor(cursor)
    if cursor_id is not None:
        row = database.get(Notification, cursor_id)
        if row is None or row.recipient_user_id != actor.id:
            raise ApiError(422, "invalid_cursor", "Pagination cursor is invalid")
        statement = statement.where(
            or_(
                Notification.created_at < row.created_at,
                and_(Notification.created_at == row.created_at, Notification.id < row.id),
            )
        )
    rows = list(
        database.execute(
            statement.order_by(Notification.created_at.desc(), Notification.id.desc()).limit(
                limit + 1
            )
        )
    )
    items = rows[:limit]
    next_cursor = encode_cursor(items[-1][0].id) if len(rows) > limit else None
    return items, next_cursor, _unread(database, actor)


def mark_read(
    database: Session, actor: User, *, ids: list[str], everything: bool, now: datetime
) -> int:
    ensure_admin(actor)
    statement = update(Notification).where(
        Notification.recipient_user_id == actor.id, Notification.read_at.is_(None)
    )
    if not everything:
        statement = statement.where(Notification.id.in_(ids))
    database.execute(statement.values(read_at=now).execution_options(synchronize_session=False))
    return _unread(database, actor)
