from __future__ import annotations

from app.modules.users.models import UserRole
from tests.test_groups_students_api import add_user, authenticate
from tests.test_groups_students_api import (
    business_api as business_api,  # noqa: F401  (pytest fixture)
)
from tests.test_owner_requests import URL, create


def test_reactions_toggle_per_person_on_comments(business_api) -> None:
    client, factory = business_api
    add_user(client, factory, "owner", owner=True)
    curator = add_user(client, factory, "curator")
    curator_headers = authenticate(client, curator.login)
    item = create(client, curator_headers)
    comment = client.post(
        f"{URL}/{item['id']}/comments", json={"body": "Готово"}, headers=curator_headers
    ).json()
    assert comment["reactions"] == []
    reactions = f"{URL}/{item['id']}/activity/{comment['id']}/reactions"

    owner_headers = authenticate(client, "owner")
    liked = client.post(reactions, json={"emoji": "❤️"}, headers=owner_headers)
    assert liked.status_code == 200, liked.text
    assert liked.json()["reactions"] == [{"emoji": "❤️", "count": 1, "mine": True}]

    curator_headers = authenticate(client, curator.login)
    client.post(reactions, json={"emoji": "❤️"}, headers=curator_headers)
    thread = client.get(f"{URL}/{item['id']}/activity", headers=curator_headers).json()
    assert thread["items"][-1]["reactions"] == [{"emoji": "❤️", "count": 2, "mine": True}]

    # Pressing it again takes the reaction back.
    undone = client.post(reactions, json={"emoji": "❤️"}, headers=curator_headers)
    assert undone.json()["reactions"] == [{"emoji": "❤️", "count": 1, "mine": False}]
    assert client.post(reactions, json={"emoji": "💩"}, headers=curator_headers).status_code == 422


def test_owner_says_thanks_once_and_curator_sees_the_count(business_api) -> None:
    client, factory = business_api
    add_user(client, factory, "owner", owner=True)
    curator = add_user(client, factory, "curator")
    add_user(client, factory, "learner", role=UserRole.STUDENT)
    curator_headers = authenticate(client, curator.login)
    first = create(client, curator_headers, title="Первая")
    second = create(client, curator_headers, title="Вторая")
    assert client.get("/api/v1/me/thanks", headers=curator_headers).json() == {"count": 0}
    assert client.post(f"{URL}/{first['id']}/thanks", headers=curator_headers).status_code == 403

    owner_headers = authenticate(client, "owner")
    for item in (first, first, second):
        response = client.post(f"{URL}/{item['id']}/thanks", headers=owner_headers)
        assert response.status_code == 204, response.text

    curator_headers = authenticate(client, curator.login)
    assert client.get("/api/v1/me/thanks", headers=curator_headers).json() == {"count": 2}
    notifications = client.get("/api/v1/notifications", headers=curator_headers).json()["items"]
    assert [entry["kind"] for entry in notifications].count("thanks") == 2

    learner = authenticate(client, "learner")
    assert client.get("/api/v1/me/thanks", headers=learner).status_code == 403


def test_focus_of_day_and_birthday_without_year(business_api) -> None:
    client, factory = business_api
    curator = add_user(client, factory, "curator")
    headers = authenticate(client, curator.login)
    focus = {"day": "2026-12-07", "task_ids": ["a", "b", "c"]}
    saved = client.patch(
        "/api/v1/auth/me",
        json={"preferences": {"focus": focus}, "birth_date": "1990-12-07"},
        headers=headers,
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["preferences"]["focus"] == focus
    too_many = {"day": "2026-12-07", "task_ids": ["a", "b", "c", "d"]}
    response = client.patch(
        "/api/v1/auth/me", json={"preferences": {"focus": too_many}}, headers=headers
    )
    assert response.status_code == 422

    curators = client.get("/api/v1/admin/curators", headers=headers).json()
    assert [entry["birthday"] for entry in curators if entry["id"] == curator.id] == ["12-07"]
