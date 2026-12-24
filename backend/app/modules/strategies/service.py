from __future__ import annotations

import re
from datetime import datetime

from fastapi import status
from sqlalchemy import and_, delete, exists, func, or_, select, update
from sqlalchemy.orm import Session

from app.api.errors import ApiError
from app.api.pagination import decode_cursor, encode_cursor
from app.modules.auth.authorization import (
    can_read_student,
    can_update_student,
    is_owner,
    student_write_condition,
)
from app.modules.auth.dependencies import utc_now
from app.modules.groups.models import Group
from app.modules.legacy_io.models import LegacyIdMapping
from app.modules.notifications.models import NotificationKind, NotificationTarget
from app.modules.notifications.service import (
    notify,
    owner_ids,
    responsible_curator_id,
    student_of_strategy,
)
from app.modules.strategies.models import (
    AnyaApproval,
    ApprovalStatus,
    ReviewStatus,
    Strategy,
    StrategySection,
    StrategyTask,
    StudyStatus,
    TaskHistory,
)
from app.modules.strategies.schemas import (
    ApprovalCreate,
    ApprovalTransition,
    SectionCreate,
    SectionReorder,
    SectionUpdate,
    StrategyCreate,
    TaskCreate,
    TaskMove,
    TaskStatusChange,
    TaskUpdate,
)
from app.modules.students.models import Student, StudentStage
from app.modules.users.audit import AuditAction
from app.modules.users.models import User
from app.modules.users.service import record_audit


def _not_found(resource: str) -> ApiError:
    return ApiError(status.HTTP_404_NOT_FOUND, "not_found", f"{resource} not found")


def _forbidden() -> ApiError:
    return ApiError(status.HTTP_403_FORBIDDEN, "forbidden", "Operation not permitted")


def _conflict(code: str, message: str) -> ApiError:
    return ApiError(status.HTTP_409_CONFLICT, code, message)


def get_student_for_strategy(
    database: Session, actor: User, student_id: str, *, write: bool
) -> Student:
    student = database.get(Student, student_id)
    if student is None or not can_read_student(actor, student):
        raise _not_found("Student")
    if write and not can_update_student(actor, student):
        raise _forbidden()
    return student


def get_strategy_for_student(database: Session, student_id: str) -> Strategy:
    strategy = database.scalar(select(Strategy).where(Strategy.student_id == student_id))
    if strategy is None:
        raise _not_found("Strategy")
    return strategy


def get_strategy(database: Session, actor: User, strategy_id: str, *, write: bool) -> Strategy:
    strategy = database.get(Strategy, strategy_id)
    if strategy is None:
        raise _not_found("Strategy")
    student = database.get(Student, strategy.student_id)
    if student is None or not can_read_student(actor, student):
        raise _not_found("Strategy")
    if write and not can_update_student(actor, student):
        raise _forbidden()
    return strategy


def get_section(database: Session, actor: User, section_id: str, *, write: bool) -> StrategySection:
    section = database.get(StrategySection, section_id)
    if section is None:
        raise _not_found("Strategy section")
    get_strategy(database, actor, section.strategy_id, write=write)
    return section


def get_task(database: Session, actor: User, task_id: str, *, write: bool) -> StrategyTask:
    task = database.get(StrategyTask, task_id)
    if task is None:
        raise _not_found("Strategy task")
    get_strategy(database, actor, task.strategy_id, write=write)
    return task


def _group_id(database: Session, strategy_id: str) -> str | None:
    row = database.execute(
        select(Student.group_id)
        .join(Strategy, Strategy.student_id == Student.id)
        .where(Strategy.id == strategy_id)
    ).first()
    if row is None:
        raise _not_found("Strategy")
    return row[0]


def _write_scope(strategy_id: str, actor: User):
    statement = (
        select(Strategy.id)
        .join(Student, Strategy.student_id == Student.id)
        .where(Strategy.id == strategy_id)
    )
    if not actor.is_owner:
        statement = statement.where(student_write_condition(actor))
    return exists(statement)


