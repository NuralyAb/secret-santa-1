"""Spec 036: corporate mode, a list of colleagues imported by the organizer."""

import time

from app.services import notify, roster
from app.services.draw import DrawInput, draw
from conftest import login, make_group

LIST = """email,имя,отдел
aigerim@corp.kz, Айгерим, Маркетинг
daniyar@corp.kz; Данияр; Маркетинг
"Мадина Ахметова" <madina@corp.kz>, Продажи
AIGERIM@corp.kz, Айгерим
not-an-email, Кто-то
"""


def test_parse_handles_csv_header_brackets_and_duplicates():
    p = roster.parse(LIST)
    assert [e.email for e in p.entries] == ["aigerim@corp.kz", "daniyar@corp.kz", "madina@corp.kz"]
    assert p.entries[0].name == "Айгерим" and p.entries[0].department == "Маркетинг"
    assert p.entries[2].name == "Мадина Ахметова" and p.entries[2].department == "Продажи"
    assert p.duplicates == 1 and p.invalid == ["not-an-email, Кто-то"]


def test_import_sends_invites_and_sign_in_joins_with_department(client, monkeypatch):
    sent = []
    monkeypatch.setattr(notify, "send_email", lambda to, subject, text: sent.append((to, text)))
    org = login(client, "boss@corp.kz")
    g = make_group(client, org)
    r = client.post(f"/groups/{g['id']}/roster", json={"text": LIST}, headers=org)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["invited"] == 3 and body["invalid_count"] == 1 and body["duplicates"] == 1
    time.sleep(0.2)
    invites = [(to, text) for to, text in sent if "/join/" in text]  # sign-in codes go through the same mailer
    assert {to for to, _ in invites} == {"aigerim@corp.kz", "daniyar@corp.kz", "madina@corp.kz"}
    assert all(f"/join/{g['invite']['code']}" in text for _, text in invites)

    aigerim = login(client, "Aigerim@corp.kz")  # first sign-in with the invited email
    assert g["id"] in [x["id"] for x in client.get("/groups", headers=aigerim).json()]
    fams = client.get(f"/groups/{g['id']}/exclusions", headers=org).json()["families"]
    assert "Маркетинг" in fams.values()

    rows = client.get(f"/groups/{g['id']}/roster", headers=org).json()
    assert {r["email"]: r["joined"] for r in rows} == {"aigerim@corp.kz": True, "daniyar@corp.kz": False,
                                                        "madina@corp.kz": False}


def test_existing_account_is_added_at_once_and_join_by_link_keeps_department(client):
    org = login(client, "boss@corp.kz")
    g = make_group(client, org)
    old = login(client, "old@corp.kz")
    r = client.post(f"/groups/{g['id']}/roster", json={"text": "old@corp.kz, Старый, ИТ\nnew@corp.kz, Новый, ИТ"},
                    headers=org).json()
    assert r["joined"] == 1 and r["invited"] == 1
    assert g["id"] in [x["id"] for x in client.get("/groups", headers=old).json()]

    new = login(client, "new@corp.kz")  # joined on sign-in already; the link changes nothing
    assert client.post(f"/invites/{g['invite']['code']}/join", headers=new, json={}).status_code == 200
    fams = client.get(f"/groups/{g['id']}/exclusions", headers=org).json()["families"]
    assert list(fams.values()).count("ИТ") == 2


def test_only_organizer_before_draw(client):
    org = login(client, "boss@corp.kz")
    g = make_group(client, org)
    member = login(client, "m@corp.kz")
    client.post(f"/invites/{g['invite']['code']}/join", headers=member, json={})
    assert client.post(f"/groups/{g['id']}/roster", json={"text": "a@corp.kz"}, headers=member).status_code == 403
    assert client.get(f"/groups/{g['id']}/roster", headers=member).status_code == 403
    assert client.post(f"/groups/{g['id']}/roster", json={"text": "нет почт\nсовсем"}, headers=org).status_code == 422


def test_cancel_pending_invite(client):
    org = login(client, "boss@corp.kz")
    g = make_group(client, org)
    client.post(f"/groups/{g['id']}/roster", json={"text": "gone@corp.kz"}, headers=org)
    inv = client.get(f"/groups/{g['id']}/roster", headers=org).json()[0]
    assert client.delete(f"/groups/{g['id']}/roster/{inv['id']}", headers=org).status_code == 204
    login(client, "gone@corp.kz")
    assert client.get(f"/groups/{g['id']}/roster", headers=org).json() == []


def test_draw_for_300_colleagues_with_departments_is_fast():
    ids = [f"u{i}" for i in range(300)]
    inp = DrawInput(participants=ids, families={u: f"dept{i % 12}" for i, u in enumerate(ids)})
    t = time.perf_counter()
    result = draw(inp)
    assert time.perf_counter() - t < 2
    assert sorted(result) == sorted(ids) and sorted(result.values()) == sorted(ids)
    assert all(a != b and inp.families[a] != inp.families[b] for a, b in result.items())
