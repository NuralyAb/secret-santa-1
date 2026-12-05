"""Acceptance criteria for specs N1-N13 (015-027)."""

import json
import random
from datetime import timedelta

import httpx
import pytest

from app.integrations import bot, linkpreview
from app.services import notify, spoiler
from app.core.config import get_settings
from app.core.db import SessionLocal, utcnow
from app.services.draw import DrawInput, draw
from app.main import app
from app.models import Assignment, DeliveryAddress, Group, User
from conftest import login, make_group


def pairs_of(client, gid, members):
    """{giver_headers_index: receiver_user_id} and {user_id: headers}."""
    ids = [client.get("/me", headers=h).json()["id"] for h in members]
    by_id = dict(zip(ids, members))
    rec = {uid: client.get(f"/groups/{gid}/my-recipient", headers=by_id[uid]).json()["user_id"] for uid in ids}
    return ids, by_id, rec


def set_group(gid, **values):
    with SessionLocal() as db:
        g = db.get(Group, gid)
        for k, v in values.items():
            setattr(g, k, v)
        db.commit()


# ---------- N1 bot ----------

def test_webhook_rejects_wrong_secret(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "telegram_webhook_secret", "s3cret")
    r = client.post("/telegram/webhook/wrong", json={}, headers={"X-Telegram-Bot-Api-Secret-Token": "wrong"})
    assert r.status_code == 403


def test_start_with_code_opens_join(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "telegram_webhook_secret", "s3cret")
    sent = []
    monkeypatch.setattr(notify, "_send_telegram", lambda *a: sent.append(a))
    upd = {"message": {"chat": {"id": 42}, "text": "/start ABC123", "from": {"language_code": "ru"}}}
    r = client.post("/telegram/webhook/s3cret", json=upd, headers={"X-Telegram-Bot-Api-Secret-Token": "s3cret"})
    assert r.status_code == 200
    assert sent and sent[0][0] == 42 and sent[0][2].endswith("/join/ABC123")


def test_start_without_code_and_telegram_failure(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "telegram_webhook_secret", "s3cret")

    def boom(*a):
        raise httpx.ConnectError("down")

    monkeypatch.setattr(notify, "_send_telegram", boom)
    upd = {"message": {"chat": {"id": 1}, "text": "/start"}}
    assert bot.reply_for(upd)[2] == get_settings().public_web_url
    r = client.post("/telegram/webhook/s3cret", json=upd, headers={"X-Telegram-Bot-Api-Secret-Token": "s3cret"})
    assert r.status_code == 200


# ---------- N2 marketplace links ----------

LD_PAGE = """<html><head><title>Shop</title>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Термокружка 450 мл",
"image":["/img/mug.jpg"],"offers":{"@type":"Offer","price":"7990","priceCurrency":"KZT"}}</script>
<meta property="og:title" content="Other title"></head></html>"""
OG_PAGE = """<html><head><meta property="og:title" content="Наушники"><meta property="og:image"
content="https://cdn.example.com/a.jpg"><meta property="product:price:amount" content="12 490,00">
<meta property="product:price:currency" content="kzt"></head></html>"""


def test_parse_json_ld_first():
    out = linkpreview.parse_html(LD_PAGE, "https://shop.example.com/p/1")
    assert out["title"] == "Термокружка 450 мл" and out["price"] == 7990 and out["currency"] == "KZT"
    assert out["image_url"] == "https://shop.example.com/img/mug.jpg"


def test_parse_open_graph():
    out = linkpreview.parse_html(OG_PAGE, "https://shop.example.com/p/2")
    assert out["title"] == "Наушники" and out["price"] == 12490 and out["currency"] == "KZT"
    assert out["image_url"] == "https://cdn.example.com/a.jpg"


@pytest.mark.parametrize("url", ["http://127.0.0.1/", "http://10.0.0.1/x", "http://169.254.169.254/latest",
                                 "file:///etc/passwd", "http://[::1]/", "gopher://example.com",
                                 "http://user:pw@example.com/"])
def test_unsafe_urls_rejected(client, url):
    h = login(client, "links@example.com")
    assert client.post("/link-preview", json={"url": url}, headers=h).status_code == 422


