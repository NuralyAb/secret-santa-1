"""Everything that touches a pair: recipient (M5), wishlist (M3), chat (M6),
statuses (M7), ideas (F1), gift score (F2), reveal (R1).

Rule: a pair is reached only through ctx.as_giver(). ctx.as_receiver() is used
internally and its giver_id never leaves the server.
"""

from __future__ import annotations

import hashlib
import json
import os
import time
import uuid
from collections import defaultdict, deque
from datetime import datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, HttpUrl
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import ai, notify
from .. import profile as gp
from ..budget import budget_subscore, is_over_budget
from ..catalog import fallback_ideas
from ..config import get_settings
from ..db import aware, utcnow
from ..deps import GroupCtx, group_ctx
from ..gift_score import WEIGHTS, total_score
from ..models import (
    Assignment,
    GiftProfile,
    GiftScore,
    Group,
    IdeaCache,
    Membership,
    Message,
    RevealVote,
    User,
    WishlistItem,
    WishlistMeta,
)
from ..services import group_link

router = APIRouter(tags=["pairs"])


# ---------- wishlist (M3) ----------

class ItemIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    comment: str | None = Field(None, max_length=1000)
    url: HttpUrl | None = None
    price: int | None = Field(None, ge=0, le=100_000_000)


class ItemOut(BaseModel):
    id: str
    title: str
    comment: str | None
    url: str | None
    price: int | None
    over_budget: bool


class MetaIn(BaseModel):
    do_not_give: str | None = Field(None, max_length=1000)
    sizes: str | None = Field(None, max_length=500)


class WishlistOut(BaseModel):
    items: list[ItemOut]
    do_not_give: str | None
    sizes: str | None


def _items(db: Session, group: Group, user_id: str) -> list[ItemOut]:
    rows = db.scalars(
        select(WishlistItem).where(WishlistItem.group_id == group.id, WishlistItem.user_id == user_id)
        .order_by(WishlistItem.created_at)
    ).all()
    return [ItemOut(id=i.id, title=i.title, comment=i.comment, url=i.url, price=i.price,
                    over_budget=is_over_budget(i.price, group.budget_max)) for i in rows]


def _wishlist(db: Session, group: Group, user_id: str) -> WishlistOut:
    meta = db.get(WishlistMeta, (group.id, user_id))
    return WishlistOut(items=_items(db, group, user_id), do_not_give=meta.do_not_give if meta else None,
                       sizes=meta.sizes if meta else None)


@router.get("/groups/{group_id}/wishlist", response_model=WishlistOut)
def my_wishlist(ctx: GroupCtx = Depends(group_ctx)):
    return _wishlist(ctx.db, ctx.group, ctx.user.id)


@router.post("/groups/{group_id}/wishlist/items", response_model=ItemOut, status_code=201)
def add_item(body: ItemIn, ctx: GroupCtx = Depends(group_ctx)):
    count = ctx.db.scalar(select(func.count()).select_from(WishlistItem).where(
        WishlistItem.group_id == ctx.group.id, WishlistItem.user_id == ctx.user.id))
    if count >= 30:
        raise HTTPException(422, "В вишлисте не больше 30 позиций")
    item = WishlistItem(group_id=ctx.group.id, user_id=ctx.user.id, title=body.title.strip(), comment=body.comment,
                        url=str(body.url) if body.url else None, price=body.price)
    ctx.db.add(item)
    ctx.db.commit()
    return ItemOut(id=item.id, title=item.title, comment=item.comment, url=item.url, price=item.price,
                   over_budget=is_over_budget(item.price, ctx.group.budget_max))


def _own_item(ctx: GroupCtx, item_id: str) -> WishlistItem:
    item = ctx.db.get(WishlistItem, item_id)
    if item is None or item.user_id != ctx.user.id or item.group_id != ctx.group.id:
        raise HTTPException(404, "Позиция не найдена")
    return item


