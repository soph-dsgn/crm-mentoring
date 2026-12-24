from __future__ import annotations

from tests.test_groups_students_api import add_user, authenticate
from tests.test_groups_students_api import (
    business_api as business_api,  # noqa: F401  (pytest fixture)
)


def test_effects_preferences_and_birth_date_are_personal(business_api) -> None:
    client, factory = business_api
    curator = add_user(client, factory, "curator")
    headers = authenticate(client, curator.login)

    me = client.get("/api/v1/auth/me", headers=headers).json()
    assert me["preferences"] == {
        "effects": True,
        "greeting": True,
        "weekly_summary": True,
        "focus": None,
    }
    assert me["birth_date"] is None

    updated = client.patch(
        "/api/v1/auth/me",
        json={"preferences": {"greeting": False}, "birth_date": "1994-03-08"},
        headers=headers,
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["preferences"] == {
        "effects": True,
        "greeting": False,
        "weekly_summary": True,
        "focus": None,
    }
    assert updated.json()["birth_date"] == "1994-03-08"
    # The name is untouched when only settings change.
    assert updated.json()["display_name"] == me["display_name"]

    off = client.patch("/api/v1/auth/me", json={"preferences": {"effects": False}}, headers=headers)
    assert off.json()["preferences"]["effects"] is False
    assert off.json()["preferences"]["greeting"] is False
    cleared = client.patch("/api/v1/auth/me", json={"birth_date": None}, headers=headers)
    assert cleared.json()["birth_date"] is None

    for body in ({}, {"birth_date": "2999-01-01"}, {"preferences": {"sounds": True}}):
        assert client.patch("/api/v1/auth/me", json=body, headers=headers).status_code == 422
