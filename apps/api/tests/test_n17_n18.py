"""Acceptance criteria for N17 achievements (031) and N18 mutual rating (032)."""

import io
import json
from datetime import timedelta

import pytest
from conftest import login, make_group
from PIL import Image
from test_n14_n16 import ids_of, make_group_of, pair_map

from app.core.db import SessionLocal, utcnow
from app.integrations import ai
from app.models import Achievement, Assignment, Group, Membership, NotificationLog, Rating
from app.routers import ratings as ratings_router
from app.services import achievements as ach

QUIZ = {"weekend": "plaid", "surprise": "love", "value": "daily", "dream": "book_art", "joke": "love",
        "style": ["minimal"], "interests": ["coffee"], "evening": "alone", "taboo": []}


# ---------- helpers ----------

def badges(client, h) -> dict:
    r = client.get("/me/achievements", headers=h)
    assert r.status_code == 200, r.text
    return r.json()


def earned(client, h) -> dict[str, int]:
    return {b["key"]: b["count"] for b in badges(client, h)["badges"] if b["count"]}


def set_group(gid, **fields):
    with SessionLocal() as db:
        g = db.get(Group, gid)
        for k, v in fields.items():
            setattr(g, k, v)
        db.commit()


def drawn_of(client, n=4, prefix="r"):
    """A drawn group: (group, headers by user id, {giver: receiver})."""
    g, members = make_group_of(client, n, prefix)
    assert client.post(f"/groups/{g['id']}/draw", headers=members[0]).status_code == 200
    _, by_id = ids_of(client, members)
    return g, by_id, pair_map(g["id"])


def receiver_of(pairs, santa):
    return pairs[santa]


def santa_of(pairs, receiver):
    return next(s for s, r in pairs.items() if r == receiver)


# ---------- N17 achievements ----------

def test_quiz_badge_points_and_level(client):
    h = login(client, "quiz@example.com")
    assert client.put("/me/gift-profile", json={"answers": QUIZ, "visible_to_santa": True}, headers=h).status_code == 200
    out = badges(client, h)
    quiz = next(b for b in out["badges"] if b["key"] == "quiz")
    assert quiz["count"] == 1 and quiz["points"] == 10
    assert (out["points"], out["level"], out["to_next"]) == (10, "Эльф-стажер", 20)
    assert out["new"] == ["quiz"]
    assert client.post("/me/achievements/seen", headers=h).status_code == 204
    assert badges(client, h)["new"] == []


def test_levels_by_points():
    assert ach.level(0) == ("Эльф-стажер", 30)
    assert ach.level(30) == ("Эльф", 50)
    assert ach.level(299) == ("Санта", 1)
    assert ach.level(500) == ("Главный Санта", None)


def test_rescuer_badge_only_for_the_backup(client):
    g, members = make_group_of(client, 5, "res")
    gid = g["id"]
    ids, by_id = ids_of(client, members)
    backup = ids[4]
    assert client.put(f"/groups/{gid}/backup", json={"on": True}, headers=by_id[backup]).status_code == 200
    assert client.post(f"/groups/{gid}/draw", headers=members[0]).status_code == 200
    pairs = pair_map(gid)
    quitter = next(s for s, r in pairs.items() if s != backup and r != backup)
    receiver = pairs[quitter]
    assert client.post(f"/groups/{gid}/status/give-up", headers=by_id[quitter]).status_code == 200
    assert client.post(f"/groups/{gid}/rescue", headers=members[0]).json()["rescued"] == 1
    rescue_id = client.get(f"/groups/{gid}/my-rescues", headers=by_id[backup]).json()[0]["rescue_id"]
    assert client.post(f"/groups/{gid}/status/bought?rescue_id={rescue_id}", headers=by_id[backup]).status_code == 204
    assert "rescuer" in earned(client, by_id[backup])
    assert "rescuer" not in earned(client, by_id[quitter])
    assert "rescuer" not in earned(client, by_id[receiver])


