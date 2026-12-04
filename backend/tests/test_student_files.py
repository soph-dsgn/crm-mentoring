from __future__ import annotations

import zlib

from sqlalchemy import select

from app.modules.files.models import StudentFile, StudentFileCompression
from app.modules.files.service import MAX_FILES_PER_STUDENT
from app.modules.students.models import Student
from app.modules.users.audit import AuditAction, AuditEvent
from app.modules.users.models import UserRole
from tests.test_groups_students_api import add_group, add_student, add_user, authenticate
from tests.test_groups_students_api import (
    business_api as business_api,  # noqa: F401  (pytest fixture)
)

PDF = b"%PDF-1.7\n" + b"synthetic resume " * 50
DOCX = b"PK\x03\x04" + b"\x00" * 64


def upload(client, headers, student_id, body, filename, **params):
    return client.post(
        f"/api/v1/students/{student_id}/files",
        params={"filename": filename, **params},
        content=body,
        headers={**headers, "Content-Type": "application/octet-stream"},
    )


def setup(business_api):
    client, factory = business_api
    curator = add_user(client, factory, "curator")
    group = add_group(factory, curator, "Поток")
    student = add_student(factory, group, "Ученик")
    return client, factory, curator, student


def test_curator_uploads_lists_downloads_and_deletes_resume(business_api) -> None:
    client, factory, curator, student = setup(business_api)
    headers = authenticate(client, curator.login)

    created = upload(client, headers, student.id, PDF, "C:\\Users\\x\\Резюме 2026.pdf", tag="UX")
    assert created.status_code == 201, created.text
    item = created.json()
    assert item["filename"] == "Резюме 2026.pdf"
    assert item["kind"] == "resume"
    assert item["content_type"] == "application/pdf"
    assert item["size_bytes"] == len(PDF)
    assert item["uploaded_by_name"] == "curator"

    listed = client.get(f"/api/v1/students/{student.id}/files", headers=headers).json()["items"]
    assert [entry["id"] for entry in listed] == [item["id"]]

    downloaded = client.get(f"/api/v1/student-files/{item['id']}/content", headers=headers)
    assert downloaded.status_code == 200
    assert downloaded.content == PDF
    assert downloaded.headers["content-type"] == "application/pdf"
    assert downloaded.headers["x-content-type-options"] == "nosniff"
    assert "filename*=UTF-8''%D0%A0%D0%B5%D0%B7" in downloaded.headers["content-disposition"]

    deleted = client.delete(f"/api/v1/student-files/{item['id']}", headers=headers)
    assert deleted.status_code == 204
    assert (
        client.get(f"/api/v1/student-files/{item['id']}/content", headers=headers).status_code
        == 404
    )
    with factory() as database:
        actions = set(database.scalars(select(AuditEvent.action)))
    assert {AuditAction.STUDENT_FILE_UPLOADED, AuditAction.STUDENT_FILE_DELETED} <= actions


def test_compressible_files_are_stored_compressed_and_restored(business_api) -> None:
    client, factory, curator, student = setup(business_api)
    headers = authenticate(client, curator.login)
    text = ("Опыт работы: продуктовый дизайн. " * 400).encode()

    item = upload(client, headers, student.id, text, "cv.txt").json()

    assert item["stored_bytes"] < item["size_bytes"] // 2
    with factory() as database:
        stored = database.get(StudentFile, item["id"])
        assert stored.compression is StudentFileCompression.ZLIB
        assert zlib.decompress(stored.content) == text
    downloaded = client.get(f"/api/v1/student-files/{item['id']}/content", headers=headers)
    assert downloaded.content == text
    docx = upload(client, headers, student.id, DOCX, "cv.docx", kind="portfolio").json()
    assert docx["kind"] == "portfolio"


def test_files_are_validated_by_extension_content_and_size(business_api) -> None:
    client, _, curator, student = setup(business_api)
    headers = authenticate(client, curator.login)

    assert upload(client, headers, student.id, PDF, "virus.exe").status_code == 415
    mismatch = upload(client, headers, student.id, b"MZ\x90\x00", "resume.pdf")
    assert mismatch.status_code == 422
    assert mismatch.json()["error"]["code"] == "file_content_mismatch"
    assert upload(client, headers, student.id, b"", "resume.pdf").status_code == 422
    assert upload(client, headers, student.id, b"\xff\xfe", "notes.txt").status_code == 422
    too_big = upload(client, headers, student.id, b"%PDF-" + b"0" * (10 * 1024 * 1024), "a.pdf")
    assert too_big.status_code == 413


def test_other_curators_cannot_see_or_change_files(business_api) -> None:
    client, factory, curator, student = setup(business_api)
    other = add_user(client, factory, "other")
    owner = add_user(client, factory, "owner", owner=True)
    item = upload(client, authenticate(client, curator.login), student.id, PDF, "cv.pdf").json()

    other_headers = authenticate(client, other.login)
    assert upload(client, other_headers, student.id, PDF, "cv.pdf").status_code == 404
    assert (
        client.delete(f"/api/v1/student-files/{item['id']}", headers=other_headers).status_code
        == 404
    )
    hidden = client.get(f"/api/v1/student-files/{item['id']}/content", headers=other_headers)
    assert hidden.status_code == 404
    owner_headers = authenticate(client, owner.login)
    readable = client.get(f"/api/v1/student-files/{item['id']}/content", headers=owner_headers)
    assert readable.status_code == 200


def test_file_count_per_student_is_limited(business_api) -> None:
    client, _, curator, student = setup(business_api)
    headers = authenticate(client, curator.login)
    for index in range(MAX_FILES_PER_STUDENT):
        assert upload(client, headers, student.id, PDF, f"cv-{index}.pdf").status_code == 201
    over = upload(client, headers, student.id, PDF, "one-more.pdf")
    assert over.status_code == 409
    assert over.json()["error"]["code"] == "file_limit_reached"


def test_student_reads_own_files_but_cannot_change_them(business_api) -> None:
    client, factory, curator, student = setup(business_api)
    item = upload(client, authenticate(client, curator.login), student.id, PDF, "cv.pdf").json()
    learner = add_user(client, factory, "learner", role=UserRole.STUDENT)
    with factory.begin() as database:
        database.get(Student, student.id).user_id = learner.id
    headers = authenticate(client, learner.login)

    assert (
        client.get(f"/api/v1/student-files/{item['id']}/content", headers=headers).status_code
        == 200
    )
    assert upload(client, headers, student.id, PDF, "cv.pdf").status_code == 403
    assert client.delete(f"/api/v1/student-files/{item['id']}", headers=headers).status_code == 403


def test_archived_profile_rejects_new_files(business_api) -> None:
    client, factory, curator, student = setup(business_api)
    headers = authenticate(client, curator.login)
    archived = client.post(
        f"/api/v1/students/{student.id}/archive", json={"expected_version": 1}, headers=headers
    )
    assert archived.status_code == 200, archived.text

    rejected = upload(client, headers, student.id, PDF, "cv.pdf")

    assert rejected.status_code == 409
    assert rejected.json()["error"]["code"] == "student_archived"
