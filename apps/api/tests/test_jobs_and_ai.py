"""Scheduled jobs (specs 004, 008, 013, 025), photo gift scoring with a stubbed model (F2),
the Claude client wrapper and the reveal vote (R1)."""

import io
import os
from datetime import timedelta
from types import SimpleNamespace

import pytest
from PIL import Image
from sqlalchemy import select, update

from app.core import scheduler
from app.core.config import get_settings
from app.core.db import SessionLocal, utcnow
from app.integrations import ai
from app.models import Assignment, Delivery, DeliveryAddress, GiftScore, Group, Membership, NotificationLog
from app.services import jobs
from tests.conftest import login, make_group


def _group(client, n_members: int):
    org = login(client, "org@example.com")
    g = make_group(client, org)
    hs = [org]
    for i in range(n_members - 1):
        h = login(client, f"m{i}@example.com")
        assert client.post(f"/invites/{g['invite']['code']}/join", headers=h).status_code == 200
        hs.append(h)
    return g, hs


def _set_group(gid: str, **values):
    with SessionLocal() as db:
        db.execute(update(Group).where(Group.id == gid).values(**values))
        db.commit()


def _kinds(kind: str) -> int:
    with SessionLocal() as db:
        return len(db.scalars(select(NotificationLog).where(NotificationLog.kind == kind)).all())


# ---------- jobs ----------

def test_auto_draw_runs_due_groups_and_catches_up(client):
    g, _ = _group(client, 4)
    _set_group(g["id"], draw_at=utcnow() - timedelta(minutes=5))
    with SessionLocal() as db:
        assert jobs.auto_draw_due(db) == 1
        assert db.get(Group, g["id"]).status == "drawn"
        assert len(db.scalars(select(Assignment).where(Assignment.group_id == g["id"])).all()) == 4
        assert jobs.auto_draw_due(db) == 0  # already drawn: nothing to do


def test_auto_draw_failure_tells_the_organizer_once(client):
    g, _ = _group(client, 2)  # too few to draw
    _set_group(g["id"], draw_at=utcnow() - timedelta(minutes=5))
    with SessionLocal() as db:
        assert jobs.auto_draw_due(db) == 0
        assert jobs.auto_draw_due(db) == 0
        assert db.get(Group, g["id"]).status == "open"
    assert _kinds("draw_failed") == 1


def test_gift_reminders_3_and_1_days_before_skip_sitting_out_and_dedupe(client):
    g, hs = _group(client, 5)
    sitter = client.get("/me", headers=hs[4]).json()["id"]
    assert client.put(f"/groups/{g['id']}/sit-out", json={"on": True}, headers=hs[4]).status_code == 200
    assert client.post(f"/groups/{g['id']}/draw", headers=hs[0]).status_code == 200

    _set_group(g["id"], gift_at=utcnow() + timedelta(days=3, hours=1))
    with SessionLocal() as db:
        assert jobs.send_gift_reminders(db) == 4
        assert jobs.send_gift_reminders(db) == 0  # once per day mark
        assert not db.scalars(select(NotificationLog).where(NotificationLog.user_id == sitter)).all()

    _set_group(g["id"], gift_at=utcnow() + timedelta(days=5))
    with SessionLocal() as db:
        assert jobs.send_gift_reminders(db) == 0


def _pair(client, drawn_group):
    g, _ = drawn_group
    with SessionLocal() as db:
        return g, db.scalars(select(Assignment).where(Assignment.group_id == g["id"])).first()


def test_cleanup_photos_removes_old_private_photos_only(client, drawn_group):
    g, a = _pair(client, drawn_group)
    upload = get_settings().upload_dir
    keys = {}
    with SessionLocal() as db:
        for name, keep, age in (("old", False, 30), ("kept", True, 30), ("fresh", False, 1)):
            key = f"{name}-{a.id}.jpg"
            open(os.path.join(upload, key), "wb").write(b"x")
            db.add(GiftScore(assignment_id=a.id, score=50, level="good", breakdown={}, photo_key=key,
                             keep_for_reveal=keep, created_at=utcnow() - timedelta(hours=age)))
            keys[name] = key
        db.add(GiftScore(assignment_id=a.id, score=50, level="good", breakdown={}, photo_key="missing.jpg",
                         created_at=utcnow() - timedelta(hours=30)))
        db.commit()
        assert jobs.cleanup_photos(db) == 2  # the old one and the one whose file is already gone
    assert not os.path.exists(os.path.join(upload, keys["old"]))
    assert os.path.exists(os.path.join(upload, keys["kept"]))
    assert os.path.exists(os.path.join(upload, keys["fresh"]))