def _lock_strategy_write(database: Session, strategy: Strategy, actor: User) -> None:
    result = database.execute(
        update(Strategy)
        .where(Strategy.id == strategy.id, _write_scope(strategy.id, actor))
        .values(version=Strategy.version)
        .execution_options(synchronize_session=False)
    )
    if result.rowcount != 1:
        database.rollback()
        raise _conflict("curator_assignment_changed", "Curator assignment changed")


def _history(
    database: Session,
    *,
    task_id: str,
    actor: User,
    event_type: str,
    details: dict[str, object] | None = None,
) -> None:
    database.add(
        TaskHistory(
            task_id=task_id,
            actor_user_id=actor.id,
            event_type=event_type,
            details=details or {},
            created_at=utc_now(),
        )
    )


def create_strategy(
    database: Session,
    actor: User,
    student: Student,
    payload: StrategyCreate,
) -> Strategy:
    # Lock the row that grants write access: the group, or the unassigned student itself.
    if student.group_id is not None:
        statement = update(Group).where(Group.id == student.group_id)
        if not is_owner(actor):
            statement = statement.where(Group.curator_id == actor.id)
        statement = statement.values(version=Group.version)
    else:
        statement = update(Student).where(Student.id == student.id, Student.group_id.is_(None))
        if not is_owner(actor):
            statement = statement.where(Student.created_by_user_id == actor.id)
        statement = statement.values(version=Student.version)
    result = database.execute(statement.execution_options(synchronize_session=False))
    if result.rowcount != 1:
        database.rollback()
        raise _conflict("curator_assignment_changed", "Curator assignment changed")
    if database.scalar(select(Strategy.id).where(Strategy.student_id == student.id)) is not None:
        raise ApiError(
            status.HTTP_409_CONFLICT,
            "strategy_exists",
            "Student already has a strategy",
        )
    strategy = Strategy(student_id=student.id, source_metadata=payload.source_metadata)
    database.add(strategy)
    database.flush()
    record_audit(
        database,
        actor=actor,
        action=AuditAction.STRATEGY_CREATED,
        target_group_id=student.group_id,
        details={"strategy_id": strategy.id, "student_id": student.id},
    )
    return strategy


def list_sections(database: Session, strategy: Strategy) -> list[StrategySection]:
    return list(
        database.scalars(
            select(StrategySection)
            .where(StrategySection.strategy_id == strategy.id)
            .order_by(StrategySection.position, StrategySection.id)
        )
    )


def create_section(
    database: Session,
    actor: User,
    strategy: Strategy,
    payload: SectionCreate,
) -> StrategySection:
    _lock_strategy_write(database, strategy, actor)
    section = StrategySection(strategy_id=strategy.id, **payload.model_dump())
    database.add(section)
    database.flush()
    record_audit(
        database,
        actor=actor,
        action=AuditAction.SECTION_CREATED,
        target_group_id=_group_id(database, strategy.id),
        details={"strategy_id": strategy.id, "section_id": section.id},
    )
    return section


def update_section(
    database: Session,
    actor: User,
    section: StrategySection,
    payload: SectionUpdate,
    now: datetime,
) -> StrategySection:
    result = database.execute(
        update(StrategySection)
        .where(
            StrategySection.id == section.id,
            StrategySection.version == payload.expected_version,
            _write_scope(section.strategy_id, actor),
        )
        .values(title=payload.title, version=StrategySection.version + 1, updated_at=now)
        .execution_options(synchronize_session=False)
    )
    if result.rowcount != 1:
        database.rollback()
        raise _conflict("version_conflict", "Strategy section changed by another request")
    database.refresh(section)
    record_audit(
        database,
        actor=actor,
        action=AuditAction.SECTION_UPDATED,
        target_group_id=_group_id(database, section.strategy_id),
        details={"strategy_id": section.strategy_id, "section_id": section.id},
    )
    return section


