from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query

from app.api.routes._shared import Database, QueryContext
from app.modules.workspace.schemas import WorkspaceBundleList
from app.modules.workspace.service import list_workspace_bundles

router = APIRouter(prefix="/api/v1", tags=["workspace"])


@router.get("/workspace/students", response_model=WorkspaceBundleList)
def list_workspace_students_endpoint(
    database: Database,
    context: QueryContext,
    cursor: Annotated[str | None, Query(max_length=100)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
):
    items, next_cursor = list_workspace_bundles(database, context.user, cursor=cursor, limit=limit)
    result = WorkspaceBundleList(items=items, next_cursor=next_cursor)
    database.commit()
    return result
