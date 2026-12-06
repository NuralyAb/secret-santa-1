"""Account deletion (M10, N15)."""

from __future__ import annotations

import logging

from fastapi import HTTPException
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app.core.db import aware, utcnow
from app.models import (
    Achievement,
    Avatar,
    Assignment,
    BestVote,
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

from app.services.groups import members_of

log = logging.getLogger("santamatch.services.account")


def delete_account(db: Session, user: User) -> None:
    """Spec 010."""
    from app.services import care  # local import: care builds on this module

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
    db.execute(delete(Achievement).where(Achievement.user_id == user.id))
    db.execute(delete(BestVote).where(BestVote.voter_id == user.id))
    db.execute(delete(Pledge).where(Pledge.user_id == user.id))
    db.execute(delete(EmailLogin).where(EmailLogin.email == (user.email or "")))
    # photos of gifts this user scored are personal too
    my_assignments = select(Assignment.id).where(Assignment.giver_id == user.id)
    db.execute(update(GiftScore).where(GiftScore.assignment_id.in_(my_assignments)).values(photo_key=None))
    user.name = "Удаленный участник"
    user.avatar_url = None
    db.execute(delete(Avatar).where(Avatar.user_id == user.id))
    user.email = None
    user.telegram_id = None
    user.password_hash = None
    user.deleted_at = utcnow()
    user.token_version += 1
    db.commit()