def test_redirect_to_private_rejected(monkeypatch):
    monkeypatch.setattr(linkpreview, "_public", lambda host: host == "shop.example.com")

    def handler(request):
        return httpx.Response(302, headers={"location": "http://internal.local/admin"})

    real = httpx.Client
    monkeypatch.setattr(linkpreview.httpx, "Client", lambda **kw: real(transport=httpx.MockTransport(handler), **kw))
    with pytest.raises(linkpreview.UnsafeUrl):
        linkpreview.fetch("https://shop.example.com/p")


def test_unreachable_page_gives_empty_fields(monkeypatch):
    monkeypatch.setattr(linkpreview, "_public", lambda host: True)

    def handler(request):
        return httpx.Response(200, headers={"content-type": "application/pdf"}, content=b"%PDF")

    real = httpx.Client
    monkeypatch.setattr(linkpreview.httpx, "Client", lambda **kw: real(transport=httpx.MockTransport(handler), **kw))
    out = linkpreview.fetch("https://shop.example.com/file.pdf")
    assert out["title"] is None and out["price"] is None


def test_wishlist_item_keeps_image(client):
    h = login(client, "img@example.com")
    g = make_group(client, h)
    r = client.post(f"/groups/{g['id']}/wishlist/items", headers=h,
                    json={"title": "Кружка", "price": 12000, "image_url": "https://cdn.example.com/a.jpg"})
    assert r.status_code == 201
    assert r.json()["image_url"] == "https://cdn.example.com/a.jpg" and r.json()["over_budget"] is True


# ---------- N3 quick questions ----------

def test_quick_question_flow(client, drawn_group):
    g, members = drawn_group
    gid = g["id"]
    ids, by_id, rec = pairs_of(client, gid, members)
    santa = ids[0]
    receiver = rec[santa]
    assert client.post(f"/groups/{gid}/chat/recipient", json={"question_key": "nope"},
                       headers=by_id[santa]).status_code == 422
    q = client.post(f"/groups/{gid}/chat/recipient", json={"question_key": "tea_coffee"}, headers=by_id[santa])
    assert q.status_code == 201 and q.json()["kind"] == "question"
    qid = q.json()["id"]
    # receiver cannot ask
    assert client.post(f"/groups/{gid}/chat/santa", json={"question_key": "tea_coffee"},
                       headers=by_id[receiver]).status_code == 422
    # someone else cannot answer it
    stranger = next(u for u in ids if u not in (santa, receiver))
    assert client.post(f"/groups/{gid}/chat/santa", json={"answer_to": qid, "option": "tea"},
                       headers=by_id[stranger]).status_code == 404
    a = client.post(f"/groups/{gid}/chat/santa", json={"answer_to": qid, "option": "tea"}, headers=by_id[receiver])
    assert a.status_code == 201 and a.json()["body"] == "Чай"
    assert client.post(f"/groups/{gid}/chat/santa", json={"answer_to": qid, "option": "coffee"},
                       headers=by_id[receiver]).status_code == 409
    msgs = client.get(f"/groups/{gid}/chat/recipient", headers=by_id[santa]).json()
    question = next(m for m in msgs if m["kind"] == "question")
    assert question["payload"]["answer"] == "Чай"
    assert any(m["kind"] == "answer" for m in msgs)


def test_free_text_answer(client, drawn_group):
    g, members = drawn_group
    ids, by_id, rec = pairs_of(client, g["id"], members)
    q = client.post(f"/groups/{g['id']}/chat/recipient", json={"question_key": "has_already"},
                    headers=by_id[ids[0]]).json()
    r = client.post(f"/groups/{g['id']}/chat/santa", json={"answer_to": q["id"], "option": "Брелоки"},
                    headers=by_id[rec[ids[0]]])
    assert r.status_code == 201 and r.json()["body"] == "Брелоки"


# ---------- N4 checklist ----------