def test_group_badges_hidden_until_reveal(client, drawn_group):
    g, members = drawn_group
    for h in members:  # organizer included
        assert client.get(f"/groups/{g['id']}/achievements", headers=h).status_code == 403


def test_group_badges_after_reveal_only_this_group(client):
    g, by_id, _ = drawn_of(client, 3, "rv")
    other = make_group(client, next(iter(by_id.values())), title="Другая")
    uid = next(iter(by_id))
    with SessionLocal() as db:
        db.add(Achievement(user_id=uid, key="on_time", group_id=g["id"]))
        db.add(Achievement(user_id=uid, key="rescuer", group_id=other["id"]))
        db.add(Achievement(user_id=uid, key="quiz", group_id=""))
        db.commit()
    set_group(g["id"], status="revealed")
    rows = client.get(f"/groups/{g['id']}/achievements", headers=by_id[uid]).json()
    mine = next(r for r in rows if r["user_id"] == uid)
    assert mine["keys"] == ["on_time", "quiz"]  # by points; the other group's rescuer is not here


def test_badge_given_once_per_group(client):
    g, by_id, pairs = drawn_of(client, 3, "once")
    santa = next(iter(pairs))
    for _ in range(2):
        client.post(f"/groups/{g['id']}/status/bought", headers=by_id[santa])
        client.delete(f"/groups/{g['id']}/status/bought", headers=by_id[santa])
    with SessionLocal() as db:
        assert db.query(Achievement).filter_by(user_id=santa, key="on_time").count() == 1


def test_sitting_out_gets_no_group_badges(client):
    g, members = make_group_of(client, 4, "sit")
    ids, by_id = ids_of(client, members)
    sitter = ids[3]
    assert client.put(f"/groups/{g['id']}/sit-out", json={"on": True}, headers=by_id[sitter]).status_code == 200
    with SessionLocal() as db:
        grp = db.get(Group, g["id"])
        assert ach.award(db, sitter, "early_wishlist", grp) is False
        assert ach.award(db, sitter, "backup_ready", grp) is False
        assert ach.award(db, sitter, "quiz") is True  # account-wide still counts
        db.commit()


def test_account_deletion_removes_badges(client):
    h = login(client, "gone@example.com")
    client.put("/me/gift-profile", json={"answers": QUIZ, "visible_to_santa": True}, headers=h)
    uid = client.get("/me", headers=h).json()["id"]
    assert client.delete("/me", headers=h).status_code == 204
    with SessionLocal() as db:
        assert db.query(Achievement).filter_by(user_id=uid).count() == 0


def test_badge_notification_goes_only_to_the_owner(client):
    g, by_id, pairs = drawn_of(client, 3, "note")
    santa = next(iter(pairs))
    client.post(f"/groups/{g['id']}/status/bought", headers=by_id[santa])
    with SessionLocal() as db:
        rows = db.query(NotificationLog).filter_by(kind="achievement").all()
        assert rows and {r.user_id for r in rows} == {santa}
        assert all("Санта" not in r.text or "значок" in r.text for r in rows)


def test_early_wishlist_at_draw(client):
    g, members = make_group_of(client, 3, "early")
    ids, by_id = ids_of(client, members)
    for i in range(3):
        client.post(f"/groups/{g['id']}/wishlist/items", headers=by_id[ids[1]],
                    json={"title": f"идея {i}", "url": None, "price": 1000, "comment": None, "image_url": None})
    assert client.post(f"/groups/{g['id']}/draw", headers=members[0]).status_code == 200
    assert "early_wishlist" in earned(client, by_id[ids[1]])
    assert "early_wishlist" not in earned(client, by_id[ids[0]])


def test_on_time_only_three_days_ahead(client):
    g, by_id, pairs = drawn_of(client, 3, "late")
    set_group(g["id"], gift_at=utcnow() + timedelta(days=1))
    santa = next(iter(pairs))
    client.post(f"/groups/{g['id']}/status/bought", headers=by_id[santa])
    assert "on_time" not in earned(client, by_id[santa])


