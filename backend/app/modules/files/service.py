"""Validation, compression and access rules for student files."""

from __future__ import annotations

import hashlib
import unicodedata
import zlib
from datetime import datetime
from pathlib import PurePosixPath

from fastapi import status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.errors import ApiError
from app.modules.files.models import StudentFile, StudentFileCompression, StudentFileKind
from app.modules.meetings.service import get_student
from app.modules.students.models import Student
from app.modules.users.audit import AuditAction
from app.modules.users.models import User
from app.modules.users.service import record_audit

MAX_FILE_BYTES = 10 * 1024 * 1024
MAX_FILES_PER_STUDENT = 30
# Compression is kept only when it pays off; PDF, DOCX and images are already compressed.
MIN_COMPRESSION_GAIN = 0.9

ZIP = b"PK\x03\x04"
OLE = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
FORMATS: dict[str, tuple[str, tuple[bytes, ...]]] = {
    "pdf": ("application/pdf", (b"%PDF-",)),
    "docx": (
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        (ZIP,),
    ),
    "doc": ("application/msword", (OLE,)),
    "odt": ("application/vnd.oasis.opendocument.text", (ZIP,)),
    "rtf": ("application/rtf", (b"{\\rtf",)),
    "pptx": (
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        (ZIP,),
    ),
    "png": ("image/png", (b"\x89PNG\r\n\x1a\n",)),
    "jpg": ("image/jpeg", (b"\xff\xd8\xff",)),
    "jpeg": ("image/jpeg", (b"\xff\xd8\xff",)),
    "txt": ("text/plain; charset=utf-8", ()),
}


def _invalid(code: str, message: str) -> ApiError:
    return ApiError(422, code, message)


def clean_filename(raw: str) -> str:
    """Keep the visible name, drop paths and control characters."""
    name = PurePosixPath(raw.replace("\\", "/")).name
    name = "".join(char for char in unicodedata.normalize("NFC", name) if char.isprintable())
    name = name.strip().strip(".")
    if not name:
        raise _invalid("invalid_filename", "File name is required")
    if len(name) > 255:
        stem, _, extension = name.rpartition(".")
        name = f"{stem[: 250 - len(extension)]}.{extension}" if stem else name[:255]
    return name


def detect_content_type(filename: str, body: bytes) -> str:
    extension = filename.rpartition(".")[2].lower() if "." in filename else ""
    if extension not in FORMATS:
        raise ApiError(
            status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            "unsupported_file",
            "Upload PDF, DOC, DOCX, ODT, RTF, TXT, PPTX, PNG or JPG",
        )
    content_type, signatures = FORMATS[extension]
    if signatures and not body.startswith(signatures):
        raise _invalid("file_content_mismatch", "File content does not match its extension")
    if extension == "txt":
        try:
            text = body.decode("utf-8")
        except UnicodeDecodeError as error:
            raise _invalid("file_content_mismatch", "Text file must be UTF-8") from error
        if "\x00" in text:
            raise _invalid("file_content_mismatch", "Text file must not contain binary data")
    return content_type


def _pack(body: bytes) -> tuple[bytes, StudentFileCompression]:
    packed = zlib.compress(body, level=6)
    if len(packed) <= len(body) * MIN_COMPRESSION_GAIN:
        return packed, StudentFileCompression.ZLIB
    return body, StudentFileCompression.NONE


def unpack(item: StudentFile) -> bytes:
    if item.compression is StudentFileCompression.ZLIB:
        return zlib.decompress(item.content)
    return item.content


def list_files(database: Session, actor: User, student_id: str) -> list[StudentFile]:
    student = get_student(database, actor, student_id, write=False)
    return list(
        database.scalars(
            select(StudentFile)
            .where(StudentFile.student_id == student.id)
            .order_by(StudentFile.created_at.desc(), StudentFile.id)
        )
    )


def get_file(database: Session, actor: User, file_id: str, *, write: bool) -> StudentFile:
    item = database.get(StudentFile, file_id)
    if item is None:
        raise ApiError(status.HTTP_404_NOT_FOUND, "not_found", "File not found")
    get_student(database, actor, item.student_id, write=write)
    return item


def upload_file(
    database: Session,
    actor: User,
    student_id: str,
    *,
    kind: StudentFileKind,
    tag: str,
    filename: str,
    body: bytes,
) -> StudentFile:
    student: Student = get_student(database, actor, student_id, write=True)
    if student.archived_at is not None:
        raise ApiError(status.HTTP_409_CONFLICT, "student_archived", "Restore the profile first")
    if not body:
        raise _invalid("empty_file", "File is empty")
    name = clean_filename(filename)
    content_type = detect_content_type(name, body)
    count = database.scalar(
        select(func.count()).select_from(StudentFile).where(StudentFile.student_id == student.id)
    )
    if (count or 0) >= MAX_FILES_PER_STUDENT:
        raise ApiError(
            status.HTTP_409_CONFLICT, "file_limit_reached", "Delete old files before uploading"
        )
    stored, compression = _pack(body)
    item = StudentFile(
        student_id=student.id,
        kind=kind,
        tag=tag.strip()[:120],
        filename=name,
        content_type=content_type,
        size_bytes=len(body),
        stored_bytes=len(stored),
        sha256=hashlib.sha256(body).hexdigest(),
        compression=compression,
        content=stored,
        uploaded_by_user_id=actor.id,
    )
    database.add(item)
    database.flush()
    record_audit(
        database,
        actor=actor,
        action=AuditAction.STUDENT_FILE_UPLOADED,
        target_group_id=student.group_id,
        details={
            "file_id": item.id,
            "student_id": student.id,
            "kind": kind.value,
            "size_bytes": item.size_bytes,
            "sha256": item.sha256,
        },
    )
    return item


def delete_file(database: Session, actor: User, item: StudentFile, now: datetime) -> None:
    student = database.get(Student, item.student_id)
    details = {
        "file_id": item.id,
        "student_id": item.student_id,
        "filename": item.filename,
        "sha256": item.sha256,
        "deleted_at": now.isoformat(),
    }
    database.delete(item)
    record_audit(
        database,
        actor=actor,
        action=AuditAction.STUDENT_FILE_DELETED,
        target_group_id=student.group_id if student else None,
        details=details,
    )