def remove_section(
    database: Session, actor: User, section: StrategySection, expected_version: int
) -> None:
    strategy = get_strategy(database, actor, section.strategy_id, write=True)
    _lock_strategy_write(database, strategy, actor)
    if (
        database.scalar(
            select(StrategyTask.id).where(StrategyTask.section_id == section.id).limit(1)
        )
        is not None
    ):
        raise _conflict("section_not_empty", "Move tasks before removing the section")
    if (
        database.scalar(
            select(LegacyIdMapping.id)
            .where(
                LegacyIdMapping.entity_type == "section", LegacyIdMapping.target_id == section.id
            )
            .limit(1)
        )
        is not None
    ):
        raise _conflict("section_imported", "Section is linked to a legacy import")
    result = database.execute(
        delete(StrategySection)
        .where(
            StrategySection.id == section.id,
            StrategySection.version == expected_version,
            _write_scope(strategy.id, actor),
        )
        .execution_options(synchronize_session=False)
    )
    if result.rowcount != 1:
        database.rollback()
        raise _conflict("version_conflict", "Strategy section changed by another request")
    record_audit(
        database,
        actor=actor,
        action=AuditAction.SECTION_REMOVED,
        target_group_id=_group_id(database, strategy.id),
        details={"strategy_id": strategy.id, "section_id": section.id, "title": section.title},
    )


def reorder_sections(
    database: Session,
    actor: User,
    strategy: Strategy,
    payload: SectionReorder,
    now: datetime,
) -> list[StrategySection]:
    _lock_strategy_write(database, strategy, actor)
    sections = list_sections(database, strategy)
    item_by_id = {item.id: item for item in payload.items}
    if len(item_by_id) != len(payload.items) or set(item_by_id) != {item.id for item in sections}:
        raise ApiError(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "invalid_reorder",
            "Reorder must include every section exactly once",
        )
    if len({item.position for item in payload.items}) != len(payload.items):
        raise ApiError(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "invalid_reorder",
            "Section positions must be unique",
        )
    temporary_base = max(
        [section.position for section in sections] + [item.position for item in payload.items] + [0]
    ) + len(sections)
    for index, section in enumerate(sections, start=1):
        item = item_by_id[section.id]
        result = database.execute(
            update(StrategySection)
            .where(
                StrategySection.id == section.id, StrategySection.version == item.expected_version
            )
            .values(
                position=temporary_base + index,
                version=StrategySection.version + 1,
                updated_at=now,
            )
            .execution_options(synchronize_session=False)
        )
        if result.rowcount != 1:
            database.rollback()
            raise _conflict("version_conflict", "Strategy section changed by another request")
    database.flush()
    for section in sections:
        database.execute(
            update(StrategySection)
            .where(StrategySection.id == section.id)
            .values(position=item_by_id[section.id].position)
        )
    record_audit(
        database,
        actor=actor,
        action=AuditAction.SECTIONS_REORDERED,
        target_group_id=_group_id(database, strategy.id),
        details={"strategy_id": strategy.id, "section_ids": sorted(item_by_id)},
    )
    database.flush()
    database.expire_all()
    return list_sections(database, strategy)


def create_task(
    database: Session,
    actor: User,
    section: StrategySection,
    payload: TaskCreate,
) -> StrategyTask:
    strategy = database.get(Strategy, section.strategy_id)
    if strategy is None:
        raise _not_found("Strategy")
    _lock_strategy_write(database, strategy, actor)
    values = payload.model_dump()
    values["links"] = {key: str(value) for key, value in payload.links.items()}
    if database.scalar(select(StrategySection.id).where(StrategySection.id == section.id)) is None:
        raise _conflict("version_conflict", "Strategy section was removed")
    task = StrategyTask(strategy_id=section.strategy_id, section_id=section.id, **values)
    database.add(task)
    database.flush()
    _history(database, task_id=task.id, actor=actor, event_type="task_created")
    record_audit(
        database,
        actor=actor,
        action=AuditAction.TASK_CREATED,
        target_group_id=_group_id(database, task.strategy_id),
        details={"strategy_id": task.strategy_id, "section_id": section.id, "task_id": task.id},
    )
    return task


def list_tasks(
    database: Session, section: StrategySection, *, include_archived: bool
) -> list[StrategyTask]:
    statement = select(StrategyTask).where(StrategyTask.section_id == section.id)
    if not include_archived:
        statement = statement.where(StrategyTask.archived_at.is_(None))
    return list(database.scalars(statement.order_by(StrategyTask.position, StrategyTask.id)))


