import os
import tempfile
from datetime import UTC, datetime, timedelta

os.environ.update(
    DATABASE_URL="sqlite://",
    SCHEDULER_ENABLED="false",
    DEV_LOGIN="true",
    TELEGRAM_BOT_TOKEN="123456:TEST-TOKEN",
    ANTHROPIC_API_KEY="",
    OPENAI_API_KEY="",  # a developer's apps/api/.env may hold a real key: tests never call a model
    AI_PROVIDER="auto",
    UPLOAD_DIR=tempfile.mkdtemp(),
    JWT_SECRET="test-secret",
)

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.core.db import Base, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.routers import chat  # noqa: E402


@pytest.fixture(autouse=True)
def fresh_db():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    chat._rate.clear()
    yield


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def login(client: TestClient, email: str) -> dict:
    r = client.post("/auth/email/start", json={"email": email})
    assert r.status_code == 200, r.text
    code = r.json()["dev_code"]
    r = client.post("/auth/email/verify", json={"email": email, "code": code})
    assert r.status_code == 200, r.text
    client.cookies.clear()
    return {"Authorization": f"Bearer {r.json()['token']}"}


def future(days: float) -> str:
    return (datetime.now(UTC) + timedelta(days=days)).isoformat()


def make_group(client, headers, **kw) -> dict:
    body = {"title": "Офис", "budget_min": 5000, "budget_max": 10000, "currency": "KZT",
            "draw_at": future(1), "gift_at": future(10)} | kw
    r = client.post("/groups", json=body, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()


@pytest.fixture
def drawn_group(client):
    """6 accounts like the jury: organizer + 5, drawn."""
    org = login(client, "org@example.com")
    g = make_group(client, org)
    members = [org]
    for i in range(5):
        h = login(client, f"user{i}@example.com")
        assert client.post(f"/invites/{g['invite']['code']}/join", headers=h).status_code == 200
        members.append(h)
    r = client.post(f"/groups/{g['id']}/draw", headers=org)
    assert r.status_code == 200, r.text
    return g, members
