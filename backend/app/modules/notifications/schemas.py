from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

Identifier = Annotated[str, StringConstraints(min_length=1, max_length=36)]


class NotificationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    kind: str
    actor_user_id: str
    actor_name: str
    student_id: str | None
    student_name: str | None = None
    target_type: str
    target_id: str
    title: str
    details: dict[str, Any]
    created_at: datetime
    read_at: datetime | None


class NotificationList(BaseModel):
    items: list[NotificationRead]
    next_cursor: str | None
    unread_count: int


class UnreadCount(BaseModel):
    unread_count: int


class MarkRead(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ids: list[Identifier] = Field(default_factory=list, max_length=100)
    all: bool = False

    @model_validator(mode="after")
    def validate_target(self) -> MarkRead:
        if not self.all and not self.ids:
            raise ValueError("Pass ids or all")
        return self