def test_checklist_steps(client, drawn_group):
    g, members = drawn_group
    gid = g["id"]
    ids, by_id, rec = pairs_of(client, gid, members)  # pairs_of opened my-recipient for everyone
    santa = ids[1]
    c = client.get(f"/groups/{gid}/checklist", headers=by_id[santa]).json()
    steps = {s["key"]: s for s in c["steps"]}
    assert steps["wishlist"]["done"] and not steps["bought"]["done"]
    assert c["days_left"] >= 9
    client.post(f"/groups/{gid}/status/bought", headers=by_id[santa])
    client.post(f"/groups/{gid}/status/wrapped", headers=by_id[santa])
    client.post(f"/groups/{gid}/status/received", headers=by_id[rec[santa]])
    steps = {s["key"]: s for s in client.get(f"/groups/{gid}/checklist", headers=by_id[santa]).json()["steps"]}
    assert steps["bought"]["done"] and steps["wrapped"]["done"] and steps["handed"]["done"]


def test_checklist_needs_a_drawn_pair(client):
    h = login(client, "solo@example.com")
    g = make_group(client, h)
    assert client.get(f"/groups/{g['id']}/checklist", headers=h).status_code == 409


# ---------- N5 feed ----------

def test_feed(client, drawn_group):
    g, members = drawn_group
    gid = g["id"]
    ids, by_id, rec = pairs_of(client, gid, members)
    assert client.get(f"/groups/{gid}/feed", headers=members[0]).status_code == 403
    set_group(gid, status="revealed")
    target = ids[2]
    for _ in range(2):
        client.post(f"/groups/{gid}/feed/{target}/reactions/heart", headers=by_id[ids[0]])
    feed = client.get(f"/groups/{gid}/feed", headers=by_id[ids[0]]).json()
    item = next(i for i in feed["items"] if i["giver"]["user_id"] == target)
    assert item["reactions"]["heart"] == 1 and item["my_reactions"] == ["heart"]
    assert client.put(f"/groups/{gid}/feed/best", json={"giver_id": ids[0]},
                      headers=by_id[ids[0]]).status_code == 422
    client.put(f"/groups/{gid}/feed/best", json={"giver_id": ids[3]}, headers=by_id[ids[0]])
    client.put(f"/groups/{gid}/feed/best", json={"giver_id": target}, headers=by_id[ids[0]])
    feed = client.get(f"/groups/{gid}/feed", headers=by_id[ids[1]]).json()
    assert feed["winner"] == target
    assert sum(i["best_votes"] for i in feed["items"]) == 1


# ---------- N6 organizer hints ----------

def test_insights_and_nudges(client, drawn_group):
    g, members = drawn_group
    gid = g["id"]
    org = members[0]
    assert client.get(f"/groups/{gid}/insights", headers=members[1]).status_code == 403
    info = client.get(f"/groups/{gid}/insights", headers=org).json()
    assert len(info["no_wishlist"]) == 6 and info["not_bought"] == 6
    r1 = client.post(f"/groups/{gid}/nudge", json={"kind": "wishlist"}, headers=org).json()
    r2 = client.post(f"/groups/{gid}/nudge", json={"kind": "wishlist"}, headers=org).json()
    assert r1["sent"] == 6 and r2["sent"] == 0
    r = client.post(f"/groups/{gid}/nudge", json={"kind": "bought"}, headers=org).json()
    assert set(r) == {"sent"} and r["sent"] == 6


# ---------- N7 templates ----------

def test_templates_and_family_hint(client):
    t = client.get("/group-templates").json()["templates"]
    assert {x["key"] for x in t} == {"office", "family", "friends"}
    h = login(client, "fam@example.com")
    g = make_group(client, h, template="family")
    assert g["template"] == "family"
    hints = client.get(f"/groups/{g['id']}/insights", headers=h).json()["hints"]
    assert any(x["kind"] == "families" for x in hints)


# ---------- N8 repeat ----------

def test_repeat_copies_and_avoids_last_pairs(client, drawn_group):
    g, members = drawn_group
    gid = g["id"]
    org = members[0]
    with SessionLocal() as db:
        old = {(a.giver_id, a.receiver_id) for a in db.query(Assignment).filter_by(group_id=gid)}
    r = client.post(f"/groups/{gid}/repeat", json={}, headers=org)
    assert r.status_code == 201, r.text
    ng = r.json()
    assert ng["members_count"] == 6 and ng["budget_max"] == g["budget_max"]
    assert ng["previous_group_id"] == gid
    assert client.post(f"/groups/{ng['id']}/draw", headers=org).status_code == 200
    with SessionLocal() as db:
        new = {(a.giver_id, a.receiver_id) for a in db.query(Assignment).filter_by(group_id=ng["id"])}
    assert not (old & new)


