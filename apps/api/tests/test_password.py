"""Spec 001-auth, AC 7-12: password sign-up and login."""

from conftest import login


def reg(client, email="pw@example.com", password="secret-123", name="Дана"):
    r = client.post("/auth/register", json={"email": email, "password": password, "name": name})
    client.cookies.clear()
    return r


def test_register_then_login(client):
    r = reg(client)
    assert r.status_code == 201, r.text
    assert r.json()["is_new"] is True
    me = client.get("/me", headers={"Authorization": f"Bearer {r.json()['token']}"}).json()
    assert me["name"] == "Дана" and me["has_password"] is True
    r = client.post("/auth/login", json={"email": "PW@example.com", "password": "secret-123"})
    assert r.status_code == 200
    assert r.json()["user_id"] == me["id"]


def test_wrong_password_and_unknown_email_look_the_same(client):
    reg(client)
    a = client.post("/auth/login", json={"email": "pw@example.com", "password": "nope-nope"})
    b = client.post("/auth/login", json={"email": "ghost@example.com", "password": "nope-nope"})
    assert a.status_code == b.status_code == 401
    assert a.json() == b.json()


def test_lockout_after_ten_failures(client):
    reg(client, email="lock@example.com")
    for _ in range(10):
        assert client.post("/auth/login", json={"email": "lock@example.com", "password": "bad-pass"}).status_code == 401
    r = client.post("/auth/login", json={"email": "lock@example.com", "password": "secret-123"})
    assert r.status_code == 429


def test_register_existing_email_is_conflict(client):
    login(client, "code-user@example.com")  # account made by email code, no password
    assert reg(client, email="code-user@example.com").status_code == 409


def test_short_password_rejected(client):
    assert reg(client, email="short@example.com", password="1234567").status_code == 422


def test_set_and_change_password(client):
    h = login(client, "setter@example.com")
    r = client.put("/me/password", json={"password": "first-pass"}, headers=h)
    assert r.status_code == 200
    client.cookies.clear()
    assert client.get("/me", headers=h).status_code == 401  # old session is out
    h2 = {"Authorization": f"Bearer {r.json()['token']}"}
    assert client.put("/me/password", json={"password": "second-pass", "current_password": "wrong"}, headers=h2).status_code == 400
    r = client.put("/me/password", json={"password": "second-pass", "current_password": "first-pass"}, headers=h2)
    assert r.status_code == 200
    client.cookies.clear()
    assert client.post("/auth/login", json={"email": "setter@example.com", "password": "second-pass"}).status_code == 200
    assert client.post("/auth/login", json={"email": "setter@example.com", "password": "first-pass"}).status_code == 401


def test_password_hash_never_returned(client):
    r = reg(client, email="leak@example.com")
    body = client.get("/me", headers={"Authorization": f"Bearer {r.json()['token']}"}).text
    assert "scrypt" not in body and "secret-123" not in body
