from __future__ import annotations

from itertools import count

from app.modules.users.models import UserRole
from tests.test_groups_students_api import add_group, add_user, authenticate
from tests.test_groups_students_api import (
    business_api as business_api,  # noqa: F401  (pytest fixture)
)

_positions = count()


def _student(client, headers, group_id: str, name: str) -> dict:
    response = client.post(
        f"/api/v1/groups/{group_id}/students", json={"name": name}, headers=headers
    )
    assert response.status_code == 201, response.text
    return response.json()


def _sections(client, headers, student: dict) -> tuple[str, dict[str, str]]:
    strategy = client.get(f"/api/v1/students/{student['id']}/strategy", headers=headers).json()
    sections = client.get(f"/api/v1/strategies/{strategy['id']}/sections", headers=headers).json()
    return strategy["id"], {section["title"]: section["id"] for section in sections}


def _task(client, headers, section_id: str, title: str, **fields) -> dict:
    response = client.post(
        f"/api/v1/strategy-sections/{section_id}/tasks",
        json={"title": title, "position": next(_positions), **fields},
        headers=headers,
    )
    assert response.status_code == 201, response.text
    return response.json()


def _filled_student(client, headers, group_id: str) -> tuple[dict, str]:
    student = _student(client, headers, group_id, "Образец")
    strategy_id, sections = _sections(client, headers, student)
    first = _task(
        client,
        headers,
        sections["01 Введение"],
        "Знакомство",
        description="Созвон и анкета",
        priority="high",
    )
    client.post(
        f"/api/v1/strategy-tasks/{first['id']}/study-status",
        json={"expected_version": 1, "study_status": "in_progress"},
        headers=headers,
    )
    _task(client, headers, sections["03 Портфолио"], "Кейс", period_text="2 недели")
    custom = client.post(
        f"/api/v1/strategies/{strategy_id}/sections",
        json={"title": "Дополнительно", "position": 4},
        headers=headers,
    )
    assert custom.status_code == 201, custom.text
    _task(client, headers, custom.json()["id"], "Нетворкинг")
    return student, strategy_id


def test_template_is_saved_shared_and_applied_without_progress(business_api) -> None:
    client, factory = business_api
    author = add_user(client, factory, "author")
    other = add_user(client, factory, "other")
    author_group = add_group(factory, author, "Авторская")
    other_group = add_group(factory, other, "Другая")
    headers = authenticate(client, author.login)
    _, strategy_id = _filled_student(client, headers, author_group.id)

    saved = client.post(
        f"/api/v1/strategies/{strategy_id}/templates",
        json={"name": "  Продуктовый дизайнер  "},
        headers=headers,
    )
    assert saved.status_code == 201, saved.text
    template = saved.json()
    assert template["name"] == "Продуктовый дизайнер"
    assert template["task_count"] == 3
    assert template["author_name"] == "author"
    assert "study_status" not in template["sections"][0]["tasks"][0]

    headers = authenticate(client, other.login)
    listed = client.get("/api/v1/strategy-templates", headers=headers)
    assert [item["id"] for item in listed.json()] == [template["id"]]
    target = _student(client, headers, other_group.id, "Новая")
    applied = client.post(
        f"/api/v1/students/{target['id']}/strategy-template",
        json={"template_id": template["id"]},
        headers=headers,
    )
    assert applied.status_code == 201, applied.text
    assert applied.json()["task_count"] == 3
    assert applied.json()["section_count"] == 3

    strategy_id, sections = _sections(client, headers, target)
    # Base stages are reused, the custom section is added once.
    assert list(sections) == [
        "01 Введение",
        "02 Практика",
        "03 Портфолио",
        "04 Отклики",
        "Дополнительно",
    ]
    intro = client.get(
        f"/api/v1/strategy-sections/{sections['01 Введение']}/tasks", headers=headers
    ).json()
    assert [(task["title"], task["priority"], task["study_status"]) for task in intro] == [
        ("Знакомство", "high", "not_started")
    ]
    assert intro[0]["description"] == "Созвон и анкета"

    again = client.post(
        f"/api/v1/students/{target['id']}/strategy-template",
        json={"template_id": template["id"]},
        headers=headers,
    )
    assert again.status_code == 409
    assert again.json()["error"]["code"] == "strategy_not_empty"


def test_template_is_deleted_by_author_or_owner_only(business_api) -> None:
    client, factory = business_api
    owner = add_user(client, factory, "owner", owner=True)
    author = add_user(client, factory, "author")
    other = add_user(client, factory, "other")
    group = add_group(factory, author)
    headers = authenticate(client, author.login)
    _, strategy_id = _filled_student(client, headers, group.id)
    ids = [
        client.post(
            f"/api/v1/strategies/{strategy_id}/templates", json={"name": name}, headers=headers
        ).json()["id"]
        for name in ("Первый", "Второй")
    ]

    headers = authenticate(client, other.login)
    denied = client.delete(f"/api/v1/strategy-templates/{ids[0]}", headers=headers)
    assert denied.status_code == 403

    headers = authenticate(client, author.login)
    assert client.delete(f"/api/v1/strategy-templates/{ids[0]}", headers=headers).status_code == 204
    headers = authenticate(client, owner.login)
    assert client.delete(f"/api/v1/strategy-templates/{ids[1]}", headers=headers).status_code == 204
    assert client.get("/api/v1/strategy-templates", headers=headers).json() == []
    missing = client.delete(f"/api/v1/strategy-templates/{ids[1]}", headers=headers)
    assert missing.status_code == 404


def test_copy_from_student_respects_curator_isolation(business_api) -> None:
    client, factory = business_api
    author = add_user(client, factory, "author")
    other = add_user(client, factory, "other")
    author_group = add_group(factory, author, "Авторская")
    other_group = add_group(factory, other, "Другая")
    headers = authenticate(client, author.login)
    source, _ = _filled_student(client, headers, author_group.id)
    own_target = _student(client, headers, author_group.id, "Своя")

    same = client.post(
        f"/api/v1/students/{source['id']}/strategy-template",
        json={"source_student_id": source["id"]},
        headers=headers,
    )
    assert same.status_code == 422
    copied = client.post(
        f"/api/v1/students/{own_target['id']}/strategy-template",
        json={"source_student_id": source["id"]},
        headers=headers,
    )
    assert copied.status_code == 201, copied.text
    assert copied.json()["task_count"] == 3

    headers = authenticate(client, other.login)
    foreign_target = _student(client, headers, other_group.id, "Чужая")
    hidden = client.post(
        f"/api/v1/students/{foreign_target['id']}/strategy-template",
        json={"source_student_id": source["id"]},
        headers=headers,
    )
    assert hidden.status_code == 404
    both = client.post(
        f"/api/v1/students/{foreign_target['id']}/strategy-template",
        json={"source_student_id": source["id"], "template_id": "x"},
        headers=headers,
    )
    assert both.status_code == 422


def test_empty_strategy_cannot_become_template_and_students_have_no_access(
    business_api,
) -> None:
    client, factory = business_api
    curator = add_user(client, factory, "curator")
    add_user(client, factory, "learner", role=UserRole.STUDENT)
    group = add_group(factory, curator)
    headers = authenticate(client, curator.login)
    empty = _student(client, headers, group.id, "Пустая")
    strategy_id, _ = _sections(client, headers, empty)
    response = client.post(
        f"/api/v1/strategies/{strategy_id}/templates", json={"name": "Пусто"}, headers=headers
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "strategy_empty"

    headers = authenticate(client, "learner")
    assert client.get("/api/v1/strategy-templates", headers=headers).status_code == 403
