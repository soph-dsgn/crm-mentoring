from __future__ import annotations

from sqlalchemy import select

from app.modules.strategies.models import Strategy
from app.modules.students.models import Student
from tests.test_groups_students_api import (
    add_group,
    add_user,
    authenticate,
)
from tests.test_groups_students_api import (
    business_api as business_api,  # noqa: F401  (pytest fixture)
)


def create_unassigned(client, headers, name="Без группы"):
    response = client.post("/api/v1/students", json={"name": name}, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def test_student_can_be_created_without_group_with_base_stages(business_api) -> None:
    client, factory = business_api
    curator = add_user(client, factory, "curator")
    headers = authenticate(client, curator.login)

    student = create_unassigned(client, headers)

    assert student["group_id"] is None
    assert student["created_by_user_id"] == curator.id
    with factory() as database:
        assert database.scalar(select(Strategy).where(Strategy.student_id == student["id"]))
    listed = client.get("/api/v1/students/unassigned", headers=headers)
    assert listed.status_code == 200
    assert [item["id"] for item in listed.json()["items"]] == [student["id"]]
    strategy = client.get(f"/api/v1/students/{student['id']}/strategy", headers=headers)
    assert strategy.status_code == 200
    sections = client.get(f"/api/v1/strategies/{strategy.json()['id']}/sections", headers=headers)
    task = client.post(
        f"/api/v1/strategy-sections/{sections.json()[0]['id']}/tasks",
        json={"title": "Первая задача", "position": 0},
        headers=headers,
    )
    assert task.status_code == 201, task.text


def test_unassigned_student_is_editable_by_creator_and_owner_only(business_api) -> None:
    client, factory = business_api
    owner = add_user(client, factory, "owner", owner=True)
    creator = add_user(client, factory, "creator")
    other = add_user(client, factory, "other")
    student = create_unassigned(client, authenticate(client, creator.login))
    url = f"/api/v1/students/{student['id']}"

    other_headers = authenticate(client, other.login)
    assert client.get(url, headers=other_headers).status_code == 200
    denied = client.patch(
        url, json={"expected_version": 1, "notes": "Чужое"}, headers=other_headers
    )
    assert denied.status_code == 403

    creator_headers = authenticate(client, creator.login)
    edited = client.patch(
        url, json={"expected_version": 1, "notes": "Своё"}, headers=creator_headers
    )
    assert edited.status_code == 200
    owner_headers = authenticate(client, owner.login)
    by_owner = client.patch(
        url,
        json={"expected_version": edited.json()["version"], "notes": "Владелец"},
        headers=owner_headers,
    )
    assert by_owner.status_code == 200


def test_curator_assigns_unassigned_student_only_to_own_group(business_api) -> None:
    client, factory = business_api
    owner = add_user(client, factory, "owner", owner=True)
    curator = add_user(client, factory, "curator")
    other = add_user(client, factory, "other")
    own_group = add_group(factory, curator, "Своя")
    foreign_group = add_group(factory, other, "Чужая")
    headers = authenticate(client, curator.login)
    student = create_unassigned(client, headers)
    url = f"/api/v1/students/{student['id']}/transfer"

    foreign = client.post(
        url, json={"expected_version": 1, "target_group_id": foreign_group.id}, headers=headers
    )
    assert foreign.status_code == 403
    assigned = client.post(
        url, json={"expected_version": 1, "target_group_id": own_group.id}, headers=headers
    )
    assert assigned.status_code == 200, assigned.text
    assert assigned.json()["group_id"] == own_group.id
    assert client.get("/api/v1/students/unassigned", headers=headers).json()["items"] == []

    owner_student = create_unassigned(client, authenticate(client, owner.login), "Ученик владельца")
    owner_headers = authenticate(client, owner.login)
    moved = client.post(
        f"/api/v1/students/{owner_student['id']}/transfer",
        json={"expected_version": 1, "target_group_id": foreign_group.id},
        headers=owner_headers,
    )
    assert moved.status_code == 200
    with factory() as database:
        assert database.get(Student, owner_student["id"]).group_id == foreign_group.id


def test_group_summary_names_its_curator(business_api) -> None:
    client, factory = business_api
    curator = add_user(client, factory, "curator")
    with factory.begin() as database:
        database.get(type(curator), curator.id).display_name = "Мария"
    add_group(factory, curator, "Группа Марии")
    headers = authenticate(client, curator.login)

    groups = client.get("/api/v1/groups", headers=headers).json()["items"]

    assert groups[0]["curator_name"] == "Мария"


def test_any_curator_claims_unassigned_student_and_creator_then_loses_access(
    business_api,
) -> None:
    client, factory = business_api
    creator = add_user(client, factory, "creator")
    claimer = add_user(client, factory, "claimer")
    claimer_group = add_group(factory, claimer, "Группа забирающего")
    creator_group = add_group(factory, creator, "Группа создателя")
    student = create_unassigned(client, authenticate(client, creator.login), "Общий")

    headers = authenticate(client, claimer.login)
    visible = client.get("/api/v1/students/unassigned", headers=headers).json()["items"]
    assert [item["id"] for item in visible] == [student["id"]]
    # Editing the profile before it is placed stays with the creator and the owner.
    edit = client.patch(
        f"/api/v1/students/{student['id']}",
        json={"expected_version": 1, "notes": "Чужое"},
        headers=headers,
    )
    assert edit.status_code == 403
    into_foreign = client.post(
        f"/api/v1/students/{student['id']}/transfer",
        json={"expected_version": 1, "target_group_id": creator_group.id},
        headers=headers,
    )
    assert into_foreign.status_code == 403
    claimed = client.post(
        f"/api/v1/students/{student['id']}/transfer",
        json={"expected_version": 1, "target_group_id": claimer_group.id},
        headers=headers,
    )
    assert claimed.status_code == 200, claimed.text
    assert claimed.json()["group_id"] == claimer_group.id

    creator_headers = authenticate(client, creator.login)
    assert (
        client.get(f"/api/v1/students/{student['id']}", headers=creator_headers).status_code == 404
    )
    taken_back = client.post(
        f"/api/v1/students/{student['id']}/transfer",
        json={"expected_version": claimed.json()["version"], "target_group_id": creator_group.id},
        headers=creator_headers,
    )
    assert taken_back.status_code == 404


def test_creator_is_told_when_another_curator_takes_the_student(business_api) -> None:
    client, factory = business_api
    creator = add_user(client, factory, "creator")
    other = add_user(client, factory, "other")
    group = add_group(factory, other, "Чужая группа")
    student = create_unassigned(client, authenticate(client, creator.login), "Зоя")

    taken = client.post(
        f"/api/v1/students/{student['id']}/transfer",
        json={"expected_version": 1, "target_group_id": group.id},
        headers=authenticate(client, other.login),
    )
    assert taken.status_code == 200, taken.text

    assert client.get("/api/v1/notifications").json()["items"] == []
    authenticate(client, creator.login)
    items = client.get("/api/v1/notifications").json()["items"]
    assert [(item["kind"], item["title"], item["target_id"]) for item in items] == [
        ("student_taken", "Зоя", student["id"])
    ]
    assert "Чужая группа" not in str(items)


def test_owner_sees_every_group_and_curators_only_their_own(business_api) -> None:
    client, factory = business_api
    owner = add_user(client, factory, "owner", owner=True)
    first = add_user(client, factory, "first")
    second = add_user(client, factory, "second")
    first_group = add_group(factory, first, "Первая")
    second_group = add_group(factory, second, "Вторая")

    def listed(user, **params):
        headers = authenticate(client, user.login)
        items = client.get("/api/v1/groups", params=params, headers=headers).json()["items"]
        return {item["id"]: item["curator_name"] for item in items}

    assert listed(owner) == {first_group.id: "first", second_group.id: "second"}
    assert listed(first) == {first_group.id: "first"}
    # The curator filter cannot widen a curator's view.
    assert listed(first, curator_id=second.id) == {}


def test_owner_requests_cannot_link_hidden_students_or_groups(business_api) -> None:
    client, factory = business_api
    first = add_user(client, factory, "first")
    second = add_user(client, factory, "second")
    hidden_group = add_group(factory, second, "Чужая")
    hidden = Student(group_id=hidden_group.id, name="Чужой")
    with factory.begin() as database:
        database.add(hidden)
    headers = authenticate(client, first.login)

    by_student = client.post(
        "/api/v1/owner-requests", json={"title": "X", "student_id": hidden.id}, headers=headers
    )
    by_group = client.post(
        "/api/v1/owner-requests", json={"title": "X", "group_id": hidden_group.id}, headers=headers
    )

    assert by_student.status_code == 422
    assert by_student.json()["error"]["code"] == "invalid_student"
    assert by_group.status_code == 422
    assert by_group.json()["error"]["code"] == "invalid_group"