@router.put("/groups/{group_id}/wishlist/items/{item_id}", response_model=ItemOut)
def update_item(item_id: str, body: ItemIn, ctx: GroupCtx = Depends(group_ctx)):
    item = _own_item(ctx, item_id)
    item.title, item.comment = body.title.strip(), body.comment
    item.url, item.price = (str(body.url) if body.url else None), body.price
    ctx.db.commit()
    return ItemOut(id=item.id, title=item.title, comment=item.comment, url=item.url, price=item.price,
                   over_budget=is_over_budget(item.price, ctx.group.budget_max))


@router.delete("/groups/{group_id}/wishlist/items/{item_id}", status_code=204)
def delete_item(item_id: str, ctx: GroupCtx = Depends(group_ctx)):
    ctx.db.delete(_own_item(ctx, item_id))
    ctx.db.commit()


@router.put("/groups/{group_id}/wishlist/meta", response_model=WishlistOut)
def put_meta(body: MetaIn, ctx: GroupCtx = Depends(group_ctx)):
    meta = ctx.db.get(WishlistMeta, (ctx.group.id, ctx.user.id)) or WishlistMeta(group_id=ctx.group.id, user_id=ctx.user.id)
    meta.do_not_give, meta.sizes = body.do_not_give, body.sizes
    ctx.db.add(meta)
    ctx.db.commit()
    return _wishlist(ctx.db, ctx.group, ctx.user.id)


@router.post("/groups/{group_id}/wishlist/copy-from/{source_group_id}", response_model=WishlistOut)
def copy_wishlist(source_group_id: str, ctx: GroupCtx = Depends(group_ctx)):
    db = ctx.db
    member = db.scalar(select(Membership).where(Membership.group_id == source_group_id, Membership.user_id == ctx.user.id))
    if member is None:
        raise HTTPException(404, "Группа не найдена")
    for i in db.scalars(select(WishlistItem).where(WishlistItem.group_id == source_group_id,
                                                   WishlistItem.user_id == ctx.user.id)).all():
        db.add(WishlistItem(group_id=ctx.group.id, user_id=ctx.user.id, title=i.title, comment=i.comment,
                            url=i.url, price=i.price))
    db.commit()
    return _wishlist(db, ctx.group, ctx.user.id)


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
    return RecipientOut(
        user_id=r.id, name=r.name, avatar_url=r.avatar_url, wishlist=_wishlist(ctx.db, g, r.id),
        gift_profile=_profile_card(ctx.db, r.id), budget_min=g.budget_min, budget_max=g.budget_max,
        currency=g.currency, bought=a.bought_at is not None,
    )


def recipient_context(ctx: GroupCtx, a: Assignment) -> dict:
    """Anonymous context for AI: no names, emails or ids (constitution 4.5)."""
    g, db = ctx.group, ctx.db
    wl = _wishlist(db, g, a.receiver_id)
    card = _profile_card(db, a.receiver_id)
    return {
        "budget": {"min": g.budget_min, "max": g.budget_max, "currency": g.currency},
        "wishlist": [{"title": i.title, "comment": i.comment, "price": i.price} for i in wl.items],
        "do_not_give": wl.do_not_give,
        "sizes": wl.sizes,
        "profile": card.model_dump() if card else None,
    }


# ---------- chat (M6) ----------

ChatRole = Literal["recipient", "santa"]
_rate: dict[str, deque] = defaultdict(deque)
CHAT_PER_MINUTE = 30


class MessageIn(BaseModel):
    body: str = Field(min_length=1, max_length=1000)


class MessageOut(BaseModel):
    id: int
    body: str
    mine: bool
    created_at: datetime


def _chat_assignment(ctx: GroupCtx, chat: ChatRole) -> tuple[Assignment, str]:
    if chat == "recipient":  # I am the Santa
        return ctx.as_giver(), "santa"
    return ctx.as_receiver(), "receiver"


@router.get("/groups/{group_id}/chat/{chat}", response_model=list[MessageOut])
def read_chat(chat: ChatRole, after: int = 0, ctx: GroupCtx = Depends(group_ctx)):
    a, my_role = _chat_assignment(ctx, chat)
    rows = ctx.db.scalars(
        select(Message).where(Message.assignment_id == a.id, Message.id > after).order_by(Message.id).limit(200)
    ).all()
    return [MessageOut(id=m.id, body=m.body, mine=m.sender_role == my_role, created_at=aware(m.created_at)) for m in rows]