def test_curious_after_three_questions(client):
    g, by_id, pairs = drawn_of(client, 3, "ask")
    santa = next(iter(pairs))
    for key in ("tea_coffee", "sweet"):
        assert client.post(f"/groups/{g['id']}/chat/recipient", json={"question_key": key},
                           headers=by_id[santa]).status_code == 201
    assert "curious" not in earned(client, by_id[santa])
    client.post(f"/groups/{g['id']}/chat/recipient", json={"question_key": "allergy"}, headers=by_id[santa])
    assert "curious" in earned(client, by_id[santa])


def _png() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (40, 30), (200, 30, 60)).save(buf, format="PNG")
    return buf.getvalue()


def test_bullseye_from_gift_score(client, monkeypatch):
    g, by_id, pairs = drawn_of(client, 3, "eye")
    santa = next(iter(pairs))
    shot = ai.GiftAssessment(
        is_gift_photo=True, detected_item="Плед", estimated_price=None,
        subscores=ai.Subscores(wishlist=1, profile=1, no_taboo=1, size_practicality=1, presentation=1),
        explanations=ai.Explanations(wishlist="", profile="", no_taboo="", size_practicality="", presentation=""),
        risks=[], tips=[])
    monkeypatch.setattr(ai, "available", lambda: True)
    monkeypatch.setattr(ai, "assess_gift", lambda *a, **k: shot)
    r = client.post(f"/groups/{g['id']}/gift-score", headers=by_id[santa], data={"price": "8000"},
                    files={"photos": ("g.png", _png(), "image/png")})
    assert r.status_code == 201 and r.json()["level"] == "bullseye"
    assert "bullseye" in earned(client, by_id[santa])


def test_hourly_job_after_gift_day(client):
    g, members = make_group_of(client, 4, "job")
    gid = g["id"]
    ids, by_id = ids_of(client, members)
    org = ids[0]
    client.put(f"/groups/{gid}/backup", json={"on": True}, headers=by_id[ids[1]])
    assert client.post(f"/groups/{gid}/draw", headers=members[0]).status_code == 200
    pairs = pair_map(gid)
    receiver = ids[2]
    with SessionLocal() as db:
        a = db.query(Assignment).filter_by(group_id=gid, receiver_id=receiver).one()
        db.add(Rating(assignment_id=a.id, kind="gift", stars=5))
        db.commit()
    with SessionLocal() as db:
        assert ach.award_due(db) == 0  # gift day has not come
    set_group(gid, gift_at=utcnow() - timedelta(hours=1))
    with SessionLocal() as db:
        assert ach.award_due(db) >= 3
    assert "backup_ready" in earned(client, by_id[ids[1]])
    assert "organizer" in earned(client, by_id[org])
    assert "bullseye" in earned(client, by_id[santa_of(pairs, receiver)])


def test_veteran_after_three_years(client):
    people = [login(client, f"vet{i}@example.com") for i in range(3)]
    ids = [client.get("/me", headers=h).json()["id"] for h in people]
    for year in range(3):
        g = make_group(client, people[0], title=f"Год {year}")
        for h in people[1:]:
            client.post(f"/invites/{g['invite']['code']}/join", headers=h)
        assert client.post(f"/groups/{g['id']}/draw", headers=people[0]).status_code == 200
        set_group(g["id"], gift_at=utcnow() - timedelta(days=year, hours=1))
    with SessionLocal() as db:
        ach.award_due(db)
    assert "veteran" in earned(client, people[1])
    with SessionLocal() as db:
        assert db.query(Achievement).filter_by(user_id=ids[1], key="veteran").count() == 1


def test_best_gift_when_everyone_voted(client):
    g, by_id, pairs = drawn_of(client, 3, "best")
    gid = g["id"]
    set_group(gid, status="revealed", gift_at=utcnow() - timedelta(hours=1))
    star = next(iter(pairs))
    voters = [u for u in by_id if u != star]
    for u in voters:
        assert client.put(f"/groups/{gid}/feed/best", json={"giver_id": star}, headers=by_id[u]).status_code == 204
    assert "best_gift" not in earned(client, by_id[star])  # one member has not voted yet
    other = voters[0]
    client.put(f"/groups/{gid}/feed/best", json={"giver_id": other}, headers=by_id[star])
    assert "best_gift" in earned(client, by_id[star])  # 2 votes to 1


