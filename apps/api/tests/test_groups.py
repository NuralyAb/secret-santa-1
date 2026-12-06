"""Specs 002-groups, 003-wishlist, 004-draw (API), 007-statuses, 011-budget."""

from datetime import UTC, datetime, timedelta

from conftest import future, login, make_group

from app.core.db import SessionLocal
from app.models import NotificationLog


def test_budget_and_dates_validation(client):
    h = login(client, "o@example.com")
    base = {"title": "X", "budget_min": 5000, "budget_max": 10000, "draw_at": future(1), "gift_at": future(5)}
    assert client.post("/groups", json=base | {"budget_min": 20000}, headers=h).status_code == 422
    assert client.post("/groups", json=base | {"budget_min": -1}, headers=h).status_code == 422
    assert client.post("/groups", json=base | {"gift_at": future(0.5)}, headers=h).status_code == 422
    past = (datetime.now(UTC) - timedelta(days=1)).isoformat()
    assert client.post("/groups", json=base | {"draw_at": past}, headers=h).status_code == 422


def test_invite_join_and_multiple_groups(client):
    org = login(client, "o@example.com")
    u = login(client, "u@example.com")
    g1 = make_group(client, org, title="Офис")
    g2 = make_group(client, org, title="Семья")
    preview = client.get(f"/invites/{g1['invite']['code']}")
    assert preview.status_code == 200
    assert preview.json()["budget_max"] == 10000 and preview.json()["members_count"] == 1
    for g in (g1, g2):
        assert client.post(f"/invites/{g['invite']['code']}/join", headers=u).status_code == 200
    client.post(f"/invites/{g1['invite']['code']}/join", headers=u)  # idempotent
    groups = client.get("/groups", headers=u).json()
    assert {g["title"] for g in groups} == {"Офис", "Семья"}
    detail = client.get(f"/groups/{g1['id']}", headers=u).json()
    assert len(detail["members"]) == 2
    assert all("email" not in m for m in detail["members"])


def test_non_member_gets_404(client):
    org = login(client, "o@example.com")
    stranger = login(client, "s@example.com")
    g = make_group(client, org)
    assert client.get(f"/groups/{g['id']}", headers=stranger).status_code == 404


def test_cannot_join_after_draw(client, drawn_group):
    g, _ = drawn_group
    late = login(client, "late@example.com")
    r = client.post(f"/invites/{g['invite']['code']}/join", headers=late)
    assert r.status_code == 409


def test_draw_requires_three_and_explains(client):
    org = login(client, "o@example.com")
    g = make_group(client, org)
    u = login(client, "u@example.com")
    client.post(f"/invites/{g['invite']['code']}/join", headers=u)
    r = client.post(f"/groups/{g['id']}/draw", headers=org)
    assert r.status_code == 422
    assert "минимум 3" in r.json()["detail"]["message"]


def test_exclusions_feasibility_and_permissions(client):
    org = login(client, "o@example.com")
    g = make_group(client, org)
    others = [login(client, f"m{i}@example.com") for i in range(2)]
    for h in others:
        client.post(f"/invites/{g['invite']['code']}/join", headers=h)
    ids = [m["user_id"] for m in client.get(f"/groups/{g['id']}", headers=org).json()["members"]]
    r = client.put(f"/groups/{g['id']}/exclusions", json={"pairs": [[ids[0], ids[1]]]}, headers=org)
    assert r.status_code == 200
    assert r.json()["feasible"] is False and r.json()["reason"]
    r = client.put(f"/groups/{g['id']}/exclusions", json={"pairs": []}, headers=org)
    assert r.json()["feasible"] is True
    assert client.put(f"/groups/{g['id']}/exclusions", json={"pairs": []}, headers=others[0]).status_code == 403
    assert client.post(f"/groups/{g['id']}/draw", headers=others[0]).status_code == 403


def test_draw_once_and_no_pairs_in_response(client, drawn_group):
    g, members = drawn_group
    org = members[0]
    again = client.post(f"/groups/{g['id']}/draw", headers=org)
    assert again.status_code == 409
    recipients = {client.get(f"/groups/{g['id']}/my-recipient", headers=h).json()["user_id"] for h in members}
    assert len(recipients) == 6


def test_draw_notifies_everyone_without_pair_names(client, drawn_group):
    g, members = drawn_group
    names = {m["name"] for m in client.get(f"/groups/{g['id']}", headers=members[0]).json()["members"]}
    with SessionLocal() as db:
        logs = db.query(NotificationLog).filter_by(kind="drawn").all()
    assert len(logs) == 6
    for log in logs:
        assert not any(n in log.text for n in names)


