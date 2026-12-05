"""Scheduled jobs: auto draw, reminders, cleanup, delivery progress."""

from __future__ import annotations

import logging
from datetime import timedelta

from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.services import notify
from app.core.config import get_settings
from app.core.db import aware, utcnow
from app.models import (
    Assignment,
    Delivery,
    DeliveryAddress,
    GiftScore,
    Group,
    User,
)

from app.services.groups import group_link, members_of, perform_draw

log = logging.getLogger("santamatch.services.jobs")


def auto_draw_due(db: Session) -> int:
    now = utcnow()
    due = db.scalars(select(Group).where(Group.status == "open", Group.draw_at <= now)).all()
    done = 0
    for g in due:
        try:
            perform_draw(db, g.id)
            done += 1
        except HTTPException as e:
            db.rollback()
            if e.status_code == 422:
                organizer = db.get(User, g.organizer_id)
                reason = e.detail["message"] if isinstance(e.detail, dict) else str(e.detail)
                if organizer:
                    notify.notify(
                        db, organizer, "draw_failed", f"{g.id}:{reason[:60]}",
                        notify.t(organizer.locale, "draw_failed", title=g.title, reason=reason), group_link(g),
                    )
                    db.commit()
    return done


def send_gift_reminders(db: Session) -> int:
    now = utcnow()
    sent = 0
    groups = db.scalars(select(Group).where(Group.status == "drawn")).all()
    for g in groups:
        days_left = (aware(g.gift_at).date() - now.date()).days
        if days_left not in (3, 1):
            continue
        for m, user in members_of(db, g.id):
            if m.sitting_out:
                continue
            text = notify.t(user.locale, "gift_soon", title=g.title, days=days_left, budget=notify.fmt_budget(g))
            if notify.notify(db, user, "gift_soon", f"{g.id}:{days_left}", text, group_link(g)):
                sent += 1
    db.commit()
    return sent


def cleanup_photos(db: Session) -> int:
    import os

    cutoff = utcnow() - timedelta(hours=24)
    rows = db.scalars(
        select(GiftScore).where(GiftScore.photo_key.is_not(None), GiftScore.keep_for_reveal.is_(False),
                                GiftScore.created_at < cutoff)
    ).all()
    for r in rows:
        path = os.path.join(get_settings().upload_dir, r.photo_key)
        try:
            os.remove(path)
        except FileNotFoundError:
            pass
        r.photo_key = None
    db.commit()
    return len(rows)


def purge_delivery_addresses(db: Session) -> int:
    """Spec 025, AC 4: addresses live until gift_at + 7 days."""
    cutoff = utcnow() - timedelta(days=7)
    old = select(Group.id).where(Group.gift_at < cutoff)
    n = db.execute(delete(DeliveryAddress).where(DeliveryAddress.group_id.in_(old))).rowcount
    db.commit()
    return n or 0


MOCK_STEP = timedelta(minutes=1)


def advance_deliveries(db: Session) -> int:
    """Mock courier: created -> courier -> delivered, one step per minute."""
    now = utcnow()
    moved = 0
    for d in db.scalars(select(Delivery).where(Delivery.status != "delivered")).all():
        if now - aware(d.updated_at) < MOCK_STEP:
            continue
        a = db.get(Assignment, d.assignment_id)
        g = db.get(Group, a.group_id) if a else None
        if a is None or g is None:
            continue
        if d.status == "created":
            d.status = "courier"
        else:
            d.status = "delivered"
            a.received_at = a.received_at or now
            giver = db.get(User, a.giver_id)
            if giver:
                notify.notify(db, giver, "gift_handed", a.id, notify.t(giver.locale, "gift_handed", title=g.title),
                              group_link(g))
        d.updated_at = now
        moved += 1
    db.commit()
    return moved
