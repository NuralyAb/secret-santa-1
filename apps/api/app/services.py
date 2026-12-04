from __future__ import annotations

import logging
from datetime import timedelta

from fastapi import HTTPException
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import notify
from .config import get_settings
from .db import aware, utcnow
from .draw import DrawImpossible, DrawInput
from .draw import draw as run_draw
from .models import (
    Assignment,
    EmailLogin,
    Exclusion,
    GiftProfile,
    GiftScore,
    Group,
    Membership,
    User,
    WishlistItem,
    WishlistMeta,
)

log = logging.getLogger("santamatch.services")


def group_link(group: Group) -> str:
    s = get_settings()
    return f"{s.public_web_url}/g/{group.id}"


def members_of(db: Session, group_id: str) -> list[tuple[Membership, User]]:
    rows = db.execute(
        select(Membership, User).join(User, User.id == Membership.user_id).where(Membership.group_id == group_id)
        .order_by(Membership.joined_at)
    ).all()
    return [(m, u) for m, u in rows]


def draw_input(db: Session, group: Group) -> DrawInput:
    rows = members_of(db, group.id)
    excl = db.scalars(select(Exclusion).where(Exclusion.group_id == group.id)).all()
    return DrawInput(
        participants=[u.id for _, u in rows],
        names={u.id: u.name for _, u in rows},
        exclusions=[(e.user_a, e.user_b) for e in excl],
        families={m.user_id: m.family_tag for m, _ in rows},
    )


def perform_draw(db: Session, group_id: str) -> Group:
    """Spec 004, step 6: one transaction, lock, status check, insert, status=drawn."""
    group = db.execute(select(Group).where(Group.id == group_id).with_for_update()).scalar_one_or_none()
    if group is None:
        raise HTTPException(404, "Группа не найдена")
    if group.status != "open":
        raise HTTPException(409, "Жеребьевка уже проведена")
    inp = draw_input(db, group)
    try:
        pairs = run_draw(inp)
    except DrawImpossible as e:
        group.draw_error = e.message
        db.commit()
        raise HTTPException(422, {"code": e.code, "message": e.message})
    for giver, receiver in pairs.items():
        db.add(Assignment(group_id=group.id, giver_id=giver, receiver_id=receiver))
    group.status = "drawn"
    group.draw_error = None
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Жеребьевка уже проведена")
    for _, user in members_of(db, group.id):
        notify.notify(db, user, "drawn", group.id, notify.t(user.locale, "drawn", title=group.title), group_link(group))
    db.commit()
    return group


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
        for _, user in members_of(db, g.id):
            text = notify.t(user.locale, "gift_soon", title=g.title, days=days_left, budget=notify.fmt_budget(g))
            if notify.notify(db, user, "gift_soon", f"{g.id}:{days_left}", text, group_link(g)):
                sent += 1
    db.commit()
    return sent


def delete_account(db: Session, user: User) -> None:
    """Spec 010."""
    memberships = db.scalars(select(Membership).where(Membership.user_id == user.id)).all()
    for m in memberships:
        group = db.get(Group, m.group_id)
        if group is None:
            continue
        if group.status == "open":
            db.execute(delete(Exclusion).where(Exclusion.group_id == group.id,
                                               (Exclusion.user_a == user.id) | (Exclusion.user_b == user.id)))
            db.delete(m)
            db.flush()
            if group.organizer_id == user.id:
                successor = db.scalars(
                    select(Membership).where(Membership.group_id == group.id).order_by(Membership.joined_at)
                ).first()
                if successor is None:
                    db.delete(group)
                else:
                    successor.role = "organizer"
                    group.organizer_id = successor.user_id
    db.execute(delete(WishlistItem).where(WishlistItem.user_id == user.id))
    db.execute(delete(WishlistMeta).where(WishlistMeta.user_id == user.id))
    db.execute(delete(GiftProfile).where(GiftProfile.user_id == user.id))
    db.execute(delete(EmailLogin).where(EmailLogin.email == (user.email or "")))
    # photos of gifts this user scored are personal too
    my_assignments = select(Assignment.id).where(Assignment.giver_id == user.id)
    db.execute(update(GiftScore).where(GiftScore.assignment_id.in_(my_assignments)).values(photo_key=None))
    user.name = "Удаленный участник"
    user.avatar_url = None
    user.email = None
    user.telegram_id = None
    user.password_hash = None
    user.deleted_at = utcnow()
    user.token_version += 1
    db.commit()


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
