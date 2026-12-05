"""N11: hidden delivery. Address is encrypted at rest and only the provider sees it."""

from __future__ import annotations

import base64
import hashlib
import json
import secrets

from cryptography.fernet import Fernet, InvalidToken

from app.core.config import get_settings


def _fernet() -> Fernet:
    s = get_settings()
    key = s.delivery_key or base64.urlsafe_b64encode(hashlib.sha256(("delivery:" + s.jwt_secret).encode()).digest()).decode()
    return Fernet(key.encode())


def encrypt(data: dict) -> str:
    return _fernet().encrypt(json.dumps(data, ensure_ascii=False).encode()).decode()


def decrypt(token: str) -> dict | None:
    try:
        return json.loads(_fernet().decrypt(token.encode()))
    except (InvalidToken, ValueError):
        return None


class MockProvider:
    """Demo courier: gives a tracking number, status moves on each poll by time."""

    name = "mock"

    def create(self, address: dict, size: str) -> str:
        if not address.get("address"):
            raise ValueError("address required")
        return "SM" + secrets.token_hex(5).upper()


PROVIDERS = {"mock": MockProvider()}


def provider():
    return PROVIDERS[get_settings().delivery_provider]