def test_delivery_addresses_purged_7_days_after_gift_day(client, drawn_group):
    g, _ = drawn_group
    with SessionLocal() as db:
        uid = db.scalars(select(Membership.user_id).where(Membership.group_id == g["id"])).first()
        db.add(DeliveryAddress(group_id=g["id"], user_id=uid, data_enc="x"))
        db.commit()
        assert jobs.purge_delivery_addresses(db) == 0
    _set_group(g["id"], gift_at=utcnow() - timedelta(days=8))
    with SessionLocal() as db:
        assert jobs.purge_delivery_addresses(db) == 1
        assert not db.scalars(select(DeliveryAddress)).all()


def test_mock_courier_moves_one_step_a_minute_and_marks_received(client, drawn_group):
    g, a = _pair(client, drawn_group)
    old = utcnow() - timedelta(minutes=2)
    with SessionLocal() as db:
        db.add(Delivery(assignment_id=a.id, provider="mock", tracking="T1", updated_at=old))
        db.commit()
        assert jobs.advance_deliveries(db) == 1
        assert db.scalars(select(Delivery)).one().status == "courier"
        assert jobs.advance_deliveries(db) == 0  # less than a minute since the last step
        db.execute(update(Delivery).values(updated_at=old))
        db.commit()
        assert jobs.advance_deliveries(db) == 1
        assert db.scalars(select(Delivery)).one().status == "delivered"
        assert db.get(Assignment, a.id).received_at is not None
    assert _kinds("gift_handed") == 1


def test_scheduler_registers_every_job_and_survives_a_failing_one(monkeypatch):
    started = []
    monkeypatch.setattr(scheduler.BackgroundScheduler, "start", lambda self: started.append(True))
    sched = scheduler.start()
    assert started
    assert {j.id for j in sched.get_jobs()} == {"auto_draw_due", "send_gift_reminders", "cleanup_photos",
                                                  "purge_delivery_addresses", "advance_deliveries", "alert_at_risk",
                                                  "award_due", "notify_help_due"}

    def boom(db):
        raise RuntimeError("job failed")

    scheduler.run_job(boom)  # logged and rolled back, never raised


# ---------- photo gift scoring with a stubbed model ----------

def _png(size=(40, 30)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, (200, 30, 60)).save(buf, format="PNG")
    return buf.getvalue()


def _assessment(**kw) -> ai.GiftAssessment:
    base = dict(
        is_gift_photo=True, detected_item="Набор чая", estimated_price=ai.Price(min=6000, max=8000, currency="KZT"),
        subscores=ai.Subscores(wishlist=1, profile=0.8, no_taboo=1, size_practicality=0.7, presentation=0.5),
        explanations=ai.Explanations(wishlist="Есть в вишлисте", profile="Любит чай", no_taboo="Без табу",
                                     size_practicality="Удобно", presentation="Упаковки не видно"),
        risks=["r1", "r2", "r3", "r4"], tips=["t1"],
    )
    return ai.GiftAssessment(**(base | kw))


@pytest.fixture
def stub_ai(monkeypatch):
    calls = {}

    def assess(images, ctx, lang):
        calls["images"], calls["ctx"] = images, ctx
        return calls.get("result", _assessment())

    monkeypatch.setattr(ai, "available", lambda: True)
    monkeypatch.setattr(ai, "assess_gift", assess)
    return calls


def _score(client, gid, h, files=None, **data):
    files = files or [("photos", ("gift.png", _png(), "image/png"))]
    return client.post(f"/groups/{gid}/gift-score", headers=h, files=files, data={k: str(v) for k, v in data.items()})