def reorder_tasks(
    database: Session,
    actor: User,
    section: StrategySection,
    payload: SectionReorder,
    now: datetime,
) -> list[StrategyTask]:
    strategy = database.get(Strategy, section.strategy_id)
    if strategy is None:
        raise _not_found("Strategy")
    _lock_strategy_write(database, strategy, actor)
    tasks = list_tasks(database, section, include_archived=True)
    item_by_id = {item.id: item for item in payload.items}
    if len(item_by_id) != len(payload.items) or set(item_by_id) != {item.id for item in tasks}:
        raise ApiError(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "invalid_reorder",
            "Reorder must include every task exactly once",
        )
    if len({item.position for item in payload.items}) != len(payload.items):
        raise ApiError(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "invalid_reorder",
            "Task positions must be unique",
        )
    temporary_base = max(
        [task.position for task in tasks] + [item.position for item in payload.items] + [0]
    ) + len(tasks)
    for index, task in enumerate(tasks, start=1):
        item = item_by_id[task.id]
        result = database.execute(
            update(StrategyTask)
            .where(StrategyTask.id == task.id, StrategyTask.version == item.expected_version)
            .values(
                position=temporary_base + index,
                version=StrategyTask.version + 1,
                updated_at=now,
            )
            .execution_options(synchronize_session=False)
        )
        if result.rowcount != 1:
            database.rollback()
            raise _conflict("version_conflict", "Strategy task changed by another request")
    database.flush()
    for task in tasks:
        database.execute(
            update(StrategyTask)
            .where(StrategyTask.id == task.id)
            .values(position=item_by_id[task.id].position)
        )
        _history(
            database,
            task_id=task.id,
            actor=actor,
            event_type="task_reordered",
            details={"position": item_by_id[task.id].position},
        )
    record_audit(
        database,
        actor=actor,
        action=AuditAction.TASK_UPDATED,
        target_group_id=_group_id(database, section.strategy_id),
        details={"section_id": section.id, "task_ids": sorted(item_by_id), "fields": ["position"]},
    )
    database.flush()
    database.expire_all()
    return list_tasks(database, section, include_archived=True)


def _update_task_row(
    database: Session,
    actor: User,
    task: StrategyTask,
    expected_version: int,
    values: dict[str, object],
    now: datetime,
    *,
    require_review_unlocked: bool = False,
) -> StrategyTask:
    statement = update(StrategyTask).where(
        StrategyTask.id == task.id,
        StrategyTask.version == expected_version,
        _write_scope(task.strategy_id, actor),
    )
    if require_review_unlocked:
        statement = statement.where(
            StrategyTask.review_status.notin_([ReviewStatus.PENDING, ReviewStatus.REVISION])
        )
    result = database.execute(
        statement.values(
            **values, version=StrategyTask.version + 1, updated_at=now
        ).execution_options(synchronize_session=False)
    )
    if result.rowcount != 1:
        database.rollback()
        raise _conflict("version_conflict", "Strategy task changed by another request")
    database.refresh(task)
    return task


def move_task(
    database: Session, actor: User, task: StrategyTask, payload: TaskMove, now: datetime
) -> StrategyTask:
    strategy = get_strategy(database, actor, task.strategy_id, write=True)
    _lock_strategy_write(database, strategy, actor)
    database.refresh(task)
    if task.version != payload.expected_version:
        raise _conflict("version_conflict", "Strategy task changed by another request")
    if task.archived_at is not None:
        raise _conflict("task_archived", "Restore the task before moving it")
    if task.review_status in {ReviewStatus.PENDING, ReviewStatus.REVISION}:
        raise _conflict("homework_review_pending", "Task is locked during homework review")
    target = database.scalar(
        select(StrategySection).where(
            StrategySection.id == payload.target_section_id,
            StrategySection.strategy_id == strategy.id,
        )
    )
    if target is None:
        raise _not_found("Target strategy section")
    if target.id == task.section_id:
        return task
    max_position = database.scalar(
        select(func.max(StrategyTask.position)).where(StrategyTask.section_id == target.id)
    )
    position = 0 if max_position is None else max_position + 1
    if position > 10_000:
        raise _conflict("position_limit", "Reorder tasks in the destination before moving")
    details = {"source_section_id": task.section_id, "target_section_id": target.id}
    _update_task_row(
        database,
        actor,
        task,
        payload.expected_version,
        {"section_id": target.id, "position": position},
        now,
        require_review_unlocked=True,
    )
    _history(database, task_id=task.id, actor=actor, event_type="task_moved", details=details)
    record_audit(
        database,
        actor=actor,
        action=AuditAction.TASK_MOVED,
        target_group_id=_group_id(database, strategy.id),
        details={"task_id": task.id, **details},
    )
    return task


