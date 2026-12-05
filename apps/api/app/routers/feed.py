"""N5: group feed after reveal: reactions and the best gift vote."""

from __future__ import annotations

from collections import Counter

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import delete, select

from app.services import care
from app.core.deps import GroupCtx, group_ctx
from app.models import Assignment, BestVote, GiftScore, Reaction, User

router = APIRouter(tags=["feed"])
KINDS = ("heart", "fire", "laugh", "wow")


class Person(BaseModel):
    user_id: str
    name: str
    avatar_url: str | None


class FeedItem(BaseModel):
    key: str  # giver id, or the rescue id for a pair saved by a backup (N14): never the old Santa's id
    backup: bool = False
    giver: Person
    receiver: Person
    photo_url: str | None
    detected_item: str | None
    score: int | None
    reactions: dict[str, int]
    my_reactions: list[str]
    best_votes: int


class FeedOut(BaseModel):
    items: list[FeedItem]
    my_best: str | None
    winner: str | None  # item key with most votes, None on a tie


def _revealed(ctx: GroupCtx) -> None:
    if ctx.group.status != "revealed":
        raise HTTPException(403, "Лента откроется после раскрытия пар")


def _items(ctx: GroupCtx) -> list[tuple[str, str, Assignment, bool]]:
    """(key, shown giver id, pair, is_backup) for every gift that was actually given."""
    rescues = care.rescues_by_pair(ctx.db, ctx.group)
    out = []
    for a in ctx.db.scalars(select(Assignment).where(Assignment.group_id == ctx.group.id)).all():
        r = rescues.get(a.id)
        if r is not None:
            out.append((r.id, r.backup_id, a, True))
        elif not (a.orphaned or a.abandoned_at):
            out.append((a.giver_id, a.giver_id, a, False))
    return out


def _giver_ids(ctx: GroupCtx) -> dict[str, str]:
    """key -> shown giver id."""
    return {key: giver for key, giver, _, _ in _items(ctx)}


@router.get("/groups/{group_id}/feed", response_model=FeedOut)
def feed(ctx: GroupCtx = Depends(group_ctx)):
    _revealed(ctx)
    db, g = ctx.db, ctx.group
    entries = _items(ctx)
    users = {u.id: u for u in db.scalars(select(User).where(
        User.id.in_([gv for _, gv, _, _ in entries] + [a.receiver_id for _, _, a, _ in entries]))).all()}
    reactions = db.scalars(select(Reaction).where(Reaction.group_id == g.id)).all()
    votes = db.scalars(select(BestVote).where(BestVote.group_id == g.id)).all()
    vote_count = Counter(v.giver_id for v in votes)
    top = vote_count.most_common(2)
    winner = top[0][0] if top and (len(top) == 1 or top[0][1] > top[1][1]) else None
    items = []
    for key, giver_id, a, is_backup in entries:
        shot = None if is_backup else db.scalars(select(GiftScore).where(GiftScore.assignment_id == a.id)
                                                 .order_by(GiftScore.created_at.desc())).first()
        public = shot is not None and shot.keep_for_reveal
        gu, ru = users[giver_id], users[a.receiver_id]
        mine = [r.kind for r in reactions if r.giver_id == key and r.user_id == ctx.user.id]
        items.append(FeedItem(
            key=key, backup=is_backup,
            giver=Person(user_id=gu.id, name=gu.name, avatar_url=gu.avatar_url),
            receiver=Person(user_id=ru.id, name=ru.name, avatar_url=ru.avatar_url),
            photo_url=f"/groups/{g.id}/photos/{shot.id}" if public and shot.photo_key else None,
            detected_item=(shot.breakdown or {}).get("detected_item") if public else None,
            score=shot.score if public else None,
            reactions={k: sum(1 for r in reactions if r.giver_id == key and r.kind == k) for k in KINDS},
            my_reactions=mine, best_votes=vote_count.get(key, 0),
        ))
    items.sort(key=lambda i: (-i.best_votes, -sum(i.reactions.values())))
    my = next((v.giver_id for v in votes if v.voter_id == ctx.user.id), None)
    return FeedOut(items=items, my_best=my, winner=winner)


def _check_target(ctx: GroupCtx, giver_id: str, kind: str | None = None) -> None:
    _revealed(ctx)
    if giver_id not in _giver_ids(ctx):
        raise HTTPException(404, "Подарок не найден")
    if kind is not None and kind not in KINDS:
        raise HTTPException(422, "Неизвестная реакция")


@router.post("/groups/{group_id}/feed/{giver_id}/reactions/{kind}", status_code=204)
def react(giver_id: str, kind: str, ctx: GroupCtx = Depends(group_ctx)):
    _check_target(ctx, giver_id, kind)
    key = (ctx.group.id, giver_id, ctx.user.id, kind)
    if ctx.db.get(Reaction, key) is None:
        ctx.db.add(Reaction(group_id=ctx.group.id, giver_id=giver_id, user_id=ctx.user.id, kind=kind))
        ctx.db.commit()


@router.delete("/groups/{group_id}/feed/{giver_id}/reactions/{kind}", status_code=204)
def unreact(giver_id: str, kind: str, ctx: GroupCtx = Depends(group_ctx)):
    _check_target(ctx, giver_id, kind)
    ctx.db.execute(delete(Reaction).where(Reaction.group_id == ctx.group.id, Reaction.giver_id == giver_id,
                                          Reaction.user_id == ctx.user.id, Reaction.kind == kind))
    ctx.db.commit()


class BestIn(BaseModel):
    giver_id: str


@router.put("/groups/{group_id}/feed/best", status_code=204)
def vote_best(body: BestIn, ctx: GroupCtx = Depends(group_ctx)):
    _check_target(ctx, body.giver_id)
    if _giver_ids(ctx)[body.giver_id] == ctx.user.id:
        raise HTTPException(422, "За свой подарок голосовать нельзя")
    v = ctx.db.get(BestVote, (ctx.group.id, ctx.user.id)) or BestVote(group_id=ctx.group.id, voter_id=ctx.user.id)
    v.giver_id = body.giver_id
    ctx.db.add(v)
    ctx.db.commit()
