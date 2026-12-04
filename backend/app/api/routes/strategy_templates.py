from __future__ import annotations

from fastapi import APIRouter, Request, Response, status
from sqlalchemy.exc import IntegrityError

from app.api.errors import ApiError
from app.api.routes._shared import (
    Database,
    MutationContext,
    QueryContext,
    SameOrigin,
    commit,
    raise_integrity_conflict,
)
from app.modules.auth.dependencies import request_now
from app.modules.strategies.schemas import (
    StrategyRead,
    StrategyTemplateApply,
    StrategyTemplateApplyResult,
    StrategyTemplateCreate,
    StrategyTemplateRead,
)
from app.modules.strategies.service import get_strategy, get_student_for_strategy
from app.modules.strategies.templates import (
    apply_outline,
    create_template,
    delete_template,
    get_template,
    list_templates,
    source_outline,
)

router = APIRouter(prefix="/api/v1", tags=["strategy-templates"])


@router.get("/strategy-templates", response_model=list[StrategyTemplateRead])
def list_templates_endpoint(database: Database, context: QueryContext):
    items = [
        StrategyTemplateRead.model_validate(item) for item in list_templates(database, context.user)
    ]
    database.commit()
    return items


@router.post(
    "/strategies/{strategy_id}/templates",
    response_model=StrategyTemplateRead,
    status_code=status.HTTP_201_CREATED,
)
def create_template_endpoint(
    strategy_id: str,
    payload: StrategyTemplateCreate,
    database: Database,
    context: MutationContext,
    _: SameOrigin,
):
    strategy = get_strategy(database, context.user, strategy_id, write=False)
    template = create_template(database, context.user, strategy, payload.name)
    commit(database)
    database.refresh(template)
    return StrategyTemplateRead.model_validate(template)


@router.delete("/strategy-templates/{template_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_template_endpoint(
    template_id: str,
    database: Database,
    context: MutationContext,
    _: SameOrigin,
) -> Response:
    template = get_template(database, context.user, template_id)
    delete_template(database, context.user, template)
    commit(database)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/students/{student_id}/strategy-template",
    response_model=StrategyTemplateApplyResult,
    status_code=status.HTTP_201_CREATED,
)
def apply_template_endpoint(
    student_id: str,
    payload: StrategyTemplateApply,
    request: Request,
    database: Database,
    context: MutationContext,
    _: SameOrigin,
):
    student = get_student_for_strategy(database, context.user, student_id, write=True)
    if payload.source_student_id == student.id:
        raise ApiError(422, "same_student", "Pick another student to copy from")
    sections, origin = source_outline(
        database,
        context.user,
        template_id=payload.template_id,
        source_student_id=payload.source_student_id,
    )
    try:
        strategy, section_count, task_count = apply_outline(
            database, context.user, student, sections, origin, request_now(request)
        )
    except IntegrityError as error:
        raise_integrity_conflict(database, error)
    commit(database)
    database.refresh(strategy)
    return StrategyTemplateApplyResult(
        strategy=StrategyRead.model_validate(strategy),
        section_count=section_count,
        task_count=task_count,
    )