def test_best_gift_settled_three_days_after(client):
    g, by_id, pairs = drawn_of(client, 3, "settle")
    gid = g["id"]
    set_group(gid, status="revealed", gift_at=utcnow() - timedelta(days=4))
    star = next(iter(pairs))
    voter = next(u for u in by_id if u != star)
    client.put(f"/groups/{gid}/feed/best", json={"giver_id": star}, headers=by_id[voter])
    with SessionLocal() as db:
        ach.award_due(db)
    assert "best_gift" in earned(client, by_id[star])


# ---------- N18 mutual rating ----------

def test_rating_waits_for_the_gift(client):
    g, by_id, pairs = drawn_of(client, 3, "wait")
    receiver = next(iter(pairs.values()))
    r = client.put(f"/groups/{g['id']}/rating/gift", json={"stars": 4}, headers=by_id[receiver])
    assert r.status_code == 409


def test_receiver_rates_santa_sees_nobody_else(client):
    g, by_id, pairs = drawn_of(client, 4, "rate")
    gid = g["id"]
    santa = next(iter(pairs))
    receiver = pairs[santa]
    client.post(f"/groups/{gid}/status/received", headers=by_id[receiver])
    r = client.put(f"/groups/{gid}/rating/gift", headers=by_id[receiver],
                   json={"stars": 4, "text": "  Спасибо, очень тепло!  ", "show_in_feed": False})
    assert r.status_code == 200 and r.json()["text"] == "Спасибо, очень тепло!"
    seen = client.get(f"/groups/{gid}/rating", headers=by_id[santa]).json()["as_santa"]
    assert seen["about_me"]["stars"] == 4 and seen["receiver_name"]
    for uid, h in by_id.items():
        if uid in (santa, receiver):
            continue
        dumped = json.dumps(client.get(f"/groups/{gid}/rating", headers=h).json(), ensure_ascii=False)
        assert "очень тепло" not in dumped
    assert "thankful" in earned(client, by_id[receiver])
    with SessionLocal() as db:
        note = db.query(NotificationLog).filter_by(kind="rated_gift").one()
        assert note.user_id == santa


def test_receiver_sees_santa_rating_only_from_gift_day(client):
    g, by_id, pairs = drawn_of(client, 3, "help")
    gid = g["id"]
    santa = next(iter(pairs))
    receiver = pairs[santa]
    client.post(f"/groups/{gid}/status/received", headers=by_id[receiver])
    r = client.put(f"/groups/{gid}/rating/help", json={"stars": 5, "tags": ["wishlist", "wishlist", "answers"]},
                   headers=by_id[santa])
    assert r.status_code == 200 and r.json()["tags"] == ["wishlist", "answers"]
    assert client.get(f"/groups/{gid}/rating", headers=by_id[receiver]).json()["as_receiver"]["about_me"] is None
    with SessionLocal() as db:
        assert db.query(NotificationLog).filter_by(kind="rated_help").count() == 0
    set_group(gid, gift_at=utcnow() - timedelta(hours=1))
    body = client.get(f"/groups/{gid}/rating", headers=by_id[receiver]).json()["as_receiver"]["about_me"]
    assert body == {"stars": 5, "tags": ["wishlist", "answers"]}  # no author, no time
    with SessionLocal() as db:
        assert ratings_router.notify_help_due(db) == 1
        assert db.query(NotificationLog).filter_by(kind="rated_help").one().user_id == receiver