def update_task(
    database: Session,
    actor: User,
    task: StrategyTask,
    payload: TaskUpdate,
    now: datetime,
) -> StrategyTask:
    if task.archived_at is not None:
        raise _conflict("task_archived", "Restore the task before editing it")
    values = payload.model_dump(exclude={"expected_version"}, exclude_unset=True)
    if "links" in values:
        values["links"] = {key: str(value) for key, value in payload.links.items()}
    _update_task_row(database, actor, task, payload.expected_version, values, now)
    _history(
        database,
        task_id=task.id,
        actor=actor,
        event_type="task_updated",
        details={"fields": sorted(values)},
    )
    record_audit(
        database,
        actor=actor,
        action=AuditAction.TASK_UPDATED,
        target_group_id=_group_id(database, task.strategy_id),
        details={"task_id": task.id, "fields": sorted(values)},
    )
    return task


STAGE_ORDER = (
    StudentStage.START,
    StudentStage.TRAINING,
    StudentStage.PORTFOLIO,
    StudentStage.SEARCH,
)
_STAGE_NUMBER = re.compile(r"^\s*0?([1-4])(?!\d)")


def _stage_of_section(title: str) -> StudentStage | None:
    """Base sections are titled «01 Введение» … «04 Отклики»; custom ones belong to no stage."""
    match = _STAGE_NUMBER.match(title)
    return STAGE_ORDER[int(match.group(1)) - 1] if match else None


def advance_stage_if_complete(
    database: Session,
    actor: User,
    strategy_id: str,
    now: datetime,
    completed_section_ids: set[str],
) -> None:
    """Move the student to the next stage once every task of the current stage is done.

    Runs only when an open task of the current stage is completed or archived, so a stage the
    curator set by hand stays until the next such task is closed.
    """
    student = database.scalar(
        select(Student)
        .join(Strategy, Strategy.student_id == Student.id)
        .where(Strategy.id == strategy_id)
    )
    if student is None or student.archived_at is not None or student.stage_known is False:
        return
    current = student.stage
    if current is StudentStage.SEARCH:
        return
    section_ids = [
        section.id
        for section in database.scalars(
            select(StrategySection).where(StrategySection.strategy_id == strategy_id)
        )
        if _stage_of_section(section.title) is current
    ]
    if not completed_section_ids.intersection(section_ids):
        return
    statuses = list(
        database.scalars(
            select(StrategyTask.study_status).where(
                StrategyTask.section_id.in_(section_ids), StrategyTask.archived_at.is_(None)
            )
        )
    )
    if not statuses or any(status is not StudyStatus.DONE for status in statuses):
        return
    following = STAGE_ORDER[STAGE_ORDER.index(current) + 1]
    result = database.execute(
        update(Student)
        .where(Student.id == student.id, Student.stage == current)
        .values(stage=following, version=Student.version + 1, updated_at=now)
        .execution_options(synchronize_session=False)
    )
    if result.rowcount != 1:
        return
    record_audit(
        database,
        actor=actor,
        action=AuditAction.STUDENT_UPDATED,
        target_group_id=student.group_id,
        details={
            "student_id": student.id,
            "fields": ["stage"],
            "automatic": True,
            "from": current.value,
            "to": following.value,
        },
    )


