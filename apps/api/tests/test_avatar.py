"""Spec 035: a profile photo for people who sign in by email; notifications on serverless hosts."""

import io

from PIL import Image

from app.core.config import get_settings
from app.services import notify
from tests.conftest import login


def _jpeg(size=(640, 400), color=(200, 40, 60)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="JPEG")
    return buf.getvalue()


def test_upload_shows_and_removes_avatar(client):
    h = login(client, "ava@example.com")
    r = client.put("/me/avatar", headers=h, files={"photo": ("me.jpg", _jpeg(), "image/jpeg")})
    assert r.status_code == 200, r.text
    url = r.json()["avatar_url"]
    assert url.startswith("/avatars/") and client.get("/me", headers=h).json()["avatar_url"] == url

    img = client.get(url)
    assert img.status_code == 200 and img.headers["content-type"] == "image/jpeg"
    assert Image.open(io.BytesIO(img.content)).size == (256, 256)  # square, small

    assert client.delete("/me/avatar", headers=h).json()["avatar_url"] is None
    assert client.get(url).status_code == 404


def test_not_an_image_is_refused(client):
    h = login(client, "ava2@example.com")
    r = client.put("/me/avatar", headers=h, files={"photo": ("x.jpg", b"not an image", "image/jpeg")})
    assert r.status_code == 422


def test_account_deletion_removes_avatar(client):
    h = login(client, "ava3@example.com")
    url = client.put("/me/avatar", headers=h, files={"photo": ("me.jpg", _jpeg(), "image/jpeg")}).json()["avatar_url"]
    assert client.delete("/me", headers=h).status_code in (200, 204)
    assert client.get(url).status_code == 404


def test_sync_delivery_on_serverless(monkeypatch):
    sent = []
    monkeypatch.setattr(notify, "_deliver", lambda *a: sent.append(a))
    monkeypatch.setattr(get_settings(), "notify_sync", True)
    monkeypatch.setattr(notify._pool, "submit", lambda *a: (_ for _ in ()).throw(AssertionError("thread used")))

    class U:
        id, telegram_id, email, deleted_at = "u1", None, "a@example.com", None

    class DB:
        def scalar(self, *_):
            return None

        def add(self, *_):
            pass

        def flush(self):
            pass

    assert notify.notify(DB(), U(), "drawn", "g1", "text")
    assert len(sent) == 1  # delivered before the request ends