def test_santa_cannot_write_free_text(client):
    g, by_id, pairs = drawn_of(client, 3, "text")
    santa = next(iter(pairs))
    set_group(g["id"], gift_at=utcnow() - timedelta(hours=1))
    r = client.put(f"/groups/{g['id']}/rating/help", json={"stars": 3, "text": "это я, Ержан"}, headers=by_id[santa])
    assert r.status_code == 422
    r = client.put(f"/groups/{g['id']}/rating/help", json={"stars": 3, "tags": ["secret"]}, headers=by_id[santa])
    assert r.status_code == 422


def test_rescued_pair_is_rated_with_the_backup(client):
    g, members = make_group_of(client, 5, "bk")
    gid = g["id"]
    ids, by_id = ids_of(client, members)
    backup = ids[4]
    client.put(f"/groups/{gid}/backup", json={"on": True}, headers=by_id[backup])
    client.post(f"/groups/{gid}/draw", headers=members[0])
    pairs = pair_map(gid)
    quitter = next(s for s, r in pairs.items() if s != backup and r != backup)
    receiver = pairs[quitter]
    client.post(f"/groups/{gid}/status/give-up", headers=by_id[quitter])
    client.post(f"/groups/{gid}/rescue", headers=members[0])
    rescue_id = client.get(f"/groups/{gid}/my-rescues", headers=by_id[backup]).json()[0]["rescue_id"]
    client.post(f"/groups/{gid}/status/received", headers=by_id[receiver])
    assert client.put(f"/groups/{gid}/rating/gift", json={"stars": 5}, headers=by_id[receiver]).status_code == 200
    seen = client.get(f"/groups/{gid}/rating?rescue_id={rescue_id}", headers=by_id[backup]).json()
    assert seen["as_santa"]["about_me"]["stars"] == 5 and seen["as_receiver"] is None
    assert client.put(f"/groups/{gid}/rating/help?rescue_id={rescue_id}", json={"stars": 4},
                      headers=by_id[backup]).status_code == 200
    assert client.get(f"/groups/{gid}/rating", headers=by_id[quitter]).json()["as_santa"] is None
    assert client.get(f"/groups/{gid}/rating?rescue_id={rescue_id}", headers=by_id[quitter]).status_code == 404
    with SessionLocal() as db:
        assert db.query(NotificationLog).filter_by(kind="rated_gift").one().user_id == backup


def test_rating_closes_a_week_after_gift_day(client):
    g, by_id, pairs = drawn_of(client, 3, "week")
    receiver = next(iter(pairs.values()))
    set_group(g["id"], gift_at=utcnow() - timedelta(days=8))
    r = client.put(f"/groups/{g['id']}/rating/gift", json={"stars": 4}, headers=by_id[receiver])
    assert r.status_code == 409


def test_organizer_sees_only_a_count(client):
    g, by_id, pairs = drawn_of(client, 3, "org")
    gid = g["id"]
    org = next(h for u, h in by_id.items() if client.get(f"/groups/{gid}", headers=h).json()["is_organizer"])
    assert client.get(f"/groups/{gid}/insights", headers=org).json()["rated"] == 0
    set_group(gid, gift_at=utcnow() - timedelta(hours=1))
    for receiver in pairs.values():
        client.put(f"/groups/{gid}/rating/gift", json={"stars": 2, "text": "секрет"}, headers=by_id[receiver])
    out = client.get(f"/groups/{gid}/insights", headers=org).json()
    assert out["rated"] == 3
    assert "секрет" not in json.dumps(out, ensure_ascii=False)


def test_feed_stars_only_with_consent(client):
    g, by_id, pairs = drawn_of(client, 3, "feed")
    gid = g["id"]
    set_group(gid, gift_at=utcnow() - timedelta(hours=1))
    shown, hidden = list(pairs.values())[:2]
    client.put(f"/groups/{gid}/rating/gift", json={"stars": 5, "show_in_feed": True}, headers=by_id[shown])
    client.put(f"/groups/{gid}/rating/gift", json={"stars": 1}, headers=by_id[hidden])
    set_group(gid, status="revealed")
    items = {i["receiver"]["user_id"]: i for i in client.get(f"/groups/{gid}/feed", headers=by_id[shown]).json()["items"]}
    assert items[shown]["stars"] == 5
    assert items[hidden]["stars"] is None


