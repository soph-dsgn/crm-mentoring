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
