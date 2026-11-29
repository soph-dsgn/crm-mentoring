from __future__ import annotations

from app.modules.users.models import UserRole
from tests.test_meetings_homeworks_api import (
    add_group,
    add_strategy_task,
    add_student,
    add_user,
    authenticate,
    create_homework,
    transition,
)
from tests.test_meetings_homeworks_api import (
    learning_api as learning_api,  # noqa: F401  (pytest fixture)
)

URL = "/api/v1/notifications"


def inbox(client, user):
    headers = authenticate(client, user.login)
    response = client.get(URL, headers=headers)
    assert response.status_code == 200, response.text
    return response.json(), headers


def kinds(client, user):
    return [item["kind"] for item in inbox(client, user)[0]["items"]]


def test_owner_requests_notify_the_other_side_only(learning_api) -> None:
    client, factory = learning_api
    owner = add_user(client, factory, "owner", owner=True)
    curator = add_user(client, factory, "curator")
    headers = authenticate(client, curator.login)
    item = client.post(
        "/api/v1/owner-requests", json={"title": "Созвон с учеником"}, headers=headers
    ).json()
    client.post(
        f"/api/v1/owner-requests/{item['id']}/comments", json={"body": "Уточнение"}, headers=headers
    )

    page, owner_headers = inbox(client, owner)
    assert [entry["kind"] for entry in page["items"]] == [
        "owner_request_comment",
        "owner_request_created",
    ]
    assert page["unread_count"] == 2
    assert page["items"][1]["title"] == "Созвон с учеником"
    assert page["items"][1]["actor_name"] == "curator"
    assert page["items"][1]["target_type"] == "owner_request"
    declined = client.post(
        f"/api/v1/owner-requests/{item['id']}/transition",
        json={"expected_version": item["version"], "status": "declined", "comment": "Нет"},
        headers=owner_headers,
    )
    assert declined.status_code == 200

    curator_page, _ = inbox(client, curator)
    assert [entry["kind"] for entry in curator_page["items"]] == ["owner_request_status"]
    assert curator_page["items"][0]["details"] == {
        "from": "new",
        "to": "declined",
        "comment": "Нет",
    }
    # The owner's own decision does not notify the owner.
    assert kinds(client, owner) == ["owner_request_comment", "owner_request_created"]


def test_owner_filing_own_request_gets_no_notification(learning_api) -> None:
    client, factory = learning_api
    owner = add_user(client, factory, "owner", owner=True)
    headers = authenticate(client, owner.login)
    client.post("/api/v1/owner-requests", json={"title": "Себе"}, headers=headers)

    assert kinds(client, owner) == []


def test_approval_handoff_and_decision_reach_owner_and_curator(learning_api) -> None:
    client, factory = learning_api
    owner = add_user(client, factory, "owner", owner=True)
    curator = add_user(client, factory, "curator")
    student = add_student(factory, add_group(factory, curator, "Поток"), "Ученик")
    task = add_strategy_task(factory, student, "Портфолио")
    headers = authenticate(client, curator.login)
    approval = client.post(
        f"/api/v1/strategy-tasks/{task.id}/approval",
        json={"comment": "Проверь кейсы"},
        headers=headers,
    )
    assert approval.status_code == 201, approval.text

    page, owner_headers = inbox(client, owner)
    assert page["items"][0]["kind"] == "approval_sent"
    assert page["items"][0]["student_id"] == student.id
    assert page["items"][0]["student_name"] == "Ученик"
    assert page["items"][0]["target_id"] == task.id
    decision = client.post(
        f"/api/v1/strategy-tasks/{task.id}/approval/transition",
        json={
            "expected_version": approval.json()["version"],
            "status": "revision",
            "comment": "Добавь пример",
        },
        headers=owner_headers,
    )
    assert decision.status_code == 200, decision.text

    curator_page, headers = inbox(client, curator)
    assert curator_page["items"][0]["kind"] == "approval_decided"
    assert curator_page["items"][0]["details"] == {"status": "revision", "comment": "Добавь пример"}
    resubmitted = client.post(
        f"/api/v1/strategy-tasks/{task.id}/approval/transition",
        json={"expected_version": decision.json()["version"], "status": "sent"},
        headers=headers,
    )
    assert resubmitted.status_code == 200
    owner_page, _ = inbox(client, owner)
    assert owner_page["items"][0]["details"] == {"resubmitted": True}


