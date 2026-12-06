"""My recipient (M5), statuses (M7), ideas (F1).

Rule: a pair is reached only through ctx.as_giver(). ctx.as_receiver() is used
internally and its giver_id never leaves the server.
"""

from __future__ import annotations

import hashlib
import json
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.integrations import ai
from app.services import achievements
from app.services import profile as gp
from app.services.catalog import fallback_ideas
from app.core.db import utcnow
from app.core.deps import GroupCtx, group_ctx
from app.models import (
    Assignment,
    GiftProfile,
    IdeaCache,
    Rescue,
    User,
)
from app.services.groups import pooled_budget_max

from app.routers.wishlist import WishlistOut, _wishlist

router = APIRouter(tags=["pairs"])


# ---------- recipient (M5) ----------

class GiftProfileCard(BaseModel):
    archetype: str
    archetype_label: str
    axes: dict[str, int]
    interests: list[str]
    taboo: list[str]
    allergies: str | None = None


class RecipientOut(BaseModel):
    user_id: str
    name: str
    avatar_url: str | None
    wishlist: WishlistOut
    gift_profile: GiftProfileCard | None
    budget_min: int
    budget_max: int
    currency: str
    bought: bool
    pooled_budget_max: int
    wrapped: bool
    abandoned: bool = False  # N14: the Santa said "I can't make it"; a backup takes over on rescue


def _profile_card(db: Session, user_id: str) -> GiftProfileCard | None:
    p = db.get(GiftProfile, user_id)
    if p is None or not p.visible_to_santa:
        return None
    return GiftProfileCard(archetype=p.archetype, archetype_label=gp.ARCHETYPES[p.archetype], axes=p.axes,
                           interests=p.interests, taboo=p.taboo, allergies=(p.answers or {}).get("allergies"))


@router.get("/groups/{group_id}/my-recipient", response_model=RecipientOut)
def my_recipient(ctx: GroupCtx = Depends(group_ctx)):
    a = ctx.as_giver()
    r = ctx.db.get(User, a.receiver_id)
    g = ctx.group
    if a.viewed_at is None:  # checklist step "wishlist" (N4)
        a.viewed_at = utcnow()
        ctx.db.commit()
    return RecipientOut(
        user_id=r.id, name=r.name, avatar_url=r.avatar_url, wishlist=_wishlist(ctx.db, g, r.id),
        gift_profile=_profile_card(ctx.db, r.id), budget_min=g.budget_min, budget_max=g.budget_max,
        currency=g.currency, bought=a.bought_at is not None,
        pooled_budget_max=pooled_budget_max(ctx.db, g, a), wrapped=a.wrapped_at is not None,
        abandoned=a.abandoned_at is not None,
    )


def recipient_context(ctx: GroupCtx, a: Assignment) -> dict:
    """Anonymous context for AI: no names, emails or ids (constitution 4.5)."""
    g, db = ctx.group, ctx.db
    wl = _wishlist(db, g, a.receiver_id)
    card = _profile_card(db, a.receiver_id)
    return {
        "budget": {"min": g.budget_min, "max": pooled_budget_max(db, g, a), "currency": g.currency},
        "wishlist": [{"title": i.title, "comment": i.comment, "price": i.price} for i in wl.items],
        "do_not_give": wl.do_not_give,
        "sizes": wl.sizes,
        "profile": card.model_dump() if card else None,
    }


# ---------- statuses (M7) ----------

def my_rescue(ctx: GroupCtx, rescue_id: str) -> Rescue:
    """N14: a backup Santa reaches a rescued pair only through its own rescue row."""
    r = ctx.db.get(Rescue, rescue_id)
    if r is None or r.group_id != ctx.group.id or r.backup_id != ctx.user.id:
        raise HTTPException(404, "Не найдено")
    return r


@router.post("/groups/{group_id}/status/bought", status_code=204)
def mark_bought(rescue_id: str | None = None, ctx: GroupCtx = Depends(group_ctx)):
    if rescue_id:
        r = my_rescue(ctx, rescue_id)
        r.bought_at = r.bought_at or utcnow()
    else:
        # N14: a late "bought" is accepted even after a rescue; before it, it takes the pair out of risk
        a = ctx.as_giver(allow_rescued=True)
        a.bought_at = a.bought_at or utcnow()
        if not a.rescued_at:
            a.abandoned_at = None
    achievements.on_bought(ctx.db, ctx.group, ctx.user.id, rescue=bool(rescue_id))
    ctx.db.commit()


@router.delete("/groups/{group_id}/status/bought", status_code=204)
def unmark_bought(rescue_id: str | None = None, ctx: GroupCtx = Depends(group_ctx)):
    if rescue_id:
        my_rescue(ctx, rescue_id).bought_at = None
    else:
        ctx.as_giver(allow_rescued=True).bought_at = None
    ctx.db.commit()


@router.post("/groups/{group_id}/status/received", status_code=204)
def mark_received(ctx: GroupCtx = Depends(group_ctx)):
    a = ctx.as_receiver()
    a.received_at = a.received_at or utcnow()
    ctx.db.commit()


@router.delete("/groups/{group_id}/status/received", status_code=204)
def unmark_received(ctx: GroupCtx = Depends(group_ctx)):
    ctx.as_receiver().received_at = None
    ctx.db.commit()


# ---------- ideas (F1 + AI bonus) ----------

class IdeasOut(BaseModel):
    ideas: list[ai.Idea]
    source: Literal["ai", "catalog"]


@router.post("/groups/{group_id}/ideas", response_model=IdeasOut)
def ideas(ctx: GroupCtx = Depends(group_ctx)):
    a = ctx.as_giver()
    g = ctx.group
    if a.ideas_at is None:
        a.ideas_at = utcnow()
        ctx.db.commit()
    budget_max = pooled_budget_max(ctx.db, g, a)
    context = recipient_context(ctx, a)
    fp = hashlib.sha256(json.dumps(context, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    cached = ctx.db.get(IdeaCache, a.id)
    # a catalog answer saved while the model was down is not kept once the model is back
    if cached and cached.fingerprint == fp and (cached.source == "ai" or not ai.available()):
        return IdeasOut(ideas=cached.ideas, source=cached.source)
    items, source = None, "catalog"
    if ai.available():
        try:
            items, source = ai.generate_ideas(context, g.budget_min, budget_max, g.currency, ctx.user.locale), "ai"
        except ai.AIUnavailable:
            items = None
    if items is None:
        archetype = context["profile"]["archetype"] if context["profile"] else None
        items, source = fallback_ideas(archetype, g.budget_min, budget_max), "catalog"
    cache = cached or IdeaCache(assignment_id=a.id)
    cache.fingerprint, cache.ideas, cache.source = fp, items, source
    ctx.db.add(cache)
    ctx.db.commit()
    return IdeasOut(ideas=items, source=source)
