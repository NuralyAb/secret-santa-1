from __future__ import annotations

import logging
from datetime import timedelta

from fastapi import HTTPException
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import notify
from .config import get_settings
from .db import aware, utcnow
from .draw import DrawImpossible, DrawInput
from .draw import draw as run_draw
from .models import (
    Assignment,
    BestVote,
    Collab,
    Delivery,
    DeliveryAddress,
    EmailLogin,
    Exclusion,
    GiftProfile,
    GiftScore,
    Group,
    Membership,
    Pledge,
    Reaction,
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


def previous_pairs(db: Session, group: Group) -> list[tuple[str, str]]:
    """N8: last game's pairs as directed bans. Read inside the draw only, never returned (1.2)."""
    if not group.previous_group_id:
        return []
    rows = db.scalars(select(Assignment).where(Assignment.group_id == group.previous_group_id)).all()
    # placeholder givers of orphaned or rescued pairs never actually gave (N14, N15)
    return [(a.giver_id, a.receiver_id) for a in rows if not (a.orphaned or a.rescued_at)]


def draw_input(db: Session, group: Group, with_previous: bool = True) -> DrawInput:
    rows = [(m, u) for m, u in members_of(db, group.id) if not m.sitting_out]  # N16
    excl = db.scalars(select(Exclusion).where(Exclusion.group_id == group.id)).all()
    return DrawInput(
        participants=[u.id for _, u in rows],
        names={u.id: u.name for _, u in rows},
        exclusions=[(e.user_a, e.user_b) for e in excl],
        families={m.user_id: m.family_tag for m, _ in rows},
        forbidden=previous_pairs(db, group) if with_previous else (),
    )


def pooled_budget_max(db: Session, group: Group, assignment: Assignment) -> int:
    """N10 + constitution 3.2: a pooled gift may cost budget_max plus the pledges."""
    collab = db.scalar(select(Collab).where(Collab.assignment_id == assignment.id))
    if collab is None:
        return group.budget_max
    pledged = db.scalar(select(func.coalesce(func.sum(Pledge.amount), 0)).where(Pledge.collab_id == collab.id))
    return group.budget_max + int(pledged or 0)


def perform_draw(db: Session, group_id: str) -> Group:
    """Spec 004, step 6: one transaction, lock, status check, insert, status=drawn."""
    group = db.execute(select(Group).where(Group.id == group_id).with_for_update()).scalar_one_or_none()
    if group is None:
        raise HTTPException(404, "Группа не найдена")
    if group.status != "open":
        raise HTTPException(409, "Жеребьевка уже проведена")
    inp = draw_input(db, group)
    relaxed = False
    try:
        pairs = run_draw(inp)
    except DrawImpossible as e:
        if not group.previous_group_id:
            group.draw_error = e.message
            db.commit()
            raise HTTPException(422, {"code": e.code, "message": e.message})
        try:  # spec 022: drop last year's bans rather than fail
            pairs, relaxed = run_draw(draw_input(db, group, with_previous=False)), True
        except DrawImpossible as e2:
            group.draw_error = e2.message
            db.commit()
            raise HTTPException(422, {"code": e2.code, "message": e2.message})
    group.repeat_relaxed = relaxed
    for giver, receiver in pairs.items():
        db.add(Assignment(group_id=group.id, giver_id=giver, receiver_id=receiver))
    group.status = "drawn"
    group.draw_error = None
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Жеребьевка уже проведена")
    for m, user in members_of(db, group.id):
        if m.sitting_out:  # N16: no draw news for those who skip the year
            continue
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
        for m, user in members_of(db, g.id):
            if m.sitting_out:
                continue
            text = notify.t(user.locale, "gift_soon", title=g.title, days=days_left, budget=notify.fmt_budget(g))
            if notify.notify(db, user, "gift_soon", f"{g.id}:{days_left}", text, group_link(g)):
                sent += 1
    db.commit()
    return sent


def delete_account(db: Session, user: User) -> None:
    """Spec 010."""
    from . import care  # local import: care builds on this module

    memberships = db.scalars(select(Membership).where(Membership.user_id == user.id)).all()
    for m in memberships:
        group = db.get(Group, m.group_id)
        if group is None:
            continue
        if group.status == "drawn" and utcnow() < aware(group.gift_at):
            # N15: before gift day an account deletion is a leave, so nobody is left without a gift
            if group.organizer_id == user.id:
                successor = next((mm for mm, u in members_of(db, group.id)
                                  if u.id != user.id and not u.deleted_at), None)
                if successor is not None:
                    successor.role = "organizer"
                    group.organizer_id = successor.user_id
            try:
                care.check_leave(db, group, user)
            except HTTPException:
                continue  # fewer than 3 would stay: keep the pairs as M10 says
            care.leave_after_draw(db, group, user)
            db.execute(delete(Exclusion).where(Exclusion.group_id == group.id,
                                               (Exclusion.user_a == user.id) | (Exclusion.user_b == user.id)))
            db.delete(m)
            db.flush()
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
    db.execute(delete(DeliveryAddress).where(DeliveryAddress.user_id == user.id))
    db.execute(delete(Reaction).where(Reaction.user_id == user.id))
    db.execute(delete(BestVote).where(BestVote.voter_id == user.id))
    db.execute(delete(Pledge).where(Pledge.user_id == user.id))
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
