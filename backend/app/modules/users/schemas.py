from __future__ import annotations

from datetime import date, datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from app.modules.users.models import UserRole

DisplayName = Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)]


class LoginAccountRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    login: str = Field(min_length=1, max_length=255)
    display_name: DisplayName = ""


class DisplayNameUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    display_name: DisplayName


# Photos are stored inline as small, client-resized data URLs; remote URLs are not accepted.
Photo = Annotated[
    str,
    StringConstraints(
        max_length=300_000, pattern=r"^(|data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+)$"
    ),
]


class FocusOfDay(BaseModel):
    """Up to three tasks a curator pinned for one day; another day starts empty."""

    model_config = ConfigDict(extra="forbid")

    day: date
    task_ids: list[Annotated[str, StringConstraints(min_length=1, max_length=36)]] = Field(
        default_factory=list, max_length=3
    )


class Preferences(BaseModel):
    """«Праздничные эффекты»: the master switch also turns off easter eggs and decoration."""

    effects: bool = True
    greeting: bool = True
    weekly_summary: bool = True
    focus: FocusOfDay | None = None


class PreferencesUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    effects: bool | None = None
    greeting: bool | None = None
    weekly_summary: bool | None = None
    focus: FocusOfDay | None = None


class ProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    display_name: DisplayName | None = None
    photo: Photo | None = None
    # Explicit null clears the date.
    birth_date: date | None = None
    preferences: PreferencesUpdate | None = None

    @model_validator(mode="after")
    def validate_change(self) -> ProfileUpdate:
        if not self.model_fields_set:
            raise ValueError("At least one field must be changed")
        if self.birth_date is not None and not date(1900, 1, 1) <= self.birth_date <= date.today():
            raise ValueError("Birth date is out of range")
        return self


class ReassignCuratorRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    curator_id: str = Field(min_length=1, max_length=36)


class OffboardCuratorRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    successor_curator_id: str = Field(min_length=1, max_length=36)


class SafeUserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    login: str
    display_name: str
    photo: str = ""
    role: UserRole
    is_owner: bool
    is_active: bool
    must_change_password: bool
    created_at: datetime
    deactivated_at: datetime | None


class CuratorPublicResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    login: str
    display_name: str
    photo: str = ""
    role: UserRole
    is_owner: bool
    is_active: bool
    # Month and day only («MM-DD»): colleagues see the birthday, not the age.
    birthday: str | None = None


class TemporaryCredentialResponse(BaseModel):
    user: SafeUserResponse
    temporary_password: str


class StudentAccountResponse(BaseModel):
    student_id: str
    user: SafeUserResponse


class StudentTemporaryCredentialResponse(StudentAccountResponse):
    temporary_password: str


class PasswordResetResponse(BaseModel):
    user_id: str
    must_change_password: bool
    temporary_password: str


class GroupAssignmentResponse(BaseModel):
    group_id: str
    curator_id: str


class OffboardResponse(BaseModel):
    user: SafeUserResponse
    reassigned_group_ids: list[str]
