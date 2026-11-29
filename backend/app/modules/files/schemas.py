from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict

from app.modules.files.models import StudentFileKind


class StudentFileRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    student_id: str
    kind: StudentFileKind
    tag: str
    filename: str
    content_type: str
    size_bytes: int
    stored_bytes: int
    sha256: str
    uploaded_by_user_id: str
    uploaded_by_name: str
    created_at: datetime


class StudentFileList(BaseModel):
    items: list[StudentFileRead]