def test_repeat_before_draw_and_leave(client):
    org = login(client, "o@example.com")
    g = make_group(client, org)
    assert client.post(f"/groups/{g['id']}/repeat", json={}, headers=org).status_code == 409
    h = login(client, "l@example.com")
    client.post(f"/invites/{g['invite']['code']}/join", headers=h)
    assert client.post(f"/groups/{g['id']}/leave", headers=h).status_code == 204
    assert client.get(f"/groups/{g['id']}", headers=h).status_code == 404
    assert client.post(f"/groups/{g['id']}/leave", headers=org).status_code == 409  # N15 makes it 409


def test_forbidden_pairs_property():
    rng = random.Random(7)
    for _ in range(200):
        n = rng.randint(4, 12)
        people = [f"u{i}" for i in range(n)]
        last = draw(DrawInput(people), rng)
        new = draw(DrawInput(people, forbidden=list(last.items())), rng)
        assert all(new[g] != last[g] for g in people)


def test_three_people_reverse_cycle():
    people = ["a", "b", "c"]
    new = draw(DrawInput(people, forbidden=[("a", "b"), ("b", "c"), ("c", "a")]))
    assert new == {"a": "c", "c": "b", "b": "a"}


# ---------- N10 joint gift ----------

def test_collab(client, drawn_group):
    g, members = drawn_group
    gid = g["id"]
    ids, by_id, rec = pairs_of(client, gid, members)
    santa, receiver = ids[0], rec[ids[0]]
    helpers = [u for u in ids if u not in (santa, receiver)]
    c = client.post(f"/groups/{gid}/collabs", json={"title": "Наушники", "target": 25000}, headers=by_id[santa])
    assert c.status_code == 201 and c.json()["mine"] is True
    cid = c.json()["id"]
    assert client.post(f"/groups/{gid}/collabs", json={"title": "x", "target": 100},
                       headers=by_id[santa]).status_code == 409
    assert client.get(f"/groups/{gid}/collabs", headers=by_id[receiver]).json() == []
    assert client.put(f"/groups/{gid}/collabs/{cid}/pledge", json={"amount": 5000},
                      headers=by_id[receiver]).status_code == 404
    assert client.put(f"/groups/{gid}/collabs/{cid}/pledge", json={"amount": 10001},
                      headers=by_id[helpers[0]]).status_code == 422
    client.put(f"/groups/{gid}/collabs/{cid}/pledge", json={"amount": 5000}, headers=by_id[helpers[0]])
    seen = client.put(f"/groups/{gid}/collabs/{cid}/pledge", json={"amount": 3000}, headers=by_id[helpers[1]]).json()
    assert seen["mine"] is False and santa not in json.dumps(seen)
    assert seen["pledged"] == 8000 and seen["collected"] == 18000
    r = client.get(f"/groups/{gid}/my-recipient", headers=by_id[santa]).json()
    assert r["pooled_budget_max"] == 18000


# ---------- N11 hidden delivery ----------

def test_delivery(client, drawn_group):
    g, members = drawn_group
    gid = g["id"]
    ids, by_id, rec = pairs_of(client, gid, members)
    santa, receiver = ids[0], rec[ids[0]]
    assert client.post(f"/groups/{gid}/delivery", json={"size": "S"}, headers=by_id[santa]).status_code == 409
    addr = {"city": "Алматы", "address": "ул. Абая 150, кв 12", "phone": "+77011234567", "note": "домофон 12"}
    assert client.put(f"/groups/{gid}/delivery-address", json=addr, headers=by_id[receiver]).status_code == 200
    with SessionLocal() as db:
        raw = db.get(DeliveryAddress, (gid, receiver)).data_enc
    assert "Абая" not in raw and "7011234567" not in raw
    st = client.get(f"/groups/{gid}/delivery", headers=by_id[santa]).json()
    assert st["address_ready"] is True
    d = client.post(f"/groups/{gid}/delivery", json={"size": "M"}, headers=by_id[santa])
    assert d.status_code == 201
    inc = client.get(f"/groups/{gid}/delivery", headers=by_id[receiver]).json()["incoming"]
    assert inc["tracking"] == d.json()["tracking"]
    # attacker: the Santa calls every GET route and never sees the address
    for path, ops in app.openapi()["paths"].items():
        if "get" in ops and "{group_id}" in path and "{" not in path.replace("{group_id}", ""):
            body = client.get(path.replace("{group_id}", gid), headers=by_id[santa]).text
            assert "Абая" not in body and "7011234567" not in body, path


