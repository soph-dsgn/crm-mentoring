"""Strategy templates: save a strategy outline once, start other students from it."""

from __future__ import annotations

from datetime import datetime

from fastapi import status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.errors import ApiError
from app.modules.auth.authorization import can_read_student, is_owner
from app.modules.strategies.models import (
    ReviewStatus,
    Strategy,
    StrategySection,
    StrategyTask,
    StrategyTemplate,
    StudyStatus,
    TaskHistory,
)
from app.modules.strategies.schemas import StrategyCreate, TemplateSection
from app.modules.strategies.service import _lock_strategy_write, create_strategy
from app.modules.students.models import Student
from app.modules.users.audit import AuditAction
from app.modules.users.models import User
from app.modules.users.service import ensure_admin, record_audit

MAX_TEMPLATE_TASKS = 2000


def _not_found(resource: str) -> ApiError:
    return ApiError(status.HTTP_404_NOT_FOUND, "not_found", f"{resource} not found")


def strategy_outline(database: Session, strategy_id: str) -> list[dict[str, object]]:
    """Sections in order with their live tasks; progress, reviews and dates are left out."""
    sections = database.scalars(
        select(StrategySection)
        .where(StrategySection.strategy_id == strategy_id)
        .order_by(StrategySection.position, StrategySection.id)
    ).all()
    tasks = database.scalars(
        select(StrategyTask)
        .where(StrategyTask.strategy_id == strategy_id, StrategyTask.archived_at.is_(None))
        .order_by(StrategyTask.position, StrategyTask.id)
    ).all()
    by_section: dict[str, list[dict[str, object]]] = {section.id: [] for section in sections}
    for task in tasks:
        by_section.setdefault(task.section_id, []).append(
            {
                "title": task.title,
                "description": task.description,
                "period_text": task.period_text,
                "materials": list(task.materials),
                "priority": task.priority,
            }
        )
    return [{"title": section.title, "tasks": by_section[section.id]} for section in sections]


def _task_count(sections: list[dict[str, object]]) -> int:
    return sum(len(section["tasks"]) for section in sections)  # type: ignore[arg-type]


def list_templates(database: Session, actor: User) -> list[StrategyTemplate]:
    ensure_admin(actor)
    return list(
        database.scalars(
            select(StrategyTemplate).order_by(StrategyTemplate.name, StrategyTemplate.created_at)
        )
    )


def get_template(database: Session, actor: User, template_id: str) -> StrategyTemplate:
    ensure_admin(actor)
    template = database.get(StrategyTemplate, template_id)
    if template is None:
        raise _not_found("Strategy template")
    return template


def create_template(
    database: Session, actor: User, strategy: Strategy, name: str
) -> StrategyTemplate:
    ensure_admin(actor)
    sections = strategy_outline(database, strategy.id)
    count = _task_count(sections)
    if count == 0:
        raise ApiError(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "strategy_empty", "Strategy has no tasks"
        )
    if count > MAX_TEMPLATE_TASKS:
        raise ApiError(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "template_too_large", "Too many tasks"
        )
    template = StrategyTemplate(name=name, sections=sections, author_user_id=actor.id)
    database.add(template)
    database.flush()
    record_audit(
        database,
        actor=actor,
        action=AuditAction.STRATEGY_TEMPLATE_CREATED,
        details={"template_id": template.id, "strategy_id": strategy.id, "tasks": count},
    )
    return template


def delete_template(database: Session, actor: User, template: StrategyTemplate) -> None:
    """Templates are shared by everyone; only the author or the owner may remove one."""
    if template.author_user_id != actor.id and not is_owner(actor):
        raise ApiError(status.HTTP_403_FORBIDDEN, "forbidden", "Operation not permitted")
    record_audit(
        database,
        actor=actor,
        action=AuditAction.STRATEGY_TEMPLATE_DELETED,
        details={"template_id": template.id, "name": template.name},
    )
    database.delete(template)
    database.flush()


def source_outline(
    database: Session,
    actor: User,
    *,
    template_id: str | None,
    source_student_id: str | None,
) -> tuple[list[dict[str, object]], dict[str, object]]:
    if template_id is not None:
        template = get_template(database, actor, template_id)
        return template.sections, {"template_id": template.id, "name": template.name}
    source = database.get(Student, source_student_id)
    if source is None or not can_read_student(actor, source):
        raise _not_found("Source student")
    strategy = database.scalar(select(Strategy).where(Strategy.student_id == source.id))
    sections = strategy_outline(database, strategy.id) if strategy else []
    return sections, {"source_student_id": source.id}


def apply_outline(
    database: Session,
    actor: User,
    student: Student,
    sections: list[dict[str, object]],
    origin: dict[str, object],
    now: datetime,
) -> tuple[Strategy, int, int]:
    """Fill an empty strategy in one transaction, as the Notion import does."""
    outline = [TemplateSection.model_validate(section) for section in sections]
    if not any(section.tasks for section in outline):
        raise ApiError(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "template_empty", "Template has no tasks"
        )
    strategy = database.scalar(select(Strategy).where(Strategy.student_id == student.id))
    if strategy is None:
        strategy = create_strategy(database, actor, student, StrategyCreate())
    else:
        _lock_strategy_write(database, strategy, actor)
        if database.scalar(
            select(StrategyTask.id).where(StrategyTask.strategy_id == strategy.id).limit(1)
        ):
            raise ApiError(
                status.HTTP_409_CONFLICT, "strategy_not_empty", "Strategy already has tasks"
            )
    existing = list(
        database.scalars(
            select(StrategySection)
            .where(StrategySection.strategy_id == strategy.id)
            .order_by(StrategySection.position)
        )
    )
    by_title = {section.title.strip().casefold(): section for section in existing}
    next_position = max((section.position for section in existing), default=-1) + 1
    task_count = 0
    used_sections = 0
    for source_section in outline:
        key = source_section.title.strip().casefold()
        section = by_title.get(key)
        if section is None:
            if not source_section.tasks:
                continue
            section = StrategySection(
                strategy_id=strategy.id, title=source_section.title, position=next_position
            )
            next_position += 1
            database.add(section)
            database.flush()
            by_title[key] = section
        if source_section.tasks:
            used_sections += 1
        for position, item in enumerate(source_section.tasks):
            primary = next(
                (link for link in item.materials if link.startswith(("http://", "https://"))),
                None,
            )
            task = StrategyTask(
                strategy_id=strategy.id,
                section_id=section.id,
                title=item.title,
                description=item.description,
                materials=list(item.materials),
                links={"primary": primary} if primary else {},
                period_text=item.period_text,
                priority=item.priority,
                position=position,
                study_status=StudyStatus.NOT_STARTED,
                review_status=ReviewStatus.NONE,
            )
            database.add(task)
            database.flush()
            database.add(
                TaskHistory(
                    task_id=task.id,
                    actor_user_id=actor.id,
                    event_type="task_created",
                    details={"source": "template", **origin},
                    created_at=now,
                )
            )
            task_count += 1
    metadata = dict(strategy.source_metadata or {})
    metadata["template"] = {**origin, "applied_at": now.isoformat(), "tasks": task_count}
    strategy.source_metadata = metadata
    record_audit(
        database,
        actor=actor,
        action=AuditAction.STRATEGY_TEMPLATE_APPLIED,
        target_group_id=student.group_id,
        details={
            "strategy_id": strategy.id,
            "student_id": student.id,
            "tasks": task_count,
            **origin,
        },
    )
    return strategy, used_sections, task_count
