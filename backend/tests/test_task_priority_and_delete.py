from __future__ import annotations

from sqlalchemy import select

from app.modules.strategies.models import AnyaApproval, StrategyTask, TaskHistory
from app.modules.users.audit import AuditEvent
from tests.test_strategies_tasks_api import (
    add_group,
    add_student,
    add_user,
    authenticate,
    create_strategy_section_task,
)
from tests.test_strategies_tasks_api import (
    strategy_api as strategy_api,  # noqa: F401  (pytest fixture)
)


def setup(strategy_api):
    client, factory = strategy_api
    curator = add_user(client, factory, "curator")
    foreign = add_user(client, factory, "foreign")
    group = add_group(factory, curator)
    student = add_student(factory, group, "Синтетическая")
    headers = authenticate(client, curator.login)
    _, section, task = create_strategy_section_task(client, headers, student)
    return client, factory, headers, foreign, student, section, task


def test_task_priority_is_optional_and_validated(strategy_api) -> None:
    client, _, headers, _, _, section, task = setup(strategy_api)
    assert task["priority"] == ""
    created = client.post(
        f"/api/v1/strategy-sections/{section['id']}/tasks",
        json={"title": "Срочно", "position": 1, "priority": "high"},
        headers=headers,
    )
    assert created.json()["priority"] == "high"
    updated = client.patch(
        f"/api/v1/strategy-tasks/{task['id']}",
        json={"expected_version": task["version"], "priority": "low"},
        headers=headers,
    )
    assert updated.json()["priority"] == "low"
    invalid = client.patch(
        f"/api/v1/strategy-tasks/{task['id']}",
        json={"expected_version": updated.json()["version"], "priority": "urgent"},
        headers=headers,
    )
    assert invalid.status_code == 422


def test_only_archived_task_outside_homework_can_be_deleted(strategy_api) -> None:
    client, factory, headers, foreign, student, section, task = setup(strategy_api)
    url = f"/api/v1/strategy-tasks/{task['id']}"
    client.post(f"{url}/approval", json={"comment": "Проверь"}, headers=headers)

    active = client.post(
        f"{url}/delete", json={"expected_version": task["version"]}, headers=headers
    )
    assert active.status_code == 409
    assert active.json()["error"]["code"] == "task_not_archived"

    archived = client.post(
        f"{url}/archive", json={"expected_version": task["version"]}, headers=headers
    ).json()
    foreign_headers = authenticate(client, foreign.login)
    assert (
        client.post(
            f"{url}/delete", json={"expected_version": archived["version"]}, headers=foreign_headers
        ).status_code
        == 403
    )
    headers = authenticate(client, "curator")
    stale = client.post(f"{url}/delete", json={"expected_version": 1}, headers=headers)
    assert stale.status_code == 409

    deleted = client.post(
        f"{url}/delete", json={"expected_version": archived["version"]}, headers=headers
    )

    assert deleted.status_code == 204
    assert client.get(url, headers=headers).status_code == 404
    with factory() as database:
        assert database.get(StrategyTask, task["id"]) is None
        assert database.scalar(select(TaskHistory).where(TaskHistory.task_id == task["id"])) is None
        assert (
            database.scalar(select(AnyaApproval).where(AnyaApproval.task_id == task["id"])) is None
        )
        audit = database.scalar(select(AuditEvent).where(AuditEvent.action == "task_deleted"))
        assert audit.details["title"] == "Собрать кейс"


def test_task_used_in_homework_cannot_be_deleted(strategy_api) -> None:
    client, _, headers, _, _, section, task = setup(strategy_api)
    homework = client.post(
        f"/api/v1/strategies/{section['strategy_id']}/homeworks",
        json={"title": "ДЗ", "task_ids": [task["id"]]},
        headers=headers,
    )
    assert homework.status_code == 201, homework.text
    current = client.get(f"/api/v1/strategy-tasks/{task['id']}", headers=headers).json()
    archived = client.post(
        f"/api/v1/strategy-tasks/{task['id']}/archive",
        json={"expected_version": current["version"]},
        headers=headers,
    )
    assert archived.status_code == 200, archived.text

    response = client.post(
        f"/api/v1/strategy-tasks/{task['id']}/delete",
        json={"expected_version": archived.json()["version"]},
        headers=headers,
    )

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "task_in_homework"
