from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from app.modules.owner_requests.models import OwnerRequestActivityKind, OwnerRequestStatus

Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]
LongText = Annotated[str, StringConstraints(max_length=20_000)]
Comment = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20_000)]
Priority = Literal["", "low", "medium", "high"]
Identifier = Annotated[str, StringConstraints(min_length=1, max_length=36)]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class OwnerRequestCreate(StrictModel):
    title: Title
    description: LongText = ""
    priority: Priority = ""
    due_date: date | None = None
    student_id: Identifier | None = None
    group_id: Identifier | None = None


class OwnerRequestUpdate(StrictModel):
    expected_version: int = Field(ge=1)
    title: Title | None = None
    description: LongText | None = None
    priority: Priority | None = None
    due_date: date | None = None
    student_id: Identifier | None = None
    group_id: Identifier | None = None

    @model_validator(mode="after")
    def validate_mutation(self) -> OwnerRequestUpdate:
        fields = self.model_fields_set - {"expected_version"}
        if not fields:
            raise ValueError("At least one field must be changed")
        # Only the optional links and the due date may be cleared with null.
        nullable = {"due_date", "student_id", "group_id"}
        if any(getattr(self, field) is None for field in fields - nullable):
            raise ValueError("Request fields cannot be null")
        return self


class OwnerRequestTransition(StrictModel):
    expected_version: int = Field(ge=1)
    status: OwnerRequestStatus
    comment: LongText | None = None


class OwnerRequestCommentCreate(StrictModel):
    body: Comment


class OwnerRequestRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    title: str
    description: str
    priority: str
    due_date: date | None
    status: OwnerRequestStatus
    resolution: str
    author_user_id: str
    author_name: str
    student_id: str | None
    group_id: str | None
    closed_at: datetime | None
    created_at: datetime
    updated_at: datetime
    version: int


class OwnerRequestList(BaseModel):
    items: list[OwnerRequestRead]
    next_cursor: str | None


class ReactionSummary(BaseModel):
    emoji: str
    count: int
    mine: bool


class ReactionToggle(StrictModel):
    emoji: Literal["👍", "❤️", "🔥"]


class OwnerRequestActivityRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    request_id: str
    author_user_id: str
    author_name: str
    kind: OwnerRequestActivityKind
    body: str
    from_status: str | None
    to_status: str | None
    created_at: datetime
    reactions: list[ReactionSummary] = []


class OwnerRequestActivityList(BaseModel):
    items: list[OwnerRequestActivityRead]


class ThanksCount(BaseModel):
    count: int