def test_purge_addresses(client):
    from app.services.jobs import purge_delivery_addresses

    h = login(client, "p@example.com")
    g = make_group(client, h)
    client.put(f"/groups/{g['id']}/delivery-address", headers=h,
               json={"city": "Астана", "address": "пр. Мира 1", "phone": "+77000000000"})
    set_group(g["id"], gift_at=utcnow() - timedelta(days=8))
    with SessionLocal() as db:
        assert purge_delivery_addresses(db) == 1


# ---------- N12 anti-spoiler ----------

def test_spoiler_guard(client, drawn_group):
    g, members = drawn_group
    gid = g["id"]
    ids, by_id, rec = pairs_of(client, gid, members)
    santa = ids[0]
    client.patch("/me", json={"name": "Дана Серикова"}, headers=by_id[santa])
    chk = client.post(f"/groups/{gid}/chat/recipient/check", json={"body": "Привет! Это Дана, не говори никому"},
                      headers=by_id[santa]).json()
    assert chk["risk"] == "high"
    ok = client.post(f"/groups/{gid}/chat/recipient/check", json={"body": "Что ты любишь больше, чай или кофе?"},
                     headers=by_id[santa]).json()
    assert ok["risk"] == "none"
    r = client.post(f"/groups/{gid}/chat/recipient", json={"body": "Обнимаю, твоя Дана"}, headers=by_id[santa])
    assert r.status_code == 409 and r.json()["detail"]["code"] == "spoiler"
    r = client.post(f"/groups/{gid}/chat/recipient", json={"body": "Обнимаю, твоя Дана", "force": True},
                    headers=by_id[santa])
    assert r.status_code == 201
    assert client.post(f"/groups/{gid}/chat/santa/check", json={"body": "x"},
                       headers=by_id[rec[santa]]).status_code in (404, 405)


def test_spoiler_name_is_not_a_prefix_of_other_words():
    u = User(name="Анна", email=None)
    assert spoiler.local_check("Прочитала аннотацию к книге", u).risk == "none"
    assert spoiler.local_check("Привет от Анны", u).risk == "high"


# ---------- N13 QR handover ----------

def test_handover_claim(client, drawn_group):
    g, members = drawn_group
    gid = g["id"]
    ids, by_id, rec = pairs_of(client, gid, members)
    santa, receiver = ids[0], rec[ids[0]]
    stranger = next(u for u in ids if u not in (santa, receiver))
    token = client.post(f"/groups/{gid}/handover-code", headers=by_id[santa]).json()["token"]
    with SessionLocal() as db:
        a = db.query(Assignment).filter_by(group_id=gid, giver_id=santa).one()
        assert a.handover_hash and token not in a.handover_hash
    assert client.post(f"/claim/{token}", headers=by_id[stranger]).status_code == 404
    assert client.post("/claim/garbage", headers=by_id[stranger]).json() == \
        client.post(f"/claim/{token}", headers=by_id[stranger]).json()
    r = client.post(f"/claim/{token}", headers=by_id[receiver])
    assert r.status_code == 200 and santa not in r.text
    assert client.get(f"/groups/{gid}", headers=by_id[receiver]).json()["my_status"]["received"] is True
    assert client.post(f"/claim/{token}", headers=by_id[receiver]).status_code == 200


# ---------- N9 i18n (server side) ----------

def test_kazakh_notification_text():
    text = notify.t("kk", "drawn", title="Офис")
    assert "жеребе" in text and "Офис" in text
    assert notify.t("de", "drawn", title="X") == notify.t("ru", "drawn", title="X")
