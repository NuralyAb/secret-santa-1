"""Spec 010-account-deletion."""

from conftest import login, make_group

from datetime import timedelta

from app.core.db import SessionLocal, utcnow
from app.models import GiftProfile, Group, User


def test_delete_after_draw_keeps_pairs_and_wipes_data(client, drawn_group):
    """After gift day M10 keeps the pairs; before it, deletion is a leave (N15, tested in test_n14_n16)."""
    g, members = drawn_group
    with SessionLocal() as db:
        db.get(Group, g["id"]).gift_at = utcnow() - timedelta(hours=1)
        db.commit()
    victim = members[2]
    vid = client.get("/me", headers=victim).json()["id"]
    client.put("/me/gift-profile", json={"answers": {"weekend": "plaid"}}, headers=victim)
    before = {i: client.get(f"/groups/{g['id']}/my-recipient", headers=h).json()["user_id"]
              for i, h in enumerate(members) if h is not victim}

    assert client.delete("/me", headers=victim).status_code == 204
    assert client.get("/me", headers=victim).status_code == 401

    with SessionLocal() as db:
        u = db.get(User, vid)
        assert u.email is None and u.telegram_id is None and u.avatar_url is None
        assert u.name == "Удаленный участник"
        assert db.get(GiftProfile, vid) is None

    after = {i: client.get(f"/groups/{g['id']}/my-recipient", headers=h).json()["user_id"]
             for i, h in enumerate(members) if h is not victim}
    assert before == after


def test_delete_organizer_before_draw_transfers_role(client):
    org = login(client, "o@example.com")
    u = login(client, "u@example.com")
    g = make_group(client, org)
    client.post(f"/invites/{g['invite']['code']}/join", headers=u)
    client.delete("/me", headers=org)
    detail = client.get(f"/groups/{g['id']}", headers=u).json()
    assert detail["is_organizer"] is True
    assert len(detail["members"]) == 1