STUDY_TRANSITIONS = {
    StudyStatus.NOT_STARTED: {StudyStatus.IN_PROGRESS, StudyStatus.HOLD, StudyStatus.DONE},
    StudyStatus.IN_PROGRESS: {StudyStatus.NOT_STARTED, StudyStatus.HOLD, StudyStatus.DONE},
    StudyStatus.HOLD: {StudyStatus.NOT_STARTED, StudyStatus.IN_PROGRESS, StudyStatus.DONE},
    StudyStatus.DONE: {StudyStatus.IN_PROGRESS},
}


def change_task_status(
    database: Session,
    actor: User,
    task: StrategyTask,
    payload: TaskStatusChange,
    now: datetime,
) -> StrategyTask:
    if task.archived_at is not None:
        raise _conflict("task_archived", "Restore the task before changing its status")
    if task.review_status in {ReviewStatus.PENDING, ReviewStatus.REVISION}:
        raise _conflict("homework_review_pending", "Study status is locked during homework review")
    if payload.study_status not in STUDY_TRANSITIONS[task.study_status]:
        raise _conflict("invalid_status_transition", "Study status transition is not allowed")
    previous = task.study_status
    _update_task_row(
        database,
        actor,
        task,
        payload.expected_version,
        {"study_status": payload.study_status},
        now,
        require_review_unlocked=True,
    )
    _history(
        database,
        task_id=task.id,
        actor=actor,
        event_type="study_status_changed",
        details={"from": previous.value, "to": payload.study_status.value},
    )
    record_audit(
        database,
        actor=actor,
        action=AuditAction.TASK_STATUS_CHANGED,
        target_group_id=_group_id(database, task.strategy_id),
        details={"task_id": task.id, "from": previous.value, "to": payload.study_status.value},
    )
    if payload.study_status is StudyStatus.DONE:
        advance_stage_if_complete(database, actor, task.strategy_id, now, {task.section_id})
    return task


def set_task_archived(
    database: Session,
    actor: User,
    task: StrategyTask,
    expected_version: int,
    now: datetime,
    *,
    archived: bool,
) -> StrategyTask:
    if archived == (task.archived_at is not None):
        raise _conflict(
            "invalid_task_transition",
            "Task is already archived" if archived else "Task is not archived",
        )
    _update_task_row(
        database,
        actor,
        task,
        expected_version,
        {"archived_at": now if archived else None},
        now,
    )
    event_type = "task_archived" if archived else "task_restored"
    _history(database, task_id=task.id, actor=actor, event_type=event_type)
    record_audit(
        database,
        actor=actor,
        action=AuditAction.TASK_ARCHIVED if archived else AuditAction.TASK_RESTORED,
        target_group_id=_group_id(database, task.strategy_id),
        details={"task_id": task.id},
    )
    # Archiving the last open task of a stage finishes it just like completing that task.
    if archived and task.study_status is not StudyStatus.DONE:
        advance_stage_if_complete(database, actor, task.strategy_id, now, {task.section_id})
    return task


def delete_task(
    database: Session,
    actor: User,
    task: StrategyTask,
    expected_version: int,
) -> None:
    """Permanently delete an archived task that no homework snapshot refers to."""
    if task.archived_at is None:
        raise _conflict("task_not_archived", "Move the task to the archive before deleting it")
    strategy = database.get(Strategy, task.strategy_id)
    if strategy is None:
        raise _not_found("Strategy")
    _lock_strategy_write(database, strategy, actor)
    if task.version != expected_version:
        database.rollback()
        raise _conflict("version_conflict", "Task changed by another request")
    from app.modules.homeworks.models import HomeworkItem  # local: homeworks depend on strategies

    if database.scalar(select(HomeworkItem.id).where(HomeworkItem.task_id == task.id).limit(1)):
        raise _conflict("task_in_homework", "Task is part of a homework history")
    group_id = _group_id(database, task.strategy_id)
    history = database.scalars(
        select(TaskHistory).where(TaskHistory.task_id == task.id).order_by(TaskHistory.created_at)
    ).all()
    # The append-only audit log keeps what the task and its history were.
    details = {
        "task_id": task.id,
        "strategy_id": task.strategy_id,
        "title": task.title,
        "description": task.description,
        "study_status": task.study_status.value,
        "history": [
            {
                "event_type": item.event_type,
                "actor_user_id": item.actor_user_id,
                "created_at": item.created_at.isoformat(),
                "details": item.details,
            }
            for item in history
        ],
    }
    database.execute(delete(AnyaApproval).where(AnyaApproval.task_id == task.id))
    database.execute(delete(TaskHistory).where(TaskHistory.task_id == task.id))
    database.execute(
        delete(StrategyTask).where(
            StrategyTask.id == task.id, StrategyTask.version == expected_version
        )
    )
    record_audit(
        database,
        actor=actor,
        action=AuditAction.TASK_DELETED,
        target_group_id=group_id,
        details=details,
    )


