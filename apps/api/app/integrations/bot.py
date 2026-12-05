"""N1: Telegram bot webhook replies. Sending notifications lives in notify.py."""

from __future__ import annotations

import logging
import re

from app.services import notify
from app.core.config import get_settings

log = logging.getLogger("santamatch.bot")
CODE = re.compile(r"^[A-Z0-9]{6}$")


def reply_for(update: dict) -> tuple[int, str, str | None, str | None] | None:
    """(chat_id, text, web_app_url, button) for an update, or None to stay silent."""
    msg = update.get("message") or {}
    chat = (msg.get("chat") or {}).get("id")
    text = (msg.get("text") or "").strip()
    if not chat or not text:
        return None
    lang = ((msg.get("from") or {}).get("language_code") or "ru")[:2]
    web = get_settings().public_web_url
    if text.startswith("/start"):
        arg = text[6:].strip().upper()
        if CODE.match(arg):
            return chat, notify.t(lang, "bot_join"), f"{web}/join/{arg}", notify.t(lang, "bot_join_btn")
        return chat, notify.t(lang, "bot_welcome"), web, notify.t(lang, "open_app")
    if text.startswith("/help"):
        return chat, notify.t(lang, "bot_help"), web, notify.t(lang, "open_app")
    return chat, notify.t(lang, "bot_help"), web, notify.t(lang, "open_app")


def handle(update: dict) -> None:
    r = reply_for(update)
    if r is None or not get_settings().telegram_bot_token:
        return
    chat, text, url, button = r
    try:
        notify._send_telegram(chat, text, url, button)
    except Exception:  # Telegram must get 200 anyway (spec 015, AC 4)
        log.exception("bot reply failed")
