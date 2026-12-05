"""N14 backup Santa, N15 leave preview, N16 sit out."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select

from app.services import care
from app.core.db import aware, utcnow
from app.core.deps import GroupCtx, group_ctx
from app.models import Assignment, Group, Rescue, User
from app.routers.recipient import GiftProfileCard, _profile_card
from app.routers.wishlist import WishlistOut, _wishlist

router = APIRouter(tags=["rescue"])


class OnIn(BaseModel):
    on: bool


class FlagOut(BaseModel):
    on: bool


# ---------- N16: sit out this year ----------

@router.put("/groups/{group_id}/sit-out", response_model=FlagOut)
def sit_out(body: OnIn, ctx: GroupCtx = Depends(group_ctx)):
    if ctx.group.status != "open":
        raise HTTPException(409, "После жеребьевки пропуск года не меняется")
    if body.on and ctx.is_organizer:
        raise HTTPException(409, "Организатор участвует в игре или сначала передает роль")
    ctx.membership.sitting_out = body.on
    if body.on:
        ctx.membership.backup_ready = False
    ctx.db.commit()
    return FlagOut(on=ctx.membership.sitting_out)


# ---------- N14: backup Santa ----------

@router.put("/groups/{group_id}/backup", response_model=FlagOut)
def backup(body: OnIn, ctx: GroupCtx = Depends(group_ctx)):
    if ctx.group.status not in ("open", "drawn"):
        raise HTTPException(409, "Игра уже закончилась")
    if body.on and ctx.membership.sitting_out:
        raise HTTPException(409, "Вы пропускаете этот год")
    ctx.membership.backup_ready = body.on
    ctx.db.commit()
    return FlagOut(on=ctx.membership.backup_ready)


class GiveUpOut(BaseModel):
    message: str


@router.post("/groups/{group_id}/status/give-up", response_model=GiveUpOut)
def give_up(ctx: GroupCtx = Depends(group_ctx)):
    a = ctx.as_giver()  # a rescued pair answers 409: it cannot be taken back
    if utcnow() >= aware(ctx.group.gift_at):
        raise HTTPException(409, "День вручения уже наступил")
    a.abandoned_at = a.abandoned_at or utcnow()
    a.bought_at = a.wrapped_at = None
    ctx.db.commit()
    return GiveUpOut(message="Спасибо, что сказали честно. Ваш получатель получит подарок от запасного Санты.")


@router.delete("/groups/{group_id}/status/give-up", status_code=204)
def undo_give_up(ctx: GroupCtx = Depends(group_ctx)):
    ctx.as_giver().abandoned_at = None
    ctx.db.commit()


class RescueOut(BaseModel):
    rescued: int
    unrescued: int


@router.post("/groups/{group_id}/rescue", response_model=RescueOut)
def rescue(ctx: GroupCtx = Depends(group_ctx)):
    ctx.require_organizer()
    db = ctx.db
    g = db.execute(select(Group).where(Group.id == ctx.group.id).with_for_update()).scalar_one()
    if g.status != "drawn" or utcnow() >= aware(g.gift_at):
        raise HTTPException(409, "Передать подарки запасным можно после жеребьевки и до дня вручения")
    rescued, unrescued = care.run_rescue(db, g)
    db.commit()
    return RescueOut(rescued=rescued, unrescued=unrescued)  # numbers only (constitution 1.4)


class RescueCard(BaseModel):
    """What a backup sees. No previous Santa, no reason (give-up or late)."""

    rescue_id: str
    name: str
    avatar_url: str | None
    wishlist: WishlistOut
    gift_profile: GiftProfileCard | None
    budget_min: int
    budget_max: int
    currency: str
    bought: bool
    wrapped: bool


@router.get("/groups/{group_id}/my-rescues", response_model=list[RescueCard])
def my_rescues(ctx: GroupCtx = Depends(group_ctx)):
    db, g = ctx.db, ctx.group
    out = []
    for r in db.scalars(select(Rescue).where(Rescue.group_id == g.id, Rescue.backup_id == ctx.user.id)
                        .order_by(Rescue.created_at)).all():
        a = db.get(Assignment, r.assignment_id)
        u = db.get(User, a.receiver_id) if a else None
        if u is None:
            continue
        out.append(RescueCard(
            rescue_id=r.id, name=u.name, avatar_url=u.avatar_url, wishlist=_wishlist(db, g, u.id),
            gift_profile=_profile_card(db, u.id), budget_min=g.budget_min, budget_max=g.budget_max,
            currency=g.currency, bought=r.bought_at is not None, wrapped=r.wrapped_at is not None,
        ))
    return out


# ---------- N15: leave preview ----------

class LeavePreview(BaseModel):
    allowed: bool
    reason: str | None = None
    may_be_guessed: bool = False


@router.get("/groups/{group_id}/leave-preview", response_model=LeavePreview)
def leave_preview(ctx: GroupCtx = Depends(group_ctx)):
    if ctx.group.status == "open":
        return LeavePreview(allowed=not ctx.is_organizer,
                            reason="Организатор не может выйти. Передайте группу или удалите участников."
                            if ctx.is_organizer else None)
    try:
        guessed = care.leave_preview(ctx.db, ctx.group, ctx.user)
    except HTTPException as e:
        return LeavePreview(allowed=False, reason=str(e.detail))
    return LeavePreview(allowed=True, may_be_guessed=guessed)
