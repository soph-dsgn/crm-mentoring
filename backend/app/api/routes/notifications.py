from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query, Request

from app.api.routes._shared import Database, MutationContext, QueryContext, SameOrigin, commit
from app.modules.auth.dependencies import request_now
from app.modules.notifications.schemas import (
    MarkRead,
    NotificationList,
    NotificationRead,
    UnreadCount,
)
from app.modules.notifications.service import list_notifications, mark_read, unread_count

router = APIRouter(prefix="/api/v1", tags=["notifications"])


@router.get("/notifications", response_model=NotificationList)
def list_notifications_endpoint(
    database: Database,
    context: QueryContext,
    cursor: Annotated[str | None, Query(max_length=100)] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 30,
    unread_only: bool = False,
):
    rows, next_cursor, unread = list_notifications(
        database, context.user, cursor=cursor, limit=limit, unread_only=unread_only
    )
    items = [
        NotificationRead.model_validate(item).model_copy(update={"student_name": name})
        for item, name in rows
    ]
    database.commit()
    return NotificationList(items=items, next_cursor=next_cursor, unread_count=unread)


@router.get("/notifications/unread-count", response_model=UnreadCount)
def unread_count_endpoint(database: Database, context: QueryContext):
    result = UnreadCount(unread_count=unread_count(database, context.user))
    database.commit()
    return result


@router.post("/notifications/read", response_model=UnreadCount)
def mark_read_endpoint(
    payload: MarkRead,
    request: Request,
    database: Database,
    context: MutationContext,
    _: SameOrigin,
):
    remaining = mark_read(
        database,
        context.user,
        ids=payload.ids,
        everything=payload.all,
        now=request_now(request),
    )
    commit(database)
    return UnreadCount(unread_count=remaining)
