from __future__ import annotations

from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Depends, Query, Request, Response, status

from app.api.errors import ApiError
from app.api.routes._shared import Database, MutationContext, QueryContext, SameOrigin, commit
from app.modules.auth.dependencies import request_now
from app.modules.files.models import StudentFileKind
from app.modules.files.schemas import StudentFileList, StudentFileRead
from app.modules.files.service import (
    MAX_FILE_BYTES,
    delete_file,
    get_file,
    list_files,
    unpack,
    upload_file,
)

router = APIRouter(prefix="/api/v1", tags=["student-files"])


async def _file_body(request: Request) -> bytes:
    length = request.headers.get("content-length")
    if length and (not length.isdigit() or int(length) > MAX_FILE_BYTES):
        raise ApiError(413, "payload_too_large", "File is larger than 10 MB")
    chunks: list[bytes] = []
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_FILE_BYTES:
            raise ApiError(413, "payload_too_large", "File is larger than 10 MB")
        chunks.append(chunk)
    return b"".join(chunks)


FileBody = Annotated[bytes, Depends(_file_body)]
FILE_REQUEST_OPENAPI = {
    "requestBody": {
        "required": True,
        "content": {"application/octet-stream": {"schema": {"type": "string", "format": "binary"}}},
    }
}


@router.get("/students/{student_id}/files", response_model=StudentFileList)
def list_student_files_endpoint(student_id: str, database: Database, context: QueryContext):
    result = StudentFileList(
        items=[
            StudentFileRead.model_validate(item)
            for item in list_files(database, context.user, student_id)
        ]
    )
    database.commit()
    return result


@router.post(
    "/students/{student_id}/files",
    response_model=StudentFileRead,
    status_code=status.HTTP_201_CREATED,
    openapi_extra=FILE_REQUEST_OPENAPI,
)
def upload_student_file_endpoint(
    student_id: str,
    body: FileBody,
    database: Database,
    context: MutationContext,
    _: SameOrigin,
    filename: Annotated[str, Query(min_length=1, max_length=1000)],
    kind: StudentFileKind = StudentFileKind.RESUME,
    tag: Annotated[str, Query(max_length=120)] = "",
):
    item = upload_file(
        database, context.user, student_id, kind=kind, tag=tag, filename=filename, body=body
    )
    result = StudentFileRead.model_validate(item)
    commit(database)
    return result


@router.get("/student-files/{file_id}/content")
def download_student_file_endpoint(file_id: str, database: Database, context: QueryContext):
    item = get_file(database, context.user, file_id, write=False)
    body = unpack(item)
    filename, content_type = item.filename, item.content_type
    database.commit()
    # Old clients get an ASCII name; modern browsers use the UTF-8 filename* form.
    raw_extension = filename.rpartition(".")[2] if "." in filename else ""
    extension = "".join(char for char in raw_extension if char.isascii() and char.isalnum())
    stem = filename.rpartition(".")[0] or filename
    ascii_stem = "".join(char for char in stem if char.isascii() and char.isalnum() or char in "-_")
    fallback = f"{ascii_stem or 'file'}.{extension}" if extension else ascii_stem or "file"
    return Response(
        content=body,
        media_type=content_type,
        headers={
            "Content-Disposition": (
                f"attachment; filename=\"{fallback}\"; filename*=UTF-8''{quote(filename)}"
            ),
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


@router.delete("/student-files/{file_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_student_file_endpoint(
    file_id: str,
    request: Request,
    database: Database,
    context: MutationContext,
    _: SameOrigin,
):
    item = get_file(database, context.user, file_id, write=True)
    delete_file(database, context.user, item, request_now(request))
    commit(database)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
