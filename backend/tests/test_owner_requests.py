from __future__ import annotations

from sqlalchemy import select

from app.modules.users.audit import AuditAction, AuditEvent
from app.modules.users.models import UserRole
from tests.test_groups_students_api import (
    add_group,
    add_student,
    add_user,
    authenticate,
)
from tests.test_groups_students_api import (
    business_api as business_api,  # noqa: F401  (pytest fixture)
)

URL = "/api/v1/owner-requests"


def create(client, headers, **payload):
    body = {"title": "Созвон с учеником", **payload}
    response = client.post(URL, json=body, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def move(client, headers, item, status, comment=None):
    body = {"expected_version": item["version"], "status": status}
    if comment is not None:
        body["comment"] = comment
    return client.post(f"{URL}/{item['id']}/transition", json=body, headers=headers)


def test_curator_files_request_linked_to_student(business_api) -> None:
    client, factory = business_api
    curator = add_user(client, factory, "curator")
    group = add_group(factory, curator, "Поток")
    student = add_student(factory, group, "Ученик")
    headers = authenticate(client, curator.login)

    item = create(
        client,
        headers,
        description="Ученик просит личный разговор",
        priority="high",
        due_date="2026-12-05",
        student_id=student.id,
    )

    assert item["status"] == "new"
    assert item["author_user_id"] == curator.id
    assert item["author_name"] == "curator"
    # The group is taken from the student when it is not given explicitly.
    assert item["group_id"] == group.id
    assert client.get(URL, headers=headers).json()["items"][0]["id"] == item["id"]
    with factory() as database:
        assert database.scalar(
            select(AuditEvent.id).where(AuditEvent.action == AuditAction.OWNER_REQUEST_CREATED)
        )


def test_curators_see_only_their_requests_and_owner_sees_all(business_api) -> None:
    client, factory = business_api
    owner = add_user(client, factory, "owner", owner=True)
    first = add_user(client, factory, "first")
    second = add_user(client, factory, "second")
    mine = create(client, authenticate(client, first.login), title="Перевести ученика")
    create(client, authenticate(client, second.login), title="Чужая задача")

    headers = authenticate(client, first.login)
    assert [item["id"] for item in client.get(URL, headers=headers).json()["items"]] == [mine["id"]]
    second_headers = authenticate(client, second.login)
    assert client.get(f"{URL}/{mine['id']}", headers=second_headers).status_code == 404
    owner_headers = authenticate(client, owner.login)
    assert len(client.get(URL, headers=owner_headers).json()["items"]) == 2


def test_only_owner_runs_workflow_and_decline_needs_reason(business_api) -> None:
    client, factory = business_api
    owner = add_user(client, factory, "owner", owner=True)
    curator = add_user(client, factory, "curator")
    item = create(client, authenticate(client, curator.login))

    curator_headers = authenticate(client, curator.login)
    denied = move(client, curator_headers, item, "in_progress")
    assert denied.status_code == 403
    assert denied.json()["error"]["code"] == "owner_only"

    owner_headers = authenticate(client, owner.login)
    taken = move(client, owner_headers, item, "in_progress")
    assert taken.status_code == 200, taken.text
    no_reason = move(client, owner_headers, taken.json(), "declined")
    assert no_reason.status_code == 422
    done = move(client, owner_headers, taken.json(), "done", "Созвонились")
    assert done.status_code == 200
    assert done.json()["resolution"] == "Созвонились"
    assert done.json()["closed_at"] is not None
    stale = move(client, owner_headers, taken.json(), "done")
    assert stale.status_code == 409

    reopened = move(client, owner_headers, done.json(), "in_progress")
    assert reopened.json()["closed_at"] is None
    assert reopened.json()["resolution"] == ""


def test_author_cancels_and_edits_only_new_requests(business_api) -> None:
    client, factory = business_api
    owner = add_user(client, factory, "owner", owner=True)
    curator = add_user(client, factory, "curator")
    headers = authenticate(client, curator.login)
    item = create(client, headers)

    edited = client.patch(
        f"{URL}/{item['id']}",
        json={"expected_version": item["version"], "title": "Новое название"},
        headers=headers,
    )
    assert edited.status_code == 200
    canceled = move(client, headers, edited.json(), "canceled")
    assert canceled.status_code == 200
    restored = move(client, headers, canceled.json(), "new")
    assert restored.status_code == 200

    owner_headers = authenticate(client, owner.login)
    taken = move(client, owner_headers, restored.json(), "in_progress").json()
    headers = authenticate(client, curator.login)
    locked = client.patch(
        f"{URL}/{item['id']}",
        json={"expected_version": taken["version"], "description": "Поздно"},
        headers=headers,
    )
    assert locked.status_code == 409
    assert locked.json()["error"]["code"] == "request_locked"


def test_comments_and_status_changes_form_append_only_thread(business_api) -> None:
    client, factory = business_api
    owner = add_user(client, factory, "owner", owner=True)
    curator = add_user(client, factory, "curator")
    item = create(client, authenticate(client, curator.login))
    headers = authenticate(client, curator.login)
    comment = client.post(
        f"{URL}/{item['id']}/comments", json={"body": "Уточнение"}, headers=headers
    )
    assert comment.status_code == 201
    owner_headers = authenticate(client, owner.login)
    move(client, owner_headers, item, "declined", "Не по адресу")

    thread = client.get(f"{URL}/{item['id']}/activity", headers=owner_headers).json()["items"]

    assert [(entry["kind"], entry["body"]) for entry in thread] == [
        ("comment", "Уточнение"),
        ("status", "Не по адресу"),
    ]
    assert thread[1]["from_status"] == "new" and thread[1]["to_status"] == "declined"


def test_students_cannot_use_owner_requests(business_api) -> None:
    client, factory = business_api
    add_user(client, factory, "learner", role=UserRole.STUDENT)
    headers = authenticate(client, "learner")
    assert client.get(URL, headers=headers).status_code == 403
    assert client.post(URL, json={"title": "Привет"}, headers=headers).status_code == 403


def test_openapi_contains_owner_request_operations(business_api) -> None:
    client, _ = business_api
    paths = client.get("/openapi.json").json()["paths"]
    actual = {
        (method, path) for path, item in paths.items() if path.startswith(URL) for method in item
    }
    assert actual == {
        ("get", URL),
        ("post", URL),
        ("get", f"{URL}/{{request_id}}"),
        ("patch", f"{URL}/{{request_id}}"),
        ("post", f"{URL}/{{request_id}}/transition"),
        ("get", f"{URL}/{{request_id}}/activity"),
        ("post", f"{URL}/{{request_id}}/comments"),
        ("post", f"{URL}/{{request_id}}/activity/{{activity_id}}/reactions"),
        ("post", f"{URL}/{{request_id}}/thanks"),
    }


def test_foreign_curator_cannot_touch_request_thread(business_api) -> None:
    client, factory = business_api
    author = add_user(client, factory, "author")
    other = add_user(client, factory, "other")
    item = create(client, authenticate(client, author.login))
    headers = authenticate(client, other.login)

    assert client.get(f"{URL}/{item['id']}/activity", headers=headers).status_code == 404
    comment = client.post(f"{URL}/{item['id']}/comments", json={"body": "Чужое"}, headers=headers)
    assert comment.status_code == 404
    patch = client.patch(
        f"{URL}/{item['id']}", json={"expected_version": 1, "title": "X"}, headers=headers
    )
    assert patch.status_code == 404
    assert move(client, headers, item, "canceled").status_code == 404
