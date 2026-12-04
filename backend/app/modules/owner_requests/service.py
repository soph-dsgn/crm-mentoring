"""Tasks for the owner: curators file them, only the owner moves them through the workflow."""

from __future__ import annotations

from datetime import datetime

from fastapi import status
from sqlalchemy import and_, or_, select, update
from sqlalchemy.orm import Session

from app.api.errors import ApiError
from app.api.pagination import decode_cursor, encode_cursor
from app.modules.auth.authorization import can_read_group, can_read_student, is_owner
from app.modules.auth.dependencies import utc_now
from app.modules.groups.models import Group
from app.modules.notifications.models import NotificationKind, NotificationTarget
from app.modules.notifications.service import notify, owner_ids
from app.modules.owner_requests.models import (
    CLOSED_STATUSES,
    OwnerRequest,
    OwnerRequestActivity,
    OwnerRequestActivityKind,
    OwnerRequestStatus,
)
from app.modules.owner_requests.schemas import (
    OwnerRequestCommentCreate,
    OwnerRequestCreate,
    OwnerRequestTransition,
    OwnerRequestUpdate,
)
from app.modules.students.models import Student
from app.modules.users.audit import AuditAction
from app.modules.users.models import User
from app.modules.users.service import ensure_admin, record_audit

Status = OwnerRequestStatus
# The owner runs the workflow; the author can only withdraw a request or bring it back.
OWNER_TRANSITIONS: dict[Status, frozenset[Status]] = {
    Status.NEW: frozenset({Status.IN_PROGRESS, Status.DONE, Status.DECLINED}),
    Status.IN_PROGRESS: frozenset({Status.NEW, Status.DONE, Status.DECLINED}),
    Status.DONE: frozenset({Status.IN_PROGRESS}),
    Status.DECLINED: frozenset({Status.NEW}),
    Status.CANCELED: frozenset(),
}
AUTHOR_TRANSITIONS: dict[Status, frozenset[Status]] = {
    Status.NEW: frozenset({Status.CANCELED}),
    Status.IN_PROGRESS: frozenset({Status.CANCELED}),
    Status.DONE: frozenset(),
    Status.DECLINED: frozenset(),
    Status.CANCELED: frozenset({Status.NEW}),
}


def _not_found() -> ApiError:
    return ApiError(status.HTTP_404_NOT_FOUND, "not_found", "Request not found")


def _conflict(code: str, message: str) -> ApiError:
    return ApiError(status.HTTP_409_CONFLICT, code, message)


def _invalid(code: str, message: str) -> ApiError:
    return ApiError(422, code, message)


def _visible(actor: User):
    return None if is_owner(actor) else OwnerRequest.author_user_id == actor.id


def get_request(database: Session, actor: User, request_id: str) -> OwnerRequest:
    ensure_admin(actor)
    item = database.get(OwnerRequest, request_id)
    if item is None or not (is_owner(actor) or item.author_user_id == actor.id):
        raise _not_found()
    return item


def list_requests(
    database: Session, actor: User, *, cursor: str | None, limit: int
) -> tuple[list[OwnerRequest], str | None]:
    ensure_admin(actor)
    statement = select(OwnerRequest)
    condition = _visible(actor)
    if condition is not None:
        statement = statement.where(condition)
    cursor_id = decode_cursor(cursor)
    if cursor_id is not None:
        row = database.get(OwnerRequest, cursor_id)
        if row is None:
            raise ApiError(422, "invalid_cursor", "Pagination cursor is invalid")
        statement = statement.where(
            or_(
                OwnerRequest.created_at < row.created_at,
                and_(OwnerRequest.created_at == row.created_at, OwnerRequest.id < row.id),
            )
        )
    rows = list(
        database.scalars(
            statement.order_by(OwnerRequest.created_at.desc(), OwnerRequest.id.desc()).limit(
                limit + 1
            )
        )
    )
    items = rows[:limit]
    return items, encode_cursor(items[-1].id) if len(rows) > limit else None


def _links(
    database: Session,
    actor: User,
    student_id: str | None,
    group_id: str | None,
    *,
    fill_group: bool,
) -> tuple[str | None, str | None]:
    # A curator may link only students and groups they can see; others look missing.
    if student_id is not None:
        student = database.get(Student, student_id)
        if student is None or not can_read_student(actor, student):
            raise _invalid("invalid_student", "Student not found")
        if group_id is None and fill_group:
            group_id = student.group_id
    if group_id is not None:
        group = database.get(Group, group_id)
        if group is None or not can_read_group(actor, group, database):
            raise _invalid("invalid_group", "Group not found")
    return student_id, group_id


def _activity(
    database: Session,
    item: OwnerRequest,
    actor: User,
    kind: OwnerRequestActivityKind,
    body: str = "",
    *,
    from_status: Status | None = None,
    to_status: Status | None = None,
) -> OwnerRequestActivity:
    entry = OwnerRequestActivity(
        request_id=item.id,
        author_user_id=actor.id,
        kind=kind,
        body=body,
        from_status=from_status.value if from_status else None,
        to_status=to_status.value if to_status else None,
        # Explicit sub-second time keeps the thread order stable within one second.
        created_at=utc_now(),
    )
    database.add(entry)
    database.flush()
    return entry