def test_gift_score_end_to_end_with_stubbed_model(client, drawn_group, stub_ai):
    g, hs = drawn_group
    h = hs[1]
    r = _score(client, g["id"], h, keep_for_reveal="true")
    assert r.status_code == 201, r.text
    out = r.json()
    assert 0 <= out["score"] <= 100
    assert out["price_source"] == "estimate" and out["price_used"] == 7000
    assert len(out["risks"]) == 3  # trimmed
    assert {c["key"] for c in out["criteria"]} >= {"budget", "wishlist"}
    assert "@" not in str(stub_ai["ctx"])  # constitution 4.5: no emails go to the model
    assert len(stub_ai["images"]) == 1

    r = _score(client, g["id"], h, price=9000)
    assert r.status_code == 201 and r.json()["price_source"] == "santa"

    stub_ai["result"] = _assessment(estimated_price=None)
    r = _score(client, g["id"], h)
    assert r.json()["price_source"] == "unknown" and r.json()["price_used"] is None

    scores = client.get(f"/groups/{g['id']}/gift-scores", headers=h).json()
    assert len(scores) == 3
    photo = f"/groups/{g['id']}/photos/{scores[-1]['id']}"
    assert client.get(photo, headers=h).status_code == 200
    others = [x for x in hs if x is not h]
    assert all(client.get(photo, headers=x).status_code == 404 for x in others)  # not revealed yet
    assert client.get(f"/groups/{g['id']}/photos/nope", headers=h).status_code == 404


def test_gift_score_rejects_bad_input_and_model_failures(client, drawn_group, stub_ai, monkeypatch):
    g, hs = drawn_group
    h = hs[2]
    gid = g["id"]
    four = [("photos", (f"{i}.png", _png(), "image/png")) for i in range(4)]
    assert _score(client, gid, h, files=four).status_code == 422
    assert _score(client, gid, h, files=[("photos", ("a.gif", b"GIF89a", "image/gif"))]).status_code == 422
    assert _score(client, gid, h, files=[("photos", ("a.png", b"not an image", "image/png"))]).status_code == 422

    stub_ai["result"] = _assessment(is_gift_photo=False)
    assert _score(client, gid, h).status_code == 422

    def down(*a, **k):
        raise ai.AIUnavailable("timeout")

    monkeypatch.setattr(ai, "assess_gift", down)
    assert _score(client, gid, h).status_code == 503

    monkeypatch.setattr(ai, "available", lambda: False)
    assert _score(client, gid, h).status_code == 503


def test_gift_score_daily_limit(client, drawn_group, stub_ai, monkeypatch):
    g, hs = drawn_group
    monkeypatch.setattr(get_settings(), "gift_scores_per_day", 1)
    assert _score(client, g["id"], hs[3]).status_code == 201
    assert _score(client, g["id"], hs[3]).status_code == 429


# ---------- Claude client wrapper ----------

class _FakeClient:
    def __init__(self, response=None, error=None):
        self.response, self.error, self.sent = response, error, None
        self.messages = self

    def parse(self, **kw):
        self.sent = kw
        if self.error:
            raise self.error
        return self.response


def test_client_requires_a_key(monkeypatch):
    monkeypatch.setattr(get_settings(), "anthropic_api_key", "")
    assert ai.available() is False
    with pytest.raises(ai.AIUnavailable):
        ai._client()
    monkeypatch.setattr(get_settings(), "anthropic_api_key", "sk-test")
    assert ai.available() is True
    assert ai._client() is not None


def test_ideas_are_clamped_to_the_budget(monkeypatch):
    ideas = ai.IdeasOut(ideas=[ai.Idea(title=f"i{n}", why="w", price=p) for n, p in enumerate([100, 7000, 99999, 8000, 9000, 6000])])
    fake = _FakeClient(SimpleNamespace(stop_reason="end_turn", parsed_output=ideas))
    monkeypatch.setattr(ai, "_client", lambda: fake)
    out = ai.generate_ideas({"wishlist": ["чай"]}, 5000, 10000, "KZT", "ru")
    assert len(out) == 5
    assert [i["price"] for i in out] == [5000, 7000, 10000, 8000, 9000]
    assert "<recipient>" in fake.sent["messages"][0]["content"][0]["text"]