def test_my_average_from_two_ratings(client):
    people = [login(client, f"avg{i}@example.com") for i in range(3)]
    ids = [client.get("/me", headers=h).json()["id"] for h in people]
    by_id = dict(zip(ids, people))
    stars = iter([4, 5])
    for year in range(2):
        g = make_group(client, people[0], title=f"Год {year}")
        for h in people[1:]:
            client.post(f"/invites/{g['invite']['code']}/join", headers=h)
        client.post(f"/groups/{g['id']}/draw", headers=people[0])
        set_group(g["id"], gift_at=utcnow() - timedelta(hours=1))
        receiver = pair_map(g["id"])[ids[0]]
        client.put(f"/groups/{g['id']}/rating/gift", json={"stars": next(stars)}, headers=by_id[receiver])
        out = client.get("/me/ratings", headers=people[0]).json()["as_santa"]
        assert out["count"] == year + 1
        assert out["average"] == (None if year == 0 else 4.5)


def test_rating_row_has_no_author():
    cols = {c.name for c in Rating.__table__.columns}
    assert not cols & {"user_id", "giver_id", "receiver_id", "author_id"}


def test_sitting_out_member_has_no_rating_sides(client):
    g, members = make_group_of(client, 4, "so")
    ids, by_id = ids_of(client, members)
    sitter = ids[3]
    client.put(f"/groups/{g['id']}/sit-out", json={"on": True}, headers=by_id[sitter])
    client.post(f"/groups/{g['id']}/draw", headers=members[0])
    out = client.get(f"/groups/{g['id']}/rating", headers=by_id[sitter]).json()
    assert out["as_receiver"] is None and out["as_santa"] is None


@pytest.mark.parametrize("path", ["/rating/gift", "/rating/help"])
def test_rating_needs_a_drawn_group(client, path):
    h = login(client, "open@example.com")
    g = make_group(client, h)
    assert client.put(f"/groups/{g['id']}{path}", json={"stars": 3}, headers=h).status_code == 409
    with SessionLocal() as db:
        assert db.query(Membership).filter_by(group_id=g["id"]).count() == 1


# ---------- year summary ----------

def test_summary_only_after_reveal_with_counts_and_best(client):
    g, by_id, pairs = drawn_of(client, 3, "sum")
    gid = g["id"]
    h = next(iter(by_id.values()))
    assert client.get(f"/groups/{gid}/summary", headers=h).status_code == 403
    receiver = next(iter(pairs.values()))
    assert client.post(f"/groups/{gid}/status/received", headers=by_id[receiver]).status_code == 204
    set_group(gid, status="revealed")
    winner = next(iter(pairs))
    for voter in [u for u in by_id if u != winner]:
        assert client.put(f"/groups/{gid}/feed/best", json={"giver_id": winner}, headers=by_id[voter]).status_code == 204
    client.post(f"/groups/{gid}/feed/{winner}/reactions/heart", headers=h)
    with SessionLocal() as db:
        db.add(Achievement(user_id=winner, key="on_time", group_id=gid))
        db.add(Achievement(user_id=winner, key="quiz", group_id=""))  # account-wide: not this group's
        db.commit()
    out = client.get(f"/groups/{gid}/summary", headers=h).json()
    assert (out["players"], out["gifts"], out["received"], out["rescued"], out["reactions"]) == (3, 3, 1, 0, 1)
    assert out["best"]["giver"]["user_id"] == winner and out["best"]["receiver"]["user_id"] == pairs[winner]
    assert out["badges"] == 1
    assert "stars" not in json.dumps(out)


def test_summary_no_best_on_tie(client):
    g, by_id, _ = drawn_of(client, 3, "tie")
    set_group(g["id"], status="revealed")
    out = client.get(f"/groups/{g['id']}/summary", headers=next(iter(by_id.values()))).json()
    assert out["best"] is None and out["gifts"] == 3
