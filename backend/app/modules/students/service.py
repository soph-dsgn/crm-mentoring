from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta

from fastapi import status
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.api.errors import ApiError
from app.api.pagination import decode_cursor, encode_cursor
from app.modules.auth.authorization import can_update_student, is_owner, student_write_condition
from app.modules.groups.models import Group, GroupStatus
from app.modules.notifications.models import NotificationKind, NotificationTarget
from app.modules.notifications.service import notify
from app.modules.strategies.models import Strategy, StrategySection
from app.modules.students.models import Student
from app.modules.students.schemas import StudentCreate, StudentTransfer, StudentUpdate
from app.modules.users.audit import AuditAction, AuditEvent
from app.modules.users.models import User
from app.modules.users.service import ensure_admin, record_audit


def _conflict(code: str, message: str) -> ApiError:
    return ApiError(status.HTTP_409_CONFLICT, code, message)


def list_students(
    database: Session,
    actor: User,
    group: Group,
    *,
    cursor: str | None,
    limit: int,
) -> tuple[list[Student], str | None]:
    ensure_admin(actor)
    statement = select(Student).where(Student.group_id == group.id)
    cursor_id = decode_cursor(cursor)
    if cursor_id is not None:
        statement = statement.where(Student.id > cursor_id)
    students = list(database.scalars(statement.order_by(Student.id).limit(limit + 1)))
    has_more = len(students) > limit
    items = students[:limit]
    return items, encode_cursor(items[-1].id) if has_more else None


def _lock_group_for_student_creation(database: Session, actor: User, group: Group) -> None:
    statement = update(Group).where(
        Group.id == group.id,
        Group.status != GroupStatus.ARCHIVED,
    )
    if not is_owner(actor):
        statement = statement.where(Group.curator_id == actor.id)
    result = database.execute(
        statement.values(version=Group.version).execution_options(synchronize_session=False)
    )
    if result.rowcount != 1:
        database.rollback()
        raise _conflict("group_changed", "Group is archived or its curator assignment changed")


BASE_STAGE_TITLES = ("01 Введение", "02 Практика", "03 Портфолио", "04 Отклики")


def create_student(
    database: Session,
    actor: User,
    group: Group | None,
    payload: StudentCreate,
) -> Student:
    """Create a student in a group, or without one to be placed into a group later."""
    ensure_admin(actor)
    if group is not None:
        _lock_group_for_student_creation(database, actor, group)
    values = payload.model_dump()
    values["links"] = {key: str(value) for key, value in payload.links.items()}
    student = Student(group_id=group.id if group else None, created_by_user_id=actor.id, **values)
    database.add(student)
    database.flush()
    # Every new student starts with the four standard stages of the mentoring programme.
    strategy = Strategy(student_id=student.id, source_metadata={"base_stages": True})
    database.add(strategy)
    database.flush()
    database.add_all(
        StrategySection(strategy_id=strategy.id, title=title, position=position)
        for position, title in enumerate(BASE_STAGE_TITLES)
    )
    database.flush()
    record_audit(
        database,
        actor=actor,
        action=AuditAction.STUDENT_CREATED,
        target_group_id=group.id if group else None,
        details={"student_id": student.id},
    )
    return student


def team_offers(database: Session, actor: User, today: date) -> tuple[int, int]:
    """Offers of the whole team as counts only: no names cross the curator boundary."""
    ensure_admin(actor)
    total = database.scalar(select(func.count()).where(Student.offer_on.is_not(None))) or 0
    recent = (
        database.scalar(select(func.count()).where(Student.offer_on >= today - timedelta(days=30)))
        or 0
    )
    return total, recent


def weekly_summary(database: Session, actor: User, today: date) -> dict[str, object]:
    """The actor's own last calendar week (Monday to Sunday), counted from the audit log."""
    ensure_admin(actor)
    week_start = today - timedelta(days=today.weekday() + 7)
    week_end = week_start + timedelta(days=6)
    start = datetime.combine(week_start, time.min, tzinfo=UTC)
    events = database.scalars(
        select(AuditEvent).where(
            AuditEvent.actor_user_id == actor.id,
            AuditEvent.created_at >= start,
            AuditEvent.created_at < start + timedelta(days=7),
            AuditEvent.action.in_(
                [
                    AuditAction.TASK_STATUS_CHANGED,
                    AuditAction.HOMEWORK_TRANSITIONED,
                    AuditAction.STUDENT_UPDATED,
                ]
            ),
        )
    )
    tasks: set[object] = set()
    homeworks: set[object] = set()
    stages = 0
    offer_students: set[str] = set()
    for event in events:
        details = event.details
        if event.action == AuditAction.TASK_STATUS_CHANGED and details.get("to") == "done":
            tasks.add(details.get("task_id"))
        elif event.action == AuditAction.HOMEWORK_TRANSITIONED and details.get("to") == "accepted":
            homeworks.add(details.get("homework_id"))
        elif event.action == AuditAction.STUDENT_UPDATED:
            fields = details.get("fields") or []
            if details.get("automatic") and "stage" in fields:
                stages += 1
            if "offer_on" in fields:
                offer_students.add(str(details.get("student_id")))
    offers = 0
    if offer_students:
        offers = (
            database.scalar(
                select(func.count()).where(
                    Student.id.in_(offer_students),
                    Student.offer_on >= week_start,
                    Student.offer_on <= week_end,
                )
            )
            or 0
        )
    return {
        "week_start": week_start,
        "week_end": week_end,
        "tasks_done": len(tasks),
        "homeworks_accepted": len(homeworks),
        "stages_passed": stages,
        "offers": offers,
    }


