"""Santa-side helpers: checklist (N4) and QR handover (N13)."""

from __future__ import annotations

import secrets

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.services import notify
from app.core.db import aware, get_db, utcnow
from app.core.deps import GroupCtx, group_ctx
from app.models import Assignment, GiftScore, Group, User, WishlistItem
from app.core.security import current_user, sha256
from app.services.groups import group_link
from app.routers.recipient import my_rescue

router = APIRouter(tags=["santa"])


class Step(BaseModel):
    key: str
    done: bool
    current: bool = False


class ChecklistOut(BaseModel):
    days_left: int
    steps: list[Step]


@router.get("/groups/{group_id}/checklist", response_model=ChecklistOut)
def checklist(ctx: GroupCtx = Depends(group_ctx)):
    a = ctx.as_giver()
    db = ctx.db
    has_items = db.scalar(select(func.count()).select_from(WishlistItem).where(
        WishlistItem.group_id == ctx.group.id, WishlistItem.user_id == a.receiver_id)) > 0
    scored = db.scalar(select(func.count()).select_from(GiftScore).where(GiftScore.assignment_id == a.id)) > 0
    steps = [
        Step(key="wishlist", done=a.viewed_at is not None),
        Step(key="idea", done=a.ideas_at is not None or (a.viewed_at is not None and has_items)),
        Step(key="score", done=scored),
        Step(key="bought", done=a.bought_at is not None),
        Step(key="wrapped", done=a.wrapped_at is not None),
        Step(key="handed", done=a.received_at is not None),
    ]
    for st in steps:
        if not st.done:
            st.current = True
            break
    days = (aware(ctx.group.gift_at).date() - utcnow().date()).days
    return ChecklistOut(days_left=max(0, days), steps=steps)


@router.post("/groups/{group_id}/status/wrapped", status_code=204)
def mark_wrapped(rescue_id: str | None = None, ctx: GroupCtx = Depends(group_ctx)):
    target = my_rescue(ctx, rescue_id) if rescue_id else ctx.as_giver()  # N14: a backup marks its rescue
    target.wrapped_at = target.wrapped_at or utcnow()
    ctx.db.commit()


@router.delete("/groups/{group_id}/status/wrapped", status_code=204)
def unmark_wrapped(rescue_id: str | None = None, ctx: GroupCtx = Depends(group_ctx)):
    (my_rescue(ctx, rescue_id) if rescue_id else ctx.as_giver()).wrapped_at = None
    ctx.db.commit()


# ---------- QR handover (N13) ----------

class HandoverOut(BaseModel):
    token: str


@router.post("/groups/{group_id}/handover-code", response_model=HandoverOut)
def handover_code(ctx: GroupCtx = Depends(group_ctx)):
    """A new code each call; only its hash is stored, so the old printed code stops working."""
    a = ctx.as_giver()
    token = secrets.token_urlsafe(24)
    a.handover_hash = sha256(token)
    ctx.db.commit()
    return HandoverOut(token=token)


class ClaimOut(BaseModel):
    group_id: str
    group_title: str


@router.post("/claim/{token}", response_model=ClaimOut)
def claim(token: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    a = db.scalar(select(Assignment).where(Assignment.handover_hash == sha256(token)))
    if a is None or a.receiver_id != user.id:  # same answer for "unknown" and "not yours" (spec 027, AC 2)
        raise HTTPException(404, "Код не найден")
    g = db.get(Group, a.group_id)
    if a.received_at is None:
        a.received_at = utcnow()
        giver = db.get(User, a.giver_id)
        if giver:
            notify.notify(db, giver, "gift_handed", a.id, notify.t(giver.locale, "gift_handed", title=g.title),
                          group_link(g))
    db.commit()
    return ClaimOut(group_id=g.id, group_title=g.title)
