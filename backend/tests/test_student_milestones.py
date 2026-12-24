from __future__ import annotations

from datetime import date, timedelta

from app.modules.users.models import UserRole
from tests.test_groups_students_api import add_group, add_user, authenticate
from tests.test_groups_students_api import (
    business_api as business_api,  # noqa: F401  (pytest fixture)
)


def test_milestones_are_set_cleared_and_counted_for_the_team(business_api) -> None:
    client, factory = business_api
    first = add_user(client, factory, "first")
    second = add_user(client, factory, "second")
    add_user(client, factory, "learner", role=UserRole.STUDENT)
    own = add_group(factory, first, "Первая")
    other = add_group(factory, second, "Вторая")

    headers = authenticate(client, second.login)
    foreign = client.post(
        f"/api/v1/groups/{other.id}/students", json={"name": "Чужая"}, headers=headers
    ).json()
    long_ago = (date.today() - timedelta(days=90)).isoformat()
    client.patch(
        f"/api/v1/students/{foreign['id']}",
        json={"expected_version": foreign["version"], "offer_on": long_ago},
        headers=headers,
    )

    headers = authenticate(client, first.login)
    student = client.post(
        f"/api/v1/groups/{own.id}/students", json={"name": "Своя"}, headers=headers
    ).json()
    today = date.today().isoformat()
    marked = client.patch(
        f"/api/v1/students/{student['id']}",
        json={
            "expected_version": student["version"],
            "portfolio_ready_on": today,
            "offer_on": today,
        },
        headers=headers,
    )
    assert marked.status_code == 200, marked.text
    body = marked.json()
    assert (body["portfolio_ready_on"], body["first_response_on"], body["offer_on"]) == (
        today,
        None,
        today,
    )

    # Counts include every curator's students but carry no names.
    offers = client.get("/api/v1/team/offers", headers=headers)
    assert offers.json() == {"total": 2, "last_30_days": 1}

    cleared = client.patch(
        f"/api/v1/students/{student['id']}",
        json={"expected_version": body["version"], "offer_on": None},
        headers=headers,
    )
    assert cleared.json()["offer_on"] is None
    assert client.get("/api/v1/team/offers", headers=headers).json() == {
        "total": 1,
        "last_30_days": 0,
    }

    headers = authenticate(client, "learner")
    assert client.get("/api/v1/team/offers", headers=headers).status_code == 403


def test_weekly_summary_counts_only_own_last_week(business_api) -> None:
    from datetime import UTC, datetime, time

    from app.modules.students.models import Student
    from app.modules.users.audit import AuditAction, AuditEvent

    client, factory = business_api
    curator = add_user(client, factory, "weekly")
    other = add_user(client, factory, "neighbour")
    group = add_group(factory, curator, "Неделя")
    today = date.today()
    week_start = today - timedelta(days=today.weekday() + 7)
    last_week = datetime.combine(week_start + timedelta(days=2), time(12), tzinfo=UTC)
    this_week = datetime.combine(week_start + timedelta(days=7), time(12), tzinfo=UTC)

    headers = authenticate(client, curator.login)
    student = client.post(
        f"/api/v1/groups/{group.id}/students", json={"name": "Ученик"}, headers=headers
    ).json()

    def event(actor, action, details, created_at=last_week):
        return AuditEvent(
            actor_user_id=actor.id, action=action, details=details, created_at=created_at
        )

    with factory() as session:
        session.get(Student, student["id"]).offer_on = week_start + timedelta(days=3)
        done = {"task_id": "t1", "from": "in_progress", "to": "done"}
        session.add_all(
            [
                event(curator, AuditAction.TASK_STATUS_CHANGED, done),
                event(curator, AuditAction.TASK_STATUS_CHANGED, done),
                event(curator, AuditAction.TASK_STATUS_CHANGED, {**done, "task_id": "t2"}),
                event(curator, AuditAction.TASK_STATUS_CHANGED, {**done, "to": "paused"}),
                event(
                    curator, AuditAction.TASK_STATUS_CHANGED, {**done, "task_id": "t3"}, this_week
                ),
                event(other, AuditAction.TASK_STATUS_CHANGED, {**done, "task_id": "t4"}),
                event(
                    curator,
                    AuditAction.HOMEWORK_TRANSITIONED,
                    {"homework_id": "h1", "from": "submitted", "to": "accepted"},
                ),
                event(
                    curator,
                    AuditAction.STUDENT_UPDATED,
                    {"student_id": student["id"], "fields": ["stage"], "automatic": True},
                ),
                event(
                    curator,
                    AuditAction.STUDENT_UPDATED,
                    {"student_id": student["id"], "fields": ["offer_on"]},
                ),
            ]
        )
        session.commit()

    summary = client.get("/api/v1/me/weekly-summary", headers=headers)
    assert summary.status_code == 200, summary.text
    assert summary.json() == {
        "week_start": week_start.isoformat(),
        "week_end": (week_start + timedelta(days=6)).isoformat(),
        "tasks_done": 2,
        "homeworks_accepted": 1,
        "stages_passed": 1,
        "offers": 1,
    }


def test_student_lists_carry_positions_and_milestones(business_api) -> None:
    client, factory = business_api
    curator = add_user(client, factory, "curator")
    group = add_group(factory, curator, "Группа")
    headers = authenticate(client, curator.login)
    today = date.today().isoformat()
    fields = {
        "positions": ["product_ux_ui"],
        "desired_position": "Дизайнер",
        "portfolio_ready_on": today,
        "first_response_on": today,
        "offer_on": today,
    }
    for path in (f"/api/v1/groups/{group.id}/students", "/api/v1/students"):
        created = client.post(path, json={"name": "Ученица", **fields}, headers=headers)
        assert created.status_code == 201, created.text

    for path in (f"/api/v1/groups/{group.id}/students", "/api/v1/students/unassigned"):
        (item,) = client.get(path, headers=headers).json()["items"]
        assert {key: item[key] for key in fields} == fields
        # Lists stay light: private notes and the photo are only in the full profile.
        assert not {"notes", "personal_notes", "photo"} & item.keys()
