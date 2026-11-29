from __future__ import annotations

from pydantic import BaseModel

from app.modules.homeworks.schemas import HomeworkRead
from app.modules.meetings.schemas import MeetingRead
from app.modules.strategies.schemas import ApprovalRead, SectionRead, StrategyRead, TaskRead


class WorkspaceStudentBundle(BaseModel):
    """Everything the curator workspace shows for one student, in the shapes of the single reads."""

    student_id: str
    strategy: StrategyRead | None
    sections: list[SectionRead]
    tasks: list[TaskRead]
    approvals: list[ApprovalRead]
    meetings: list[MeetingRead]
    homeworks: list[HomeworkRead]


class WorkspaceBundleList(BaseModel):
    items: list[WorkspaceStudentBundle]
    next_cursor: str | None
