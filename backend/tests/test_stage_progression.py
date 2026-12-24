from __future__ import annotations

from itertools import count

from app.modules.strategies.service import _stage_of_section
from app.modules.students.models import StudentStage
from tests.test_groups_students_api import add_user, authenticate
from tests.test_groups_students_api import (
    business_api as business_api,  # noqa: F401  (pytest fixture)
)

_positions = count()


def _setup(client, factory):
    curator = add_user(client, factory, "curator")
    headers = authenticate(client, curator.login)
    student = client.post("/api/v1/students", json={"name": "Ученица"}, headers=headers).json()
    strategy = client.get(f"/api/v1/students/{student['id']}/strategy", headers=headers).json()
    sections = client.get(f"/api/v1/strategies/{strategy['id']}/sections", headers=headers).json()
    return headers, student, {section["title"][:2]: section["id"] for section in sections}


def _task(client, headers, section_id, title):
    response = client.post(
        f"/api/v1/strategy-sections/{section_id}/tasks",
        json={"title": title, "position": next(_positions)},
        headers=headers,
    )
    assert response.status_code == 201, response.text
    return response.json()


def _finish(client, headers, task):
    version = task["version"]
    for status in ("in_progress", "done"):
        response = client.post(
            f"/api/v1/strategy-tasks/{task['id']}/study-status",
            json={"expected_version": version, "study_status": status},
            headers=headers,
        )
        assert response.status_code == 200, response.text
        version = response.json()["version"]


def _stage(client, headers, student):
    return client.get(f"/api/v1/students/{student['id']}", headers=headers).json()["stage"]


def test_section_titles_map_to_stages() -> None:
    assert _stage_of_section("01 Введение") is StudentStage.START
    assert _stage_of_section("02. Практика") is StudentStage.TRAINING
    assert _stage_of_section("4 Отклики") is StudentStage.SEARCH
    assert _stage_of_section("10 Дополнительно") is None
    assert _stage_of_section("Дополнительно") is None


def test_new_student_starts_at_intro_and_advances_when_stage_is_done(business_api) -> None:
    client, factory = business_api
    headers, student, sections = _setup(client, factory)
    assert _stage(client, headers, student) == "start"

    first = _task(client, headers, sections["01"], "Знакомство")
    second = _task(client, headers, sections["01"], "Анкета")
    _task(client, headers, sections["02"], "Упражнение")
    _finish(client, headers, first)
    assert _stage(client, headers, student) == "start"

    _finish(client, headers, second)
    assert _stage(client, headers, student) == "training"


def test_manual_stage_is_kept_until_next_completion(business_api) -> None:
    client, factory = business_api
    headers, student, sections = _setup(client, factory)
    task = _task(client, headers, sections["01"], "Знакомство")
    _finish(client, headers, task)
    current = client.get(f"/api/v1/students/{student['id']}", headers=headers).json()
    assert current["stage"] == "training"

    # The curator moves the student back by hand; nothing reverts it on its own.
    back = client.patch(
        f"/api/v1/students/{student['id']}",
        json={"expected_version": current["version"], "stage": "start"},
        headers=headers,
    )
    assert back.status_code == 200
    _task(client, headers, sections["03"], "Кейс")
    assert _stage(client, headers, student) == "start"

    portfolio = _task(client, headers, sections["03"], "Ещё кейс")
    _finish(client, headers, portfolio)
    # Finishing a task of another stage does not move the student.
    assert _stage(client, headers, student) == "start"


def test_archiving_the_last_open_task_finishes_the_stage(business_api) -> None:
    client, factory = business_api
    headers, student, sections = _setup(client, factory)

    def archive(task):
        response = client.post(
            f"/api/v1/strategy-tasks/{task['id']}/archive",
            json={"expected_version": task["version"]},
            headers=headers,
        )
        assert response.status_code == 200, response.text

    # Nothing is done yet: an emptied stage is not a finished one.
    archive(_task(client, headers, sections["01"], "Лишняя"))
    assert _stage(client, headers, student) == "start"

    done = _task(client, headers, sections["01"], "Знакомство")
    leftover = _task(client, headers, sections["01"], "Анкета")
    _finish(client, headers, done)
    assert _stage(client, headers, student) == "start"
    archive(leftover)
    assert _stage(client, headers, student) == "training"


def test_study_status_moves_directly_and_back(business_api) -> None:
    client, factory = business_api
    headers, _, sections = _setup(client, factory)
    task = _task(client, headers, sections["01"], "Знакомство")
    version = task["version"]
    for status in ("in_progress", "not_started", "hold", "not_started", "done"):
        response = client.post(
            f"/api/v1/strategy-tasks/{task['id']}/study-status",
            json={"expected_version": version, "study_status": status},
            headers=headers,
        )
        assert response.status_code == 200, (status, response.text)
        version = response.json()["version"]
    denied = client.post(
        f"/api/v1/strategy-tasks/{task['id']}/study-status",
        json={"expected_version": version, "study_status": "not_started"},
        headers=headers,
    )
    assert denied.json()["error"]["code"] == "invalid_status_transition"


def test_last_stage_and_unknown_stage_do_not_advance(business_api) -> None:
    client, factory = business_api
    headers, student, sections = _setup(client, factory)
    current = client.get(f"/api/v1/students/{student['id']}", headers=headers).json()
    unknown = client.patch(
        f"/api/v1/students/{student['id']}",
        json={"expected_version": current["version"], "stage_known": False},
        headers=headers,
    )
    assert unknown.status_code == 200
    _finish(client, headers, _task(client, headers, sections["01"], "Знакомство"))
    assert _stage(client, headers, student) == "start"

    current = client.get(f"/api/v1/students/{student['id']}", headers=headers).json()
    last = client.patch(
        f"/api/v1/students/{student['id']}",
        json={"expected_version": current["version"], "stage": "search", "stage_known": True},
        headers=headers,
    )
    assert last.status_code == 200
    _finish(client, headers, _task(client, headers, sections["04"], "Отклик"))
    assert _stage(client, headers, student) == "search"
