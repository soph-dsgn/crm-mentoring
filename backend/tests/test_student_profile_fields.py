from __future__ import annotations

from sqlalchemy import select

from app.modules.strategies.models import Strategy, StrategySection
from tests.test_groups_students_api import (
    add_group,
    add_user,
    authenticate,
)
from tests.test_groups_students_api import (
    business_api as business_api,  # noqa: F401  (pytest fixture)
)

BASE_STAGES = ["01 Введение", "02 Практика", "03 Портфолио", "04 Отклики"]


def test_new_student_gets_base_strategy_stages(business_api) -> None:
    client, factory = business_api
    curator = add_user(client, factory, "curator")
    group = add_group(factory, curator)
    headers = authenticate(client, curator.login)

    created = client.post(
        f"/api/v1/groups/{group.id}/students", json={"name": "Синтетическая"}, headers=headers
    )

    assert created.status_code == 201
    with factory() as database:
        strategy = database.scalar(
            select(Strategy).where(Strategy.student_id == created.json()["id"])
        )
        assert strategy is not None
        titles = database.scalars(
            select(StrategySection.title)
            .where(StrategySection.strategy_id == strategy.id)
            .order_by(StrategySection.position)
        ).all()
        assert list(titles) == BASE_STAGES


def test_student_profile_stores_birthday_positions_and_tagged_documents(business_api) -> None:
    client, factory = business_api
    curator = add_user(client, factory, "curator")
    group = add_group(factory, curator)
    headers = authenticate(client, curator.login)
    documents = [
        {"kind": "portfolio", "url": "https://example.com/pm", "tag": "PM"},
        {"kind": "portfolio", "url": "https://example.com/graphic", "tag": "Графдизайн"},
        {"kind": "resume", "url": "https://example.com/cv", "tag": ""},
    ]

    created = client.post(
        f"/api/v1/groups/{group.id}/students",
        json={
            "name": "Синтетическая",
            "birth_date": "2000-11-29",
            "positions": ["project_manager", "graphic_designer"],
            "documents": documents,
        },
        headers=headers,
    )

    assert created.status_code == 201
    body = created.json()
    assert body["birth_date"] == "2000-11-29"
    assert body["positions"] == ["project_manager", "graphic_designer"]
    assert body["documents"] == documents
    listed = client.get(f"/api/v1/groups/{group.id}/students", headers=headers).json()
    assert listed["items"][0]["birth_date"] == "2000-11-29"

    updated = client.patch(
        f"/api/v1/students/{body['id']}",
        json={"expected_version": body["version"], "positions": [], "documents": documents[:1]},
        headers=headers,
    )
    assert updated.status_code == 200
    assert updated.json()["positions"] == []
    assert updated.json()["documents"] == documents[:1]

    for invalid in (
        {"positions": ["astronaut"]},
        {"positions": ["project_manager", "project_manager"]},
        {"documents": [{"kind": "diploma", "url": "https://example.com", "tag": ""}]},
        {"documents": [{"kind": "resume", "url": "javascript:alert(1)", "tag": ""}]},
        {"birth_date": None, "positions": None},
    ):
        response = client.patch(
            f"/api/v1/students/{body['id']}",
            json={"expected_version": updated.json()["version"], **invalid},
            headers=headers,
        )
        assert response.status_code == 422, invalid


def test_user_photo_is_editable_by_self(business_api) -> None:
    client, factory = business_api
    curator = add_user(client, factory, "curator")
    headers = authenticate(client, curator.login)
    photo = "data:image/jpeg;base64,/9j/4AAQSkZJRg=="

    response = client.patch("/api/v1/auth/me", json={"photo": photo}, headers=headers)

    assert response.status_code == 200
    assert response.json()["photo"] == photo
    assert response.json()["display_name"] == ""
    bad = client.patch(
        "/api/v1/auth/me", json={"photo": "https://evil.example/x.png"}, headers=headers
    )
    assert bad.status_code == 422
    cleared = client.patch("/api/v1/auth/me", json={"photo": ""}, headers=headers)
    assert cleared.json()["photo"] == ""


def test_responses_table_link_is_saved_and_cleared(business_api) -> None:
    client, factory = business_api
    curator = add_user(client, factory, "curator")
    group = add_group(factory, curator)
    headers = authenticate(client, curator.login)
    table = "https://docs.google.com/spreadsheets/d/synthetic/edit"
    created = client.post(
        f"/api/v1/groups/{group.id}/students",
        json={"name": "Синтетическая", "links": {"responses": table}},
        headers=headers,
    ).json()
    assert created["links"]["responses"] == table

    url = f"/api/v1/students/{created['id']}"
    cleared = client.patch(
        url,
        json={"expected_version": created["version"], "links": {"responses": None}},
        headers=headers,
    )

    assert cleared.status_code == 200, cleared.text
    assert "responses" not in cleared.json()["links"]
    invalid = client.patch(
        url,
        json={"expected_version": cleared.json()["version"], "links": {"responses": "не ссылка"}},
        headers=headers,
    )
    assert invalid.status_code == 422


def test_every_programme_stage_can_be_chosen(business_api) -> None:
    client, factory = business_api
    curator = add_user(client, factory, "curator")
    group = add_group(factory, curator)
    headers = authenticate(client, curator.login)
    student = client.post(
        f"/api/v1/groups/{group.id}/students", json={"name": "Синтетическая"}, headers=headers
    ).json()
    url = f"/api/v1/students/{student['id']}"
    version = student["version"]

    for stage in ("training", "portfolio", "search", "start"):
        response = client.patch(
            url, json={"expected_version": version, "stage": stage}, headers=headers
        )
        assert response.status_code == 200, response.text
        assert response.json()["stage"] == stage
        version = response.json()["version"]
    unknown = client.patch(
        url, json={"expected_version": version, "stage": "offer"}, headers=headers
    )
    assert unknown.status_code == 422
