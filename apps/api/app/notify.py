"""Spec 008-notifications. Texts never contain pair names (constitution 1.1)."""

from __future__ import annotations

import logging
from concurrent.futures import ThreadPoolExecutor

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import get_settings
from .models import NotificationLog, User

log = logging.getLogger("santamatch.notify")
_pool = ThreadPoolExecutor(max_workers=4)

TEXTS = {
    "ru": {
        "drawn": 'Жеребьевка в группе "{title}" прошла. Узнайте, кому вы дарите.',
        "draw_failed": 'Автожеребьевка в группе "{title}" не прошла: {reason}',
        "msg_from_santa": 'Новое сообщение от Тайного Санты в группе "{title}".',
        "msg_from_recipient": 'Новое сообщение от вашего подопечного в группе "{title}".',
        "gift_soon": 'До вручения подарков в группе "{title}" осталось {days} дн. Бюджет: {budget}.',
        "budget_changed": 'Организатор изменил бюджет группы "{title}": {budget}.',
        "login": "Код для входа в SantaMatch: {code}. Или откройте ссылку: {link}. Срок действия 15 минут.",
        "login_subject": "Вход в SantaMatch",
        "open_app": "Открыть",
    },
    "en": {
        "drawn": 'The draw in "{title}" is done. See who you are gifting.',
        "draw_failed": 'Automatic draw in "{title}" failed: {reason}',
        "msg_from_santa": 'New message from your Secret Santa in "{title}".',
        "msg_from_recipient": 'New message from your giftee in "{title}".',
        "gift_soon": '{days} day(s) left until gift day in "{title}". Budget: {budget}.',
        "budget_changed": 'The organizer changed the budget of "{title}": {budget}.',
        "login": "Your SantaMatch login code: {code}. Or open the link: {link}. Valid for 15 minutes.",
        "login_subject": "Sign in to SantaMatch",
        "open_app": "Open",
    },
}


def t(locale: str, key: str, **kw) -> str:
    table = TEXTS.get(locale) or TEXTS["ru"]  # kk falls back to ru until translated
    return table.get(key, TEXTS["ru"][key]).format(**kw)


def fmt_budget(group) -> str:
    return f"{group.budget_min:,}-{group.budget_max:,} {group.currency}".replace(",", " ")


def _send_telegram(chat_id: int, text: str, url: str | None) -> None:
    s = get_settings()
    payload: dict = {"chat_id": chat_id, "text": text}
    if url:
        payload["reply_markup"] = {"inline_keyboard": [[{"text": t("ru", "open_app"), "web_app": {"url": url}}]]}
    httpx.post(f"https://api.telegram.org/bot{s.telegram_bot_token}/sendMessage", json=payload, timeout=10)


def send_email(to: str, subject: str, text: str) -> None:
    s = get_settings()
    if s.mail_driver == "resend" and s.resend_api_key:
        httpx.post(
            "https://api.resend.com/emails",
            headers={"Authorization": f"Bearer {s.resend_api_key}"},
            json={"from": s.mail_from, "to": [to], "subject": subject, "text": text},
            timeout=10,
        )
    else:
        log.warning("EMAIL to=%s subject=%s\n%s", to, subject, text)


def _deliver(user_id: str, telegram_id: int | None, email: str | None, text: str, url: str | None) -> None:
    s = get_settings()
    try:
        if telegram_id and s.telegram_bot_token:
            _send_telegram(telegram_id, text, url)
        elif email:
            send_email(email, "SantaMatch", f"{text}\n\n{url or s.public_web_url}")
        else:
            log.info("NOTIFY user=%s: %s", user_id, text)
    except Exception:  # a channel failure must not break the main action (spec 008, AC 3)
        log.exception("notification delivery failed for user %s", user_id)


def notify(db: Session, user: User, kind: str, ref: str, text: str, url: str | None = None) -> bool:
    """Log once per (user, kind, ref) and deliver in the background. Returns False on duplicate."""
    if user.deleted_at:
        return False
    exists = db.scalar(
        select(NotificationLog.id).where(
            NotificationLog.user_id == user.id, NotificationLog.kind == kind, NotificationLog.ref == ref
        )
    )
    if exists:
        return False
    db.add(NotificationLog(user_id=user.id, kind=kind, ref=ref, text=text))
    db.flush()
    _pool.submit(_deliver, user.id, user.telegram_id, user.email, text, url)
    return True
