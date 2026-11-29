from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query, Request, status

from app.api.routes._shared import Database, MutationContext, QueryContext, SameOrigin, commit
from app.modules.auth.dependencies import request_now
from app.modules.owner_requests.schemas import (
    OwnerRequestActivityList,
    OwnerRequestActivityRead,
    OwnerRequestCommentCreate,
    OwnerRequestCreate,
    OwnerRequestList,
    OwnerRequestRead,
    OwnerRequestTransition,
    OwnerRequestUpdate,
)
from app.modules.owner_requests.service import (
    add_comment,
    create_request,
    get_request,
    list_activity,
    list_requests,
    transition_request,
    update_request,
)

router = APIRouter(prefix="/api/v1", tags=["owner-requests"])


@router.get("/owner-requests", response_model=OwnerRequestList)
def list_owner_requests_endpoint(
    database: Database,
    context: QueryContext,
    cursor: Annotated[str | None, Query(max_length=100)] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 100,
):
    items, next_cursor = list_requests(database, context.user, cursor=cursor, limit=limit)
    result = OwnerRequestList(
        items=[OwnerRequestRead.model_validate(item) for item in items], next_cursor=next_cursor
    )
    database.commit()
    return result


@router.post(
    "/owner-requests", response_model=OwnerRequestRead, status_code=status.HTTP_201_CREATED
)
def create_owner_request_endpoint(
    payload: OwnerRequestCreate, database: Database, context: MutationContext, _: SameOrigin
):
    item = create_request(database, context.user, payload)
    result = OwnerRequestRead.model_validate(item)
    commit(database)
    return result


@router.get("/owner-requests/{request_id}", response_model=OwnerRequestRead)
def get_owner_request_endpoint(request_id: str, database: Database, context: QueryContext):
    result = OwnerRequestRead.model_validate(get_request(database, context.user, request_id))
    database.commit()
    return result


@router.patch("/owner-requests/{request_id}", response_model=OwnerRequestRead)
def update_owner_request_endpoint(
    request_id: str,
    payload: OwnerRequestUpdate,
    request: Request,
    database: Database,
    context: MutationContext,
    _: SameOrigin,
):
    item = get_request(database, context.user, request_id)
    item = update_request(database, context.user, item, payload, request_now(request))
    result = OwnerRequestRead.model_validate(item)
    commit(database)
    return result


@router.post("/owner-requests/{request_id}/transition", response_model=OwnerRequestRead)
def transition_owner_request_endpoint(
    request_id: str,
    payload: OwnerRequestTransition,
    request: Request,
    database: Database,
    context: MutationContext,
    _: SameOrigin,
):
    item = get_request(database, context.user, request_id)
    item = transition_request(database, context.user, item, payload, request_now(request))
    result = OwnerRequestRead.model_validate(item)
    commit(database)
    return result


@router.get("/owner-requests/{request_id}/activity", response_model=OwnerRequestActivityList)
def list_owner_request_activity_endpoint(
    request_id: str, database: Database, context: QueryContext
):
    item = get_request(database, context.user, request_id)
    result = OwnerRequestActivityList(
        items=[
            OwnerRequestActivityRead.model_validate(entry)
            for entry in list_activity(database, item)
        ]
    )
    database.commit()
    return result


@router.post(
    "/owner-requests/{request_id}/comments",
    response_model=OwnerRequestActivityRead,
    status_code=status.HTTP_201_CREATED,
)
def add_owner_request_comment_endpoint(
    request_id: str,
    payload: OwnerRequestCommentCreate,
    database: Database,
    context: MutationContext,
    _: SameOrigin,
):
    item = get_request(database, context.user, request_id)
    entry = add_comment(database, context.user, item, payload)
    result = OwnerRequestActivityRead.model_validate(entry)
    commit(database)
    return result
