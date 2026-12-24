from __future__ import annotations

from datetime import UTC, datetime

from app.modules.strategies.models import AnyaApproval, StrategyTask
from app.modules.students.models import Student
from app.modules.users.models import UserRole
from tests.test_meetings_homeworks_api import (
    add_group,
    add_strategy_task,
    add_student,
    add_user,
    authenticate,
    create_homework,
)
from tests.test_meetings_homeworks_api import (
    learning_api as learning_api,  # noqa: F401  (pytest fixture)
)

URL = "/api/v1/workspace/students"


def all_pages(client, headers, limit=50):
    items, cursor = [], None
    while True:
        params = {"limit": limit, **({"cursor": cursor} if cursor else {})}
        response = client.get(URL, params=params, headers=headers)
        assert response.status_code == 200, response.text
        page = response.json()
        items.extend(page["items"])
        cursor = page["next_cursor"]
        if not cursor:
            return items


def test_bundle_matches_single_reads(learning_api) -> None:
    client, factory = learning_api
    curator = add_user(client, factory, "curator")
    group = add_group(factory, curator, "Поток")
    student = add_student(factory, group, "Ученик")
    task = add_strategy_task(factory, student, "Резюме")
    with factory.begin() as database:
        archived = StrategyTask(
            strategy_id=task.strategy_id,
            section_id=task.section_id,
            title="Старая задача",
            position=1,
            archived_at=datetime(2026, 11, 1, tzinfo=UTC),
        )
        database.add(archived)
        database.add(AnyaApproval(task_id=task.id))
    headers = authenticate(client, curator.login)
    meeting = client.post(
        f"/api/v1/students/{student.id}/meetings",
        json={"date": "2026-11-20", "title": "Встреча"},
        headers=headers,
    )
    assert meeting.status_code == 201
    create_homework(client, headers, task)

    bundle = next(item for item in all_pages(client, headers) if item["student_id"] == student.id)

    strategy = client.get(f"/api/v1/students/{student.id}/strategy", headers=headers).json()
    sections = client.get(f"/api/v1/strategies/{strategy['id']}/sections", headers=headers).json()
    tasks = client.get(
        f"/api/v1/strategy-sections/{sections[0]['id']}/tasks",
        params={"include_archived": "true"},
        headers=headers,
    ).json()
    approvals = client.get(f"/api/v1/strategies/{strategy['id']}/approvals", headers=headers)
    meetings = client.get(
        f"/api/v1/students/{student.id}/meetings",
        params={"include_archived": "true"},
        headers=headers,
    )
    homeworks = client.get(
        f"/api/v1/strategies/{strategy['id']}/homeworks",
        params={"include_archived": "true"},
        headers=headers,
    )
    assert bundle["strategy"] == strategy
    assert bundle["sections"] == sections
    assert bundle["tasks"] == tasks
    assert [item["title"] for item in bundle["tasks"]] == ["Резюме", "Старая задача"]
    assert bundle["approvals"] == approvals.json()["items"]
    assert bundle["meetings"] == meetings.json()["items"]
    assert bundle["homeworks"] == homeworks.json()["items"]


def test_pages_cover_every_student_once_with_few_requests(learning_api) -> None:
    client, factory = learning_api
    curator = add_user(client, factory, "curator")
    group = add_group(factory, curator, "Поток")
    created = {add_student(factory, group, f"Ученик {index}").id for index in range(7)}
    other = add_user(client, factory, "other")
    foreign = add_student(factory, add_group(factory, other, "Чужая"), "Чужой ученик")
    with factory.begin() as database:
        unassigned = Student(name="Без группы", created_by_user_id=other.id)
        database.add(unassigned)
    owner = add_user(client, factory, "owner", owner=True)
    headers = authenticate(client, curator.login)

    items = all_pages(client, headers, limit=3)

    ids = [item["student_id"] for item in items]
    assert len(ids) == len(set(ids)) == 8
    # A curator gets their own students and everyone without a group, never another's group.
    assert set(ids) == created | {unassigned.id}
    assert foreign.id not in ids
    assert all(item["strategy"] is None and item["tasks"] == [] for item in items)
    owner_ids = {
        item["student_id"] for item in all_pages(client, authenticate(client, owner.login))
    }
    assert owner_ids == created | {unassigned.id, foreign.id}


def test_students_and_bad_cursors_are_rejected(learning_api) -> None:
    client, factory = learning_api
    add_user(client, factory, "learner", role=UserRole.STUDENT)
    headers = authenticate(client, "learner")
    assert client.get(URL, headers=headers).status_code == 403

    curator = add_user(client, factory, "curator")
    headers = authenticate(client, curator.login)
    assert client.get(URL, params={"cursor": "garbage"}, headers=headers).status_code == 422
    assert client.get(URL, params={"limit": 0}, headers=headers).status_code == 422
    assert client.get(URL, params={"limit": 101}, headers=headers).status_code == 422