def list_history(
    database: Session,
    task: StrategyTask,
    *,
    cursor: str | None,
    limit: int,
) -> tuple[list[TaskHistory], str | None]:
    statement = select(TaskHistory).where(TaskHistory.task_id == task.id)
    cursor_id = decode_cursor(cursor)
    if cursor_id is not None:
        cursor_row = database.get(TaskHistory, cursor_id)
        if cursor_row is None or cursor_row.task_id != task.id:
            raise ApiError(
                status.HTTP_422_UNPROCESSABLE_CONTENT,
                "invalid_cursor",
                "Pagination cursor is invalid",
            )
        statement = statement.where(
            or_(
                TaskHistory.created_at > cursor_row.created_at,
                and_(
                    TaskHistory.created_at == cursor_row.created_at,
                    TaskHistory.id > cursor_row.id,
                ),
            )
        )
    rows = list(
        database.scalars(
            statement.order_by(TaskHistory.created_at, TaskHistory.id).limit(limit + 1)
        )
    )
    has_more = len(rows) > limit
    items = rows[:limit]
    return items, encode_cursor(items[-1].id) if has_more else None


def list_approvals(
    database: Session, strategy: Strategy, *, cursor: str | None, limit: int
) -> tuple[list[AnyaApproval], str | None]:
    statement = (
        select(AnyaApproval)
        .join(StrategyTask, StrategyTask.id == AnyaApproval.task_id)
        .where(StrategyTask.strategy_id == strategy.id)
    )
    cursor_id = decode_cursor(cursor)
    if cursor_id is not None:
        statement = statement.where(AnyaApproval.id > cursor_id)
    rows = list(database.scalars(statement.order_by(AnyaApproval.id).limit(limit + 1)))
    items = rows[:limit]
    return items, encode_cursor(items[-1].id) if len(rows) > limit else None


def get_approval(database: Session, task: StrategyTask) -> AnyaApproval:
    approval = database.scalar(select(AnyaApproval).where(AnyaApproval.task_id == task.id))
    if approval is None:
        raise _not_found("Anya approval")
    return approval


def create_approval(
    database: Session,
    actor: User,
    task: StrategyTask,
    payload: ApprovalCreate,
) -> AnyaApproval:
    if database.scalar(select(AnyaApproval.id).where(AnyaApproval.task_id == task.id)) is not None:
        raise _conflict("approval_exists", "Task already has an approval")
    strategy = database.get(Strategy, task.strategy_id)
    if strategy is None:
        raise _not_found("Strategy")
    _lock_strategy_write(database, strategy, actor)
    # Creating an approval is the handoff itself: the task lands straight in Anya's queue.
    approval = AnyaApproval(task_id=task.id, status=ApprovalStatus.SENT, comment=payload.comment)
    database.add(approval)
    database.flush()
    _history(database, task_id=task.id, actor=actor, event_type="approval_created")
    record_audit(
        database,
        actor=actor,
        action=AuditAction.APPROVAL_CREATED,
        target_group_id=_group_id(database, task.strategy_id),
        details={"task_id": task.id, "approval_id": approval.id},
    )
    notify(
        database,
        owner_ids(database),
        actor=actor,
        kind=NotificationKind.APPROVAL_SENT,
        target_type=NotificationTarget.TASK,
        target_id=task.id,
        title=task.title,
        student_id=strategy.student_id,
        details={"comment": payload.comment[:200]} if payload.comment else {},
    )
    return approval