def test_assess_gift_sends_images_as_data(monkeypatch):
    fake = _FakeClient(SimpleNamespace(stop_reason="end_turn", parsed_output=_assessment()))
    monkeypatch.setattr(ai, "_client", lambda: fake)
    out = ai.assess_gift([b"img1", b"img2"], {"budget": "5000-10000"}, "kk")
    assert out.detected_item == "Набор чая"
    content = fake.sent["messages"][0]["content"]
    assert [c["type"] for c in content] == ["image", "image", "text"]
    assert "<lang>kk</lang>" in content[-1]["text"]


@pytest.mark.parametrize("fake", [
    _FakeClient(SimpleNamespace(stop_reason="refusal", parsed_output=None)),
    _FakeClient(SimpleNamespace(stop_reason="end_turn", parsed_output=None)),
    _FakeClient(error=RuntimeError("network")),
])
def test_model_failures_become_ai_unavailable(monkeypatch, fake):
    monkeypatch.setattr(ai, "_client", lambda: fake)
    with pytest.raises(ai.AIUnavailable):
        ai.generate_ideas({}, 1, 2, "KZT", "ru")


def test_prepare_image_resizes_and_drops_metadata():
    buf = io.BytesIO()
    img = Image.new("RGB", (3000, 1000))
    exif = img.getexif()
    exif[0x010F] = "Camera maker"
    img.save(buf, format="JPEG", exif=exif)
    out, media = ai.prepare_image(buf.getvalue())
    small = Image.open(io.BytesIO(out))
    assert media == "image/jpeg"
    assert max(small.size) == 1568
    assert not small.getexif()


# ---------- reveal vote (R1) ----------

def test_reveal_vote_opens_on_gift_day_and_needs_a_majority_of_members(client, drawn_group):
    g, hs = drawn_group
    gid, org = g["id"], hs[0]
    assert client.post(f"/groups/{gid}/reveal/vote", json={"vote": True}, headers=hs[1]).status_code == 409
    assert client.post(f"/groups/{gid}/reveal/vote-start", headers=org).status_code == 409  # before gift day
    assert client.post(f"/groups/{gid}/reveal/vote-start", headers=hs[1]).status_code == 403
    assert client.get(f"/groups/{gid}/reveal", headers=org).status_code == 403

    _set_group(gid, gift_at=utcnow() - timedelta(hours=1))
    assert client.post(f"/groups/{gid}/reveal/vote-start", headers=org).status_code == 204

    r = None
    for i, h in enumerate(hs[:4]):  # 6 members: 3 yes is not a majority, the 4th is
        r = client.post(f"/groups/{gid}/reveal/vote", json={"vote": True}, headers=h).json()
        assert r["revealed"] is (i == 3)
    assert r["total"] == 6

    pairs = client.get(f"/groups/{gid}/reveal", headers=hs[5]).json()
    assert len(pairs) == 6
    assert {p["giver"]["user_id"] for p in pairs} == {p["receiver"]["user_id"] for p in pairs}
    assert client.post(f"/groups/{gid}/reveal/vote-start", headers=org).status_code == 409


# ---------- app startup (main.py) ----------

def test_health(client):
    assert client.get("/health").json() == {"ok": True}


def test_old_schema_gets_missing_columns(client):
    from sqlalchemy import inspect, text

    from app.core.db import engine
    from app.main import _add_missing_columns

    with engine.begin() as conn:  # an old database without the N14 and N16 columns
        conn.execute(text("ALTER TABLE memberships DROP COLUMN sitting_out"))
        conn.execute(text("ALTER TABLE memberships DROP COLUMN backup_ready"))
    _add_missing_columns()
    cols = {c["name"] for c in inspect(engine).get_columns("memberships")}
    assert {"sitting_out", "backup_ready"} <= cols


def test_app_refuses_unsafe_production_settings(monkeypatch):
    from app.main import create_app

    monkeypatch.setattr(get_settings(), "public_web_url", "https://santa.example.com")
    with pytest.raises(RuntimeError, match="JWT_SECRET"):
        create_app()