@router.post("/groups/{group_id}/chat/{chat}", response_model=MessageOut, status_code=201)
def send_message(chat: ChatRole, body: MessageIn, ctx: GroupCtx = Depends(group_ctx)):
    a, my_role = _chat_assignment(ctx, chat)
    text = body.body.strip()
    if not text:
        raise HTTPException(422, "Сообщение пустое")
    now = time.monotonic()
    q = _rate[ctx.user.id]
    while q and now - q[0] > 60:
        q.popleft()
    if len(q) >= CHAT_PER_MINUTE:
        raise HTTPException(429, "Слишком много сообщений, подождите минуту")
    q.append(now)

    m = Message(assignment_id=a.id, sender_role=my_role, body=text)
    ctx.db.add(m)
    ctx.db.flush()
    other = ctx.db.get(User, a.receiver_id if my_role == "santa" else a.giver_id)
    key = "msg_from_santa" if my_role == "santa" else "msg_from_recipient"
    bucket = int(time.time() // 300)
    notify.notify(ctx.db, other, "message", f"{a.id}:{my_role}:{bucket}",
                  notify.t(other.locale, key, title=ctx.group.title), group_link(ctx.group))
    ctx.db.commit()
    return MessageOut(id=m.id, body=m.body, mine=True, created_at=aware(m.created_at))


# ---------- statuses (M7) ----------

@router.post("/groups/{group_id}/status/bought", status_code=204)
def mark_bought(ctx: GroupCtx = Depends(group_ctx)):
    a = ctx.as_giver()
    a.bought_at = a.bought_at or utcnow()
    ctx.db.commit()


@router.delete("/groups/{group_id}/status/bought", status_code=204)
def unmark_bought(ctx: GroupCtx = Depends(group_ctx)):
    ctx.as_giver().bought_at = None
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
    context = recipient_context(ctx, a)
    fp = hashlib.sha256(json.dumps(context, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    cached = ctx.db.get(IdeaCache, a.id)
    if cached and cached.fingerprint == fp:
        return IdeasOut(ideas=cached.ideas, source=cached.source)
    items, source = None, "catalog"
    if ai.available():
        try:
            items, source = ai.generate_ideas(context, g.budget_min, g.budget_max, g.currency, ctx.user.locale), "ai"
        except ai.AIUnavailable:
            items = None
    if items is None:
        archetype = context["profile"]["archetype"] if context["profile"] else None
        items, source = fallback_ideas(archetype, g.budget_min, g.budget_max), "catalog"
    cache = cached or IdeaCache(assignment_id=a.id)
    cache.fingerprint, cache.ideas, cache.source = fp, items, source
    ctx.db.add(cache)
    ctx.db.commit()
    return IdeasOut(ideas=items, source=source)


# ---------- gift score (F2) ----------

ALLOWED_TYPES = {"image/jpeg", "image/png", "image/webp", "image/heic"}
MAX_BYTES = 8 * 1024 * 1024


class CriterionOut(BaseModel):
    key: str
    weight: int
    points: float
    explanation: str


class GiftScoreOut(BaseModel):
    id: str
    score: int
    level: str
    level_label: str
    detected_item: str
    price_used: int | None
    price_source: Literal["santa", "estimate", "unknown"]
    criteria: list[CriterionOut]
    warnings: list[str]
    risks: list[str]
    tips: list[str]
    created_at: datetime


def _score_out(s: GiftScore) -> GiftScoreOut:
    b = s.breakdown
    return GiftScoreOut(id=s.id, score=s.score, level=s.level, created_at=aware(s.created_at), **b)


@router.post("/groups/{group_id}/gift-score", response_model=GiftScoreOut, status_code=201)
async def gift_score(
    ctx: GroupCtx = Depends(group_ctx),
    photos: list[UploadFile] = File(...),
    price: int | None = Form(None, ge=0),
    keep_for_reveal: bool = Form(False),
):
    a = ctx.as_giver()
    s = get_settings()
    if not 1 <= len(photos) <= 3:
        raise HTTPException(422, "Нужно от 1 до 3 фото")
    since = utcnow() - timedelta(days=1)
    used = ctx.db.scalar(select(func.count()).select_from(GiftScore).where(
        GiftScore.assignment_id == a.id, GiftScore.created_at >= since))
    if used >= s.gift_scores_per_day:
        raise HTTPException(429, f"Не больше {s.gift_scores_per_day} оценок в день. Попробуйте завтра.")
    if not ai.available():
        raise HTTPException(503, "Оценка временно недоступна")

    images: list[bytes] = []
    for f in photos:
        raw = await f.read(MAX_BYTES + 1)
        if f.content_type not in ALLOWED_TYPES or len(raw) > MAX_BYTES:
            raise HTTPException(422, "Нужны фото в формате JPEG, PNG или WEBP до 8 МБ")
        try:
            img, _ = ai.prepare_image(raw)
        except Exception:
            raise HTTPException(422, "Не удалось открыть изображение")
        images.append(img)

    context = recipient_context(ctx, a)
    try:
        result = ai.assess_gift(images, context, ctx.user.locale)
    except ai.AIUnavailable:
        raise HTTPException(503, "Не получилось оценить подарок. Попробуйте еще раз через минуту.")
    if not result.is_gift_photo:
        raise HTTPException(422, "На фото не видно подарка. Сфотографируйте его крупнее.")

    g = ctx.group
    if price is not None:
        price_used, price_source = price, "santa"
    elif result.estimated_price:
        price_used, price_source = (result.estimated_price.min + result.estimated_price.max) // 2, "estimate"
    else:
        price_used, price_source = None, "unknown"
    bc = budget_subscore(price_used, g.budget_min, g.budget_max)
    sub = result.subscores.model_dump()
    total = total_score(sub, bc.subscore, bc.warnings)
    expl = result.explanations.model_dump()
    budget_text = (f"Цена {price_used} {g.currency}"
                   + (" (примерно)" if price_source == "estimate" else "")
                   + f", бюджет группы {g.budget_min}-{g.budget_max} {g.currency}.") if price_used is not None \
        else "Цена неизвестна."
    criteria = [CriterionOut(key=k, weight=w, points=total.weighted[k],
                             explanation=budget_text if k == "budget" else expl.get(k, ""))
                for k, w in WEIGHTS.items()]

    photo_key = None
    os.makedirs(s.upload_dir, exist_ok=True)
    photo_key = f"{uuid.uuid4()}.jpg"
    with open(os.path.join(s.upload_dir, photo_key), "wb") as fh:
        fh.write(images[0])

    breakdown = {
        "level_label": total.level_label, "detected_item": result.detected_item, "price_used": price_used,
        "price_source": price_source, "criteria": [c.model_dump() for c in criteria], "warnings": total.warnings,
        "risks": result.risks[:3], "tips": result.tips[:3],
    }
    row = GiftScore(assignment_id=a.id, score=total.score, level=total.level, breakdown=breakdown,
                    photo_key=photo_key, keep_for_reveal=keep_for_reveal)
    ctx.db.add(row)
    ctx.db.commit()
    return _score_out(row)


@router.get("/groups/{group_id}/gift-scores", response_model=list[GiftScoreOut])
def my_gift_scores(ctx: GroupCtx = Depends(group_ctx)):
    a = ctx.as_giver()
    rows = ctx.db.scalars(select(GiftScore).where(GiftScore.assignment_id == a.id)
                          .order_by(GiftScore.created_at.desc())).all()
    return [_score_out(r) for r in rows]


@router.get("/groups/{group_id}/photos/{score_id}")
def photo(score_id: str, ctx: GroupCtx = Depends(group_ctx)):
    s = ctx.db.get(GiftScore, score_id)
    if s is None or not s.photo_key:
        raise HTTPException(404, "Фото не найдено")
    a = ctx.db.get(Assignment, s.assignment_id)
    if a is None or a.group_id != ctx.group.id:
        raise HTTPException(404, "Фото не найдено")
    is_giver = a.giver_id == ctx.user.id
    public = ctx.group.status == "revealed" and s.keep_for_reveal
    if not (is_giver or public):
        raise HTTPException(404, "Фото не найдено")
    return FileResponse(os.path.join(get_settings().upload_dir, s.photo_key), media_type="image/jpeg")


# ---------- reveal (R1) ----------

@router.post("/groups/{group_id}/reveal/vote-start", status_code=204)
def reveal_vote_start(ctx: GroupCtx = Depends(group_ctx)):
    ctx.require_organizer()
    g = ctx.group
    if g.status != "drawn":
        raise HTTPException(409, "Голосование доступно только после жеребьевки")
    if utcnow() < aware(g.gift_at):
        raise HTTPException(409, "Голосование за раскрытие открывается в день вручения")
    g.reveal_vote_open = True
    ctx.db.commit()


class VoteIn(BaseModel):
    vote: bool


class VoteOut(BaseModel):
    yes: int
    no: int
    total: int
    revealed: bool


@router.post("/groups/{group_id}/reveal/vote", response_model=VoteOut)
def reveal_vote(body: VoteIn, ctx: GroupCtx = Depends(group_ctx)):
    g, db = ctx.group, ctx.db
    if not g.reveal_vote_open or g.status == "open":
        raise HTTPException(409, "Голосование еще не открыто")
    v = db.get(RevealVote, (g.id, ctx.user.id)) or RevealVote(group_id=g.id, user_id=ctx.user.id)
    v.vote = body.vote
    db.add(v)
    db.flush()
    total = db.scalar(select(func.count()).select_from(Membership).where(Membership.group_id == g.id))
    yes = db.scalar(select(func.count()).select_from(RevealVote).where(RevealVote.group_id == g.id, RevealVote.vote.is_(True)))
    no = db.scalar(select(func.count()).select_from(RevealVote).where(RevealVote.group_id == g.id, RevealVote.vote.is_(False)))
    if yes * 2 > total:  # majority of members, not of voters (spec 014, AC 3)
        g.status = "revealed"
    db.commit()
    return VoteOut(yes=yes, no=no, total=total, revealed=g.status == "revealed")


class PersonOut(BaseModel):
    user_id: str
    name: str
    avatar_url: str | None


class RevealPair(BaseModel):
    giver: PersonOut
    receiver: PersonOut
    photo_url: str | None


@router.get("/groups/{group_id}/reveal", response_model=list[RevealPair])
def reveal(ctx: GroupCtx = Depends(group_ctx)):
    g, db = ctx.group, ctx.db
    if g.status != "revealed":
        raise HTTPException(403, "Пары раскрываются только по решению группы в день вручения")
    pairs = {a.giver_id: a for a in db.scalars(select(Assignment).where(Assignment.group_id == g.id)).all()}
    users = {u.id: u for u in db.scalars(select(User).where(User.id.in_(list(pairs)))).all()}
    out: list[RevealPair] = []
    if not pairs:
        return out
    start = next(iter(pairs))
    order, cur, seen = [], start, set()
    while len(seen) < len(pairs):  # walk cycles so the client can animate a circle
        if cur in seen:
            cur = next(k for k in pairs if k not in seen)
        seen.add(cur)
        order.append(pairs[cur])
        cur = pairs[cur].receiver_id
    for a in order:
        shot = db.scalars(select(GiftScore).where(GiftScore.assignment_id == a.id, GiftScore.keep_for_reveal.is_(True),
                                                  GiftScore.photo_key.is_not(None))
                          .order_by(GiftScore.created_at.desc())).first()
        gu, ru = users[a.giver_id], users[a.receiver_id]
        out.append(RevealPair(
            giver=PersonOut(user_id=gu.id, name=gu.name, avatar_url=gu.avatar_url),
            receiver=PersonOut(user_id=ru.id, name=ru.name, avatar_url=ru.avatar_url),
            photo_url=f"/groups/{g.id}/photos/{shot.id}" if shot else None,
        ))
    return out