# Curators hand a task over, withdraw it before review starts and resubmit after revision.
CURATOR_APPROVAL_TRANSITIONS = {
    ApprovalStatus.TO_SEND: {ApprovalStatus.SENT},
    ApprovalStatus.SENT: {ApprovalStatus.TO_SEND},
    ApprovalStatus.REVIEWING: set(),
    ApprovalStatus.REVISION: {ApprovalStatus.SENT},
    ApprovalStatus.APPROVED: set(),
}
# Review decisions belong to the owner (Anya) only.
OWNER_APPROVAL_TRANSITIONS = {
    ApprovalStatus.TO_SEND: set(),
    ApprovalStatus.SENT: {
        ApprovalStatus.REVIEWING,
        ApprovalStatus.REVISION,
        ApprovalStatus.APPROVED,
    },
    ApprovalStatus.REVIEWING: {ApprovalStatus.REVISION, ApprovalStatus.APPROVED},
    ApprovalStatus.REVISION: set(),
    ApprovalStatus.APPROVED: {ApprovalStatus.REVISION},
}


def transition_approval(
    database: Session,
    actor: User,
    task: StrategyTask,
    approval: AnyaApproval,
    payload: ApprovalTransition,
    now: datetime,
) -> AnyaApproval:
    curator_allowed = CURATOR_APPROVAL_TRANSITIONS[approval.status]
    owner_allowed = curator_allowed | OWNER_APPROVAL_TRANSITIONS[approval.status]
    if not is_owner(actor) and payload.status not in curator_allowed:
        raise ApiError(
            status.HTTP_403_FORBIDDEN,
            "approval_owner_only",
            "Only the owner can review approvals",
        )
    if payload.status not in owner_allowed:
        raise _conflict("invalid_approval_transition", "Approval transition is not allowed")
    if payload.status is ApprovalStatus.REVISION and not (payload.comment or "").strip():
        raise ApiError(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "approval_comment_required",
            "Describe the requested changes",
        )
    previous = approval.status
    values: dict[str, object] = {"status": payload.status}
    if payload.comment is not None:
        values["comment"] = payload.comment
    result = database.execute(
        update(AnyaApproval)
        .where(
            AnyaApproval.id == approval.id,
            AnyaApproval.version == payload.expected_version,
            _write_scope(task.strategy_id, actor),
        )
        .values(**values, version=AnyaApproval.version + 1, updated_at=now)
        .execution_options(synchronize_session=False)
    )
    if result.rowcount != 1:
        database.rollback()
        raise _conflict("version_conflict", "Approval changed by another request")
    database.refresh(approval)
    _history(
        database,
        task_id=task.id,
        actor=actor,
        event_type="approval_changed",
        details={
            "from": previous.value,
            "to": payload.status.value,
            **({"comment": payload.comment} if payload.comment else {}),
        },
    )
    record_audit(
        database,
        actor=actor,
        action=AuditAction.APPROVAL_CHANGED,
        target_group_id=_group_id(database, task.strategy_id),
        details={"task_id": task.id, "from": previous.value, "to": payload.status.value},
    )
    _notify_approval_change(database, actor, task, payload)
    return approval


def _notify_approval_change(
    database: Session, actor: User, task: StrategyTask, payload: ApprovalTransition
) -> None:
    student = student_of_strategy(database, task.strategy_id)
    comment = {"comment": payload.comment[:200]} if payload.comment else {}
    common = {
        "actor": actor,
        "target_type": NotificationTarget.TASK,
        "target_id": task.id,
        "title": task.title,
        "student_id": student.id if student else None,
    }
    if payload.status is ApprovalStatus.SENT:
        notify(
            database,
            owner_ids(database),
            kind=NotificationKind.APPROVAL_SENT,
            details={"resubmitted": True, **comment},
            **common,
        )
    elif payload.status in (ApprovalStatus.REVISION, ApprovalStatus.APPROVED) and student:
        notify(
            database,
            [responsible_curator_id(database, student)],
            kind=NotificationKind.APPROVAL_DECIDED,
            details={"status": payload.status.value, **comment},
            **common,
        )