def list_unassigned_students(database: Session, actor: User) -> list[Student]:
    ensure_admin(actor)
    return list(
        database.scalars(
            select(Student)
            .where(Student.group_id.is_(None))
            .order_by(Student.archived_at.is_not(None), Student.name, Student.id)
        )
    )


def _student_scope(statement, actor: User, student: Student):
    if is_owner(actor):
        return statement
    same_group = (
        Student.group_id.is_(None)
        if student.group_id is None
        else Student.group_id == student.group_id
    )
    return statement.where(student_write_condition(actor), same_group)


def _refresh_or_conflict(database: Session, student: Student, rowcount: int) -> Student:
    if rowcount != 1:
        database.rollback()
        raise _conflict("version_conflict", "Student was changed by another request")
    database.refresh(student)
    return student


def update_student(
    database: Session,
    actor: User,
    student: Student,
    payload: StudentUpdate,
    now: datetime,
) -> Student:
    values = payload.model_dump(exclude={"expected_version"}, exclude_unset=True)
    if "links" in values:
        links = dict(student.links)
        for key, value in (payload.links or {}).items():
            if value is None:
                links.pop(key, None)
            else:
                links[key] = str(value)
        values["links"] = links
    statement = update(Student).where(
        Student.id == student.id,
        Student.version == payload.expected_version,
    )
    result = database.execute(
        _student_scope(statement, actor, student)
        .values(**values, version=Student.version + 1, updated_at=now)
        .execution_options(synchronize_session=False)
    )
    _refresh_or_conflict(database, student, result.rowcount)
    record_audit(
        database,
        actor=actor,
        action=AuditAction.STUDENT_UPDATED,
        target_group_id=student.group_id,
        details={"student_id": student.id, "fields": sorted(values)},
    )
    return student


def transfer_student(
    database: Session,
    actor: User,
    student: Student,
    payload: StudentTransfer,
    now: datetime,
) -> Student:
    source_id = student.group_id
    target_id = payload.target_group_id
    if source_id == target_id:
        raise _conflict("same_group", "Student is already in this group")
    target = database.get(Group, target_id)
    if target is None:
        raise ApiError(404, "not_found", "Target group not found")
    if not is_owner(actor) and target.curator_id != actor.id:
        raise ApiError(403, "forbidden", "Operation not permitted")
    # Any curator may take a student without a group into their own group; a placed student
    # moves only between groups of the same curator (or anywhere, by the owner).
    if source_id is not None and not can_update_student(actor, student):
        raise ApiError(403, "forbidden", "Operation not permitted")
    # Lock both groups in the same order as a simultaneous reverse transfer. A student
    # without a group is placed into the target group only.
    for group_id in sorted(item for item in (source_id, target_id) if item is not None):
        statement = update(Group).where(Group.id == group_id, Group.status != GroupStatus.ARCHIVED)
        if not is_owner(actor):
            statement = statement.where(Group.curator_id == actor.id)
        result = database.execute(
            statement.values(version=Group.version).execution_options(synchronize_session=False)
        )
        if result.rowcount != 1:
            database.rollback()
            raise _conflict("group_changed", "Group is archived or its curator assignment changed")
    result = database.execute(
        update(Student)
        .where(
            Student.id == student.id,
            Student.group_id.is_(None) if source_id is None else Student.group_id == source_id,
            Student.version == payload.expected_version,
        )
        .values(group_id=target_id, version=Student.version + 1, updated_at=now)
        .execution_options(synchronize_session=False)
    )
    _refresh_or_conflict(database, student, result.rowcount)
    record_audit(
        database,
        actor=actor,
        action=AuditAction.STUDENT_TRANSFERRED,
        target_group_id=target_id,
        details={"student_id": student.id, "source_group_id": source_id},
    )
    if source_id is None:
        # The creator loses the right to edit an unassigned student once another curator takes them.
        notify(
            database,
            [student.created_by_user_id],
            actor=actor,
            kind=NotificationKind.STUDENT_TAKEN,
            target_type=NotificationTarget.STUDENT,
            target_id=student.id,
            # The group belongs to another curator, so its name stays out of the message.
            title=student.name,
        )
    return student


def archive_student(
    database: Session,
    actor: User,
    student: Student,
    expected_version: int,
    now: datetime,
) -> Student:
    if student.archived_at is not None:
        raise _conflict("invalid_student_transition", "Student is already archived")
    statement = update(Student).where(
        Student.id == student.id,
        Student.version == expected_version,
        Student.archived_at.is_(None),
    )
    result = database.execute(
        _student_scope(statement, actor, student)
        .values(archived_at=now, version=Student.version + 1, updated_at=now)
        .execution_options(synchronize_session=False)
    )
    _refresh_or_conflict(database, student, result.rowcount)
    record_audit(
        database,
        actor=actor,
        action=AuditAction.STUDENT_ARCHIVED,
        target_group_id=student.group_id,
        details={"student_id": student.id},
    )
    return student


def restore_student(
    database: Session,
    actor: User,
    student: Student,
    expected_version: int,
    now: datetime,
) -> Student:
    if student.archived_at is None:
        raise _conflict("invalid_student_transition", "Student is not archived")
    statement = update(Student).where(
        Student.id == student.id,
        Student.version == expected_version,
        Student.archived_at.is_not(None),
    )
    result = database.execute(
        _student_scope(statement, actor, student)
        .values(archived_at=None, version=Student.version + 1, updated_at=now)
        .execution_options(synchronize_session=False)
    )
    _refresh_or_conflict(database, student, result.rowcount)
    record_audit(
        database,
        actor=actor,
        action=AuditAction.STUDENT_RESTORED,
        target_group_id=student.group_id,
        details={"student_id": student.id},
    )
    return student
