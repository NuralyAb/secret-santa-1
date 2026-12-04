import hashlib
import hmac
import json
import time
from datetime import timedelta
from urllib.parse import parse_qsl

import jwt
from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from .config import get_settings
from .db import get_db, utcnow
from .models import User

ALGO = "HS256"
COOKIE = "session"


def sha256(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def create_token(user: User) -> str:
    s = get_settings()
    payload = {"sub": user.id, "ver": user.token_version, "exp": utcnow() + timedelta(days=s.jwt_ttl_days)}
    return jwt.encode(payload, s.jwt_secret, algorithm=ALGO)


def _token_from_request(request: Request) -> str | None:
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        return auth[7:].strip()
    return request.cookies.get(COOKIE)


def current_user(request: Request, db: Session = Depends(get_db)) -> User:
    token = _token_from_request(request)
    if not token:
        raise HTTPException(401, "Нужно войти")
    try:
        payload = jwt.decode(token, get_settings().jwt_secret, algorithms=[ALGO])
    except jwt.PyJWTError:
        raise HTTPException(401, "Сессия истекла, войдите снова")
    user = db.get(User, payload.get("sub"))
    if not user or user.deleted_at or user.token_version != payload.get("ver"):
        raise HTTPException(401, "Сессия истекла, войдите снова")
    return user


class TelegramAuthError(Exception):
    pass


def verify_telegram_init_data(init_data: str, bot_token: str, max_age_seconds: int = 86400) -> dict:
    """Validate Telegram Mini App initData (HMAC-SHA256) and return the user dict."""
    if not bot_token:
        raise TelegramAuthError("bot token not configured")
    pairs = dict(parse_qsl(init_data, keep_blank_values=True, strict_parsing=False))
    received_hash = pairs.pop("hash", None)
    if not received_hash:
        raise TelegramAuthError("no hash")
    check_string = "\n".join(f"{k}={v}" for k, v in sorted(pairs.items()))
    secret = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    expected = hmac.new(secret, check_string.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, received_hash):
        raise TelegramAuthError("bad hash")
    auth_date = int(pairs.get("auth_date", "0") or 0)
    if time.time() - auth_date > max_age_seconds:
        raise TelegramAuthError("expired")
    try:
        return json.loads(pairs["user"])
    except (KeyError, json.JSONDecodeError):
        raise TelegramAuthError("no user")