def test_submission_notifies_curator_unless_curator_recorded_it(learning_api) -> None:
    client, factory = learning_api
    owner = add_user(client, factory, "owner", owner=True)
    curator = add_user(client, factory, "curator")
    student = add_student(factory, add_group(factory, curator, "Поток"), "Ученик")
    task = add_strategy_task(factory, student, "Резюме")
    headers = authenticate(client, curator.login)
    homework = create_homework(client, headers, task)
    assert transition(client, headers, homework, "issued").status_code == 200
    assert (
        transition(client, headers, homework, "submitted", submission_text="Готово").status_code
        == 200
    )
    page, headers = inbox(client, curator)
    assert page["items"] == []

    assert (
        transition(client, headers, homework, "revision", curator_feedback="Ещё").status_code == 200
    )
    owner_headers = authenticate(client, owner.login)
    submitted = transition(
        client, owner_headers, homework, "submitted", submission_text="Исправлено"
    )
    assert submitted.status_code == 200, submitted.text

    page, _ = inbox(client, curator)
    assert [entry["kind"] for entry in page["items"]] == ["homework_submitted"]
    assert page["items"][0]["target_type"] == "homework"


def test_read_marks_only_own_notifications(learning_api) -> None:
    client, factory = learning_api
    owner = add_user(client, factory, "owner", owner=True)
    first = add_user(client, factory, "first")
    second = add_user(client, factory, "second")
    for author in (first, second):
        client.post(
            "/api/v1/owner-requests",
            json={"title": f"От {author.login}"},
            headers=authenticate(client, author.login),
        )
        client.post(
            "/api/v1/owner-requests",
            json={"title": f"Ещё от {author.login}"},
            headers=authenticate(client, author.login),
        )
    page, headers = inbox(client, owner)
    assert page["unread_count"] == 4

    one = client.post(URL + "/read", json={"ids": [page["items"][0]["id"]]}, headers=headers)
    assert one.json() == {"unread_count": 3}
    assert client.get(URL + "/unread-count", headers=headers).json() == {"unread_count": 3}
    unread = client.get(URL, params={"unread_only": "true"}, headers=headers).json()["items"]
    assert len(unread) == 3
    paged = client.get(URL, params={"limit": 2}, headers=headers).json()
    rest = client.get(URL, params={"cursor": paged["next_cursor"]}, headers=headers).json()
    assert len(paged["items"]) + len(rest["items"]) == 4

    first_headers = authenticate(client, first.login)
    foreign = client.post(URL + "/read", json={"ids": [unread[0]["id"]]}, headers=first_headers)
    assert foreign.status_code == 200
    owner_headers = authenticate(client, owner.login)
    assert client.get(URL + "/unread-count", headers=owner_headers).json() == {"unread_count": 3}
    assert client.post(URL + "/read", json={"all": True}, headers=owner_headers).json() == {
        "unread_count": 0
    }
    first_headers = authenticate(client, first.login)
    bad_cursor = client.get(URL, params={"cursor": paged["next_cursor"]}, headers=first_headers)
    assert bad_cursor.status_code == 422
    assert client.post(URL + "/read", json={}, headers=first_headers).status_code == 422


def test_students_have_no_notifications_api(learning_api) -> None:
    client, factory = learning_api
    add_user(client, factory, "learner", role=UserRole.STUDENT)
    headers = authenticate(client, "learner")

    assert client.get(URL, headers=headers).status_code == 403
    assert client.get(URL + "/unread-count", headers=headers).status_code == 403
    assert client.post(URL + "/read", json={"all": True}, headers=headers).status_code == 403