def create_request(database: Session, actor: User, payload: OwnerRequestCreate) -> OwnerRequest:
    ensure_admin(actor)
    values = payload.model_dump()
    values["student_id"], values["group_id"] = _links(
        database, actor, payload.student_id, payload.group_id, fill_group=True
    )
    item = OwnerRequest(author_user_id=actor.id, **values)
    database.add(item)
    database.flush()
    record_audit(
        database,
        actor=actor,
        action=AuditAction.OWNER_REQUEST_CREATED,
        target_group_id=item.group_id,
        details={"request_id": item.id},
    )
    _notify(database, actor, item, NotificationKind.OWNER_REQUEST_CREATED)
    return item


def _notify(
    database: Session,
    actor: User,
    item: OwnerRequest,
    kind: NotificationKind,
    details: dict[str, object] | None = None,
) -> None:
    # The author hears from the owner; the owner hears from the author.
    recipients = owner_ids(database) if actor.id == item.author_user_id else [item.author_user_id]
    notify(
        database,
        recipients,
        actor=actor,
        kind=kind,
        target_type=NotificationTarget.OWNER_REQUEST,
        target_id=item.id,
        title=item.title,
        student_id=item.student_id,
        details=details,
    )


def update_request(
    database: Session, actor: User, item: OwnerRequest, payload: OwnerRequestUpdate, now: datetime
) -> OwnerRequest:
    if not is_owner(actor) and item.status is not Status.NEW:
        raise _conflict("request_locked", "Only new requests can be edited by the author")
    values = payload.model_dump(exclude={"expected_version"}, exclude_unset=True)
    if "student_id" in values or "group_id" in values:
        values["student_id"], values["group_id"] = _links(
            database,
            actor,
            values.get("student_id", item.student_id),
            values.get("group_id", item.group_id),
            fill_group=False,
        )
    result = database.execute(
        update(OwnerRequest)
        .where(OwnerRequest.id == item.id, OwnerRequest.version == payload.expected_version)
        .values(**values, version=OwnerRequest.version + 1, updated_at=now)
        .execution_options(synchronize_session=False)
    )
    if result.rowcount != 1:
        database.rollback()
        raise _conflict("version_conflict", "Request changed by another request")
    database.refresh(item)
    record_audit(
        database,
        actor=actor,
        action=AuditAction.OWNER_REQUEST_UPDATED,
        target_group_id=item.group_id,
        details={"request_id": item.id, "fields": sorted(values)},
    )
    return item


def transition_request(
    database: Session,
    actor: User,
    item: OwnerRequest,
    payload: OwnerRequestTransition,
    now: datetime,
) -> OwnerRequest:
    allowed: frozenset[Status] = frozenset()
    if is_owner(actor):
        allowed |= OWNER_TRANSITIONS[item.status]
    if item.author_user_id == actor.id:
        allowed |= AUTHOR_TRANSITIONS[item.status]
    if payload.status not in allowed:
        if not is_owner(actor) and payload.status in OWNER_TRANSITIONS[item.status]:
            raise ApiError(
                status.HTTP_403_FORBIDDEN, "owner_only", "Only the owner can change this status"
            )
        raise _conflict("invalid_request_transition", "Request transition is not allowed")
    comment = (payload.comment or "").strip()
    if payload.status is Status.DECLINED and not comment:
        raise _invalid("request_comment_required", "Explain why the request is declined")
    previous = item.status
    closed = payload.status in CLOSED_STATUSES
    values: dict[str, object] = {
        "status": payload.status,
        "closed_at": now if closed else None,
        # The answer belongs to the closing decision; reopening starts a new round.
        "resolution": comment if payload.status in (Status.DONE, Status.DECLINED) else "",
    }
    result = database.execute(
        update(OwnerRequest)
        .where(OwnerRequest.id == item.id, OwnerRequest.version == payload.expected_version)
        .values(**values, version=OwnerRequest.version + 1, updated_at=now)
        .execution_options(synchronize_session=False)
    )
    if result.rowcount != 1:
        database.rollback()
        raise _conflict("version_conflict", "Request changed by another request")
    database.refresh(item)
    _activity(
        database,
        item,
        actor,
        OwnerRequestActivityKind.STATUS,
        comment,
        from_status=previous,
        to_status=payload.status,
    )
    record_audit(
        database,
        actor=actor,
        action=AuditAction.OWNER_REQUEST_TRANSITIONED,
        target_group_id=item.group_id,
        details={"request_id": item.id, "from": previous.value, "to": payload.status.value},
    )
    _notify(
        database,
        actor,
        item,
        NotificationKind.OWNER_REQUEST_STATUS,
        {
            "from": previous.value,
            "to": payload.status.value,
            **({"comment": comment[:200]} if comment else {}),
        },
    )
    return item


def list_activity(database: Session, item: OwnerRequest) -> list[OwnerRequestActivity]:
    return list(
        database.scalars(
            select(OwnerRequestActivity)
            .where(OwnerRequestActivity.request_id == item.id)
            .order_by(OwnerRequestActivity.created_at, OwnerRequestActivity.id)
        )
    )


def add_comment(
    database: Session, actor: User, item: OwnerRequest, payload: OwnerRequestCommentCreate
) -> OwnerRequestActivity:
    entry = _activity(database, item, actor, OwnerRequestActivityKind.COMMENT, payload.body)
    record_audit(
        database,
        actor=actor,
        action=AuditAction.OWNER_REQUEST_COMMENTED,
        target_group_id=item.group_id,
        details={"request_id": item.id, "activity_id": entry.id},
    )
    _notify(
        database, actor, item, NotificationKind.OWNER_REQUEST_COMMENT, {"body": payload.body[:200]}
    )
    return entry