def test_lifespan_starts_and_stops_the_scheduler(monkeypatch):
    from fastapi.testclient import TestClient

    from app.main import app

    events = []

    class Fake:
        def shutdown(self, wait):
            events.append("stop")

    monkeypatch.setattr(get_settings(), "scheduler_enabled", True)
    monkeypatch.setattr(scheduler, "start", lambda: events.append("start") or Fake())
    with TestClient(app):
        assert events == ["start"]
    assert events == ["start", "stop"]


# ---------- OpenAI provider ----------

class _FakeOpenAI:
    """chat.completions.parse with a canned message, records what was sent."""

    def __init__(self, message=None, error=None):
        self.message, self.error, self.sent = message, error, None
        self.chat = SimpleNamespace(completions=self)

    def parse(self, **kw):
        self.sent = kw
        if self.error:
            raise self.error
        return SimpleNamespace(choices=[SimpleNamespace(message=self.message)])


def test_provider_follows_keys_and_setting(monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "ai_provider", "auto")
    monkeypatch.setattr(s, "anthropic_api_key", "")
    monkeypatch.setattr(s, "openai_api_key", "")
    assert ai.provider() is None and ai.available() is False
    monkeypatch.setattr(s, "openai_api_key", "sk-openai")
    assert ai.provider() == "openai"
    monkeypatch.setattr(s, "anthropic_api_key", "sk-ant")
    assert ai.provider() == "anthropic"  # Claude first when both are set
    monkeypatch.setattr(s, "ai_provider", "openai")
    assert ai.provider() == "openai"
    monkeypatch.setattr(s, "openai_api_key", "")
    assert ai.provider() is None  # the named provider has no key: no silent fallback
    with pytest.raises(ai.AIUnavailable):
        ai._client()
    monkeypatch.setattr(s, "openai_api_key", "sk-openai")
    assert ai._openai_client() is not None


def test_openai_gets_images_as_data_urls(monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "ai_provider", "openai")
    monkeypatch.setattr(s, "openai_api_key", "sk-openai")
    fake = _FakeOpenAI(SimpleNamespace(refusal=None, parsed=_assessment()))
    monkeypatch.setattr(ai, "_openai_client", lambda: fake)
    out = ai.assess_gift([b"img1"], {"budget": "5000-10000"}, "ru")
    assert out.detected_item == "Набор чая"
    assert fake.sent["model"] == s.openai_model
    assert fake.sent["response_format"] is ai.GiftAssessment
    system, user = fake.sent["messages"]
    assert system["role"] == "system" and "<recipient>" in system["content"]
    assert user["content"][0] == {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64,aW1nMQ=="}}
    assert user["content"][1]["type"] == "text" and "<lang>ru</lang>" in user["content"][1]["text"]


def test_openai_fast_model_for_spoiler_check(monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "ai_provider", "openai")
    monkeypatch.setattr(s, "openai_api_key", "sk-openai")
    fake = _FakeOpenAI(SimpleNamespace(refusal=None, parsed=ai.IdeasOut(ideas=[])))
    monkeypatch.setattr(ai, "_openai_client", lambda: fake)
    ai._parse([{"type": "text", "text": "x"}], ai.IdeasOut, fast=True)
    assert fake.sent["model"] == s.openai_fast_model


@pytest.mark.parametrize("fake", [
    _FakeOpenAI(SimpleNamespace(refusal="no", parsed=None)),
    _FakeOpenAI(SimpleNamespace(refusal=None, parsed=None)),
    _FakeOpenAI(error=RuntimeError("network")),
])
def test_openai_failures_become_ai_unavailable(monkeypatch, fake):
    s = get_settings()
    monkeypatch.setattr(s, "ai_provider", "openai")
    monkeypatch.setattr(s, "openai_api_key", "sk-openai")
    monkeypatch.setattr(ai, "_openai_client", lambda: fake)
    with pytest.raises(ai.AIUnavailable):
        ai.generate_ideas({}, 1, 2, "KZT", "ru")