def test_wishlist_and_over_budget(client, drawn_group):
    g, members = drawn_group
    me, other = members[1], members[2]
    r = client.post(f"/groups/{g['id']}/wishlist/items",
                    json={"title": "Наушники", "price": 25000, "url": "https://kaspi.kz/x"}, headers=me)
    assert r.status_code == 201 and r.json()["over_budget"] is True
    item = r.json()["id"]
    assert client.post(f"/groups/{g['id']}/wishlist/items", json={"title": "x", "url": "javascript:alert(1)"},
                       headers=me).status_code == 422
    assert client.delete(f"/groups/{g['id']}/wishlist/items/{item}", headers=other).status_code == 404
    client.put(f"/groups/{g['id']}/wishlist/meta", json={"do_not_give": "сладкое", "sizes": "M"}, headers=me)

    me_id = client.get("/me", headers=me).json()["id"]
    santa = next(h for h in members if client.get(f"/groups/{g['id']}/my-recipient", headers=h).json()["user_id"] == me_id)
    rec = client.get(f"/groups/{g['id']}/my-recipient", headers=santa).json()
    assert rec["wishlist"]["items"][0]["title"] == "Наушники"
    assert rec["wishlist"]["do_not_give"] == "сладкое"
    assert rec["budget_max"] == 10000


def test_statuses_and_progress(client, drawn_group):
    g, members = drawn_group
    org = members[0]
    client.post(f"/groups/{g['id']}/status/bought", headers=members[1])
    client.post(f"/groups/{g['id']}/status/bought", headers=members[1])  # idempotent
    client.post(f"/groups/{g['id']}/status/received", headers=members[2])
    p = client.get(f"/groups/{g['id']}/progress", headers=org).json()
    assert p == {"total": 6, "bought": 1, "received": 1}
    assert client.get(f"/groups/{g['id']}/progress", headers=members[1]).status_code == 403
    assert client.get(f"/groups/{g['id']}", headers=members[1]).json()["my_status"]["bought"] is True


def test_budget_change_after_draw_notifies_all(client, drawn_group):
    g, members = drawn_group
    r = client.patch(f"/groups/{g['id']}", json={"budget_max": 15000}, headers=members[0])
    assert r.status_code == 200
    with SessionLocal() as db:
        assert db.query(NotificationLog).filter_by(kind="budget_changed").count() == 6
    assert client.patch(f"/groups/{g['id']}", json={"budget_max": 1}, headers=members[0]).status_code == 422
    assert client.patch(f"/groups/{g['id']}", json={"budget_max": 20000}, headers=members[1]).status_code == 403


def test_chat_roundtrip(client, drawn_group):
    g, members = drawn_group
    santa = members[0]
    rec_id = client.get(f"/groups/{g['id']}/my-recipient", headers=santa).json()["user_id"]
    receiver = next(h for h in members if client.get("/me", headers=h).json()["id"] == rec_id)
    r = client.post(f"/groups/{g['id']}/chat/recipient", json={"body": "Привет! Какой цвет любишь?"}, headers=santa)
    assert r.status_code == 201
    msgs = client.get(f"/groups/{g['id']}/chat/santa", headers=receiver).json()
    assert msgs[-1]["body"] == "Привет! Какой цвет любишь?" and msgs[-1]["mine"] is False
    client.post(f"/groups/{g['id']}/chat/santa", json={"body": "Зеленый"}, headers=receiver)
    back = client.get(f"/groups/{g['id']}/chat/recipient?after={msgs[-1]['id']}", headers=santa).json()
    assert [m["body"] for m in back] == ["Зеленый"]
    assert client.post(f"/groups/{g['id']}/chat/santa", json={"body": ""}, headers=receiver).status_code == 422
    assert client.post(f"/groups/{g['id']}/chat/santa", json={"body": "x" * 1001}, headers=receiver).status_code == 422


def test_chat_before_draw_is_409(client):
    org = login(client, "o@example.com")
    g = make_group(client, org)
    assert client.get(f"/groups/{g['id']}/chat/santa", headers=org).status_code == 409


def test_ideas_fallback_fit_budget(client, drawn_group):
    g, members = drawn_group
    r = client.post(f"/groups/{g['id']}/ideas", headers=members[0])
    assert r.status_code == 200
    body = r.json()
    assert body["source"] == "catalog" and len(body["ideas"]) == 5
    assert all(5000 <= i["price"] <= 10000 for i in body["ideas"])


def test_catalog_ideas_are_replaced_once_ai_is_back(client, drawn_group, monkeypatch):
    from app.integrations import ai

    g, members = drawn_group
    assert client.post(f"/groups/{g['id']}/ideas", headers=members[0]).json()["source"] == "catalog"
    idea = {"title": "Plaid", "why": "Warm", "price": 7000}
    monkeypatch.setattr(ai, "available", lambda: True)
    monkeypatch.setattr(ai, "generate_ideas", lambda *a, **k: [idea] * 5)
    body = client.post(f"/groups/{g['id']}/ideas", headers=members[0]).json()
    assert body["source"] == "ai" and body["ideas"][0]["title"] == "Plaid"


def test_gift_score_without_ai_is_503(client, drawn_group):
    g, members = drawn_group
    r = client.post(f"/groups/{g['id']}/gift-score", headers=members[0],
                    files={"photos": ("a.jpg", b"\xff\xd8\xff", "image/jpeg")})
    assert r.status_code == 503
