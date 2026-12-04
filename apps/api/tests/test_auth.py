"""Spec 001-auth."""

import hashlib
import hmac
import json
import time
from urllib.parse import urlencode

from conftest import login

BOT_TOKEN = "123456:TEST-TOKEN"


def init_data(user: dict, auth_date: int | None = None, token: str = BOT_TOKEN) -> str:
    fields = {"auth_date": str(auth_date or int(time.time())), "query_id": "AAE", "user": json.dumps(user)}
    check = "\n".join(f"{k}={v}" for k, v in sorted(fields.items()))
    secret = hmac.new(b"WebAppData", token.encode(), hashlib.sha256).digest()
    fields["hash"] = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    return urlencode(fields)


TG_USER = {"id": 777, "first_name": "Айгерим", "last_name": "С", "language_code": "kk", "photo_url": "https://t.me/i/a.jpg"}


def test_telegram_login_creates_user(client):
    r = client.post("/auth/telegram", json={"init_data": init_data(TG_USER)})
    assert r.status_code == 200
    assert r.json()["is_new"] is True
    me = client.get("/me", headers={"Authorization": f"Bearer {r.json()['token']}"}).json()
    assert me["name"] == "Айгерим С"
    assert me["avatar_url"] == "https://t.me/i/a.jpg"
    assert me["locale"] == "kk"
    r2 = client.post("/auth/telegram", json={"init_data": init_data(TG_USER)})
    assert r2.json()["is_new"] is False


def test_telegram_tampered_is_rejected(client):
    data = init_data(TG_USER).replace("777", "778")
    assert client.post("/auth/telegram", json={"init_data": data}).status_code == 401


def test_telegram_wrong_token_is_rejected(client):
    data = init_data(TG_USER, token="999:OTHER")
    assert client.post("/auth/telegram", json={"init_data": data}).status_code == 401


def test_telegram_expired_is_rejected(client):
    data = init_data(TG_USER, auth_date=int(time.time()) - 2 * 86400)
    assert client.post("/auth/telegram", json={"init_data": data}).status_code == 401


def test_email_code_is_one_time(client):
    code = client.post("/auth/email/start", json={"email": "A@Example.com"}).json()["dev_code"]
    ok = client.post("/auth/email/verify", json={"email": "a@example.com", "code": code})
    assert ok.status_code == 200
    again = client.post("/auth/email/verify", json={"email": "a@example.com", "code": code})
    assert again.status_code == 400


def test_email_code_locks_after_five_failures(client):
    code = client.post("/auth/email/start", json={"email": "b@example.com"}).json()["dev_code"]
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(5):
        assert client.post("/auth/email/verify", json={"email": "b@example.com", "code": wrong}).status_code == 400
    assert client.post("/auth/email/verify", json={"email": "b@example.com", "code": code}).status_code == 400


def test_profile_patch(client):
    h = login(client, "c@example.com")
    r = client.patch("/me", json={"name": "Санжар", "locale": "en"}, headers=h)
    assert r.status_code == 200
    assert r.json()["name"] == "Санжар" and r.json()["locale"] == "en"


def test_no_token_is_401(client):
    assert client.get("/me").status_code == 401
