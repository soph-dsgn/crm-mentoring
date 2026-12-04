"""Bulk read of the curator workspace: a page of students with their learning data.

The workspace used to fetch every student with about ten requests (strategy, sections, tasks per
section, approvals, meetings, homeworks). This read returns the same records for a page of
students with a fixed number of queries per page.
"""

from __future__ import annotations

from collections import defaultdict

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.errors import ApiError
from app.api.pagination import decode_cursor, encode_cursor
from app.modules.auth.authorization import is_owner, student_read_condition
from app.modules.homeworks.models import Homework, HomeworkItem
from app.modules.meetings.models import Meeting
from app.modules.strategies.models import AnyaApproval, Strategy, StrategySection, StrategyTask
from app.modules.students.models import Student
from app.modules.users.models import User
from app.modules.users.service import ensure_admin
from app.modules.workspace.schemas import WorkspaceStudentBundle


def list_workspace_bundles(
    database: Session, actor: User, *, cursor: str | None, limit: int
) -> tuple[list[WorkspaceStudentBundle], str | None]:
    # The owner reads everyone, a curator their own students and those without a group
    # (see can_read_student); students have their cabinet.
    ensure_admin(actor)
    statement = select(Student.id).order_by(Student.id)
    if not is_owner(actor):
        statement = statement.where(student_read_condition(actor))
    cursor_id = decode_cursor(cursor)
    if cursor_id is not None:
        if database.get(Student, cursor_id) is None:
            raise ApiError(422, "invalid_cursor", "Pagination cursor is invalid")
        statement = statement.where(Student.id > cursor_id)
    student_ids = list(database.scalars(statement.limit(limit + 1)))
    next_cursor = encode_cursor(student_ids[limit - 1]) if len(student_ids) > limit else None
    student_ids = student_ids[:limit]
    if not student_ids:
        return [], None

    strategies = {
        strategy.student_id: strategy
        for strategy in database.scalars(
            select(Strategy).where(Strategy.student_id.in_(student_ids))
        )
    }
    strategy_ids = [strategy.id for strategy in strategies.values()]

    sections: dict[str, list[StrategySection]] = defaultdict(list)
    tasks: dict[str, list[StrategyTask]] = defaultdict(list)
    approvals: dict[str, list[AnyaApproval]] = defaultdict(list)
    homeworks: dict[str, list[Homework]] = defaultdict(list)
    if strategy_ids:
        for section in database.scalars(
            select(StrategySection)
            .where(StrategySection.strategy_id.in_(strategy_ids))
            .order_by(StrategySection.position, StrategySection.id)
        ):
            sections[section.strategy_id].append(section)
        # Archived tasks are included: the strategy shows them in its archive block.
        for task in database.scalars(
            select(StrategyTask)
            .where(StrategyTask.strategy_id.in_(strategy_ids))
            .order_by(StrategyTask.position, StrategyTask.id)
        ):
            tasks[task.strategy_id].append(task)
        for approval, strategy_id in database.execute(
            select(AnyaApproval, StrategyTask.strategy_id)
            .join(StrategyTask, StrategyTask.id == AnyaApproval.task_id)
            .where(StrategyTask.strategy_id.in_(strategy_ids))
            .order_by(AnyaApproval.id)
        ):
            approvals[strategy_id].append(approval)
        for homework in database.scalars(
            select(Homework)
            .options(selectinload(Homework.items).selectinload(HomeworkItem.task))
            .where(Homework.strategy_id.in_(strategy_ids))
            .order_by(Homework.created_at.desc(), Homework.id)
        ):
            homeworks[homework.strategy_id].append(homework)

    meetings: dict[str, list[Meeting]] = defaultdict(list)
    for meeting in database.scalars(
        select(Meeting)
        .where(Meeting.student_id.in_(student_ids))
        .order_by(Meeting.date.desc(), Meeting.id)
    ):
        meetings[meeting.student_id].append(meeting)

    bundles = []
    for student_id in student_ids:
        strategy = strategies.get(student_id)
        key = strategy.id if strategy else ""
        bundles.append(
            WorkspaceStudentBundle.model_validate(
                {
                    "student_id": student_id,
                    "strategy": strategy,
                    "sections": sections.get(key, []),
                    "tasks": tasks.get(key, []),
                    "approvals": approvals.get(key, []),
                    "meetings": meetings.get(student_id, []),
                    "homeworks": homeworks.get(key, []),
                },
                from_attributes=True,
            )
        )
    return bundles, next_cursor
