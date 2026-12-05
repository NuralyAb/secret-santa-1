"""Reveal who gave to whom (R1).
"""

from __future__ import annotations


from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func, select

from app.services import care
from app.core.db import aware, utcnow
from app.core.deps import GroupCtx, group_ctx
from app.models import (
    Assignment,
    GiftScore,
    RevealVote,
    User,
)

router = APIRouter(tags=["pairs"])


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
    if ctx.membership.sitting_out:
        raise HTTPException(409, "Вы пропускаете этот год")
    v = db.get(RevealVote, (g.id, ctx.user.id)) or RevealVote(group_id=g.id, user_id=ctx.user.id)
    v.vote = body.vote
    db.add(v)
    db.flush()
    total = len(care.playing(db, g.id))  # N16: those who sat the year out do not vote
    yes = db.scalar(select(func.count()).select_from(RevealVote).where(RevealVote.group_id == g.id, RevealVote.vote.is_(True)))
    no = db.scalar(select(func.count()).select_from(RevealVote).where(RevealVote.group_id == g.id, RevealVote.vote.is_(False)))
    if yes * 2 > total:  # majority of members, not of voters (spec 014, AC 3)
        g.status = "revealed"
    db.commit()
    return VoteOut(yes=yes, no=no, total=total, revealed=g.status == "revealed")


class VoteState(BaseModel):
    open: bool
    yes: int
    no: int
    total: int
    needed: int  # yes votes for a majority of playing members
    revealed: bool


@router.get("/groups/{group_id}/reveal/vote", response_model=VoteState)
def reveal_vote_state(ctx: GroupCtx = Depends(group_ctx)):
    """N19: vote progress for the shared screen. Counts only, never who voted how."""
    g, db = ctx.group, ctx.db
    total = len(care.playing(db, g.id))
    needed = total // 2 + 1
    if not g.reveal_vote_open and g.status != "revealed":
        return VoteState(open=False, yes=0, no=0, total=total, needed=needed, revealed=False)
    yes = db.scalar(select(func.count()).select_from(RevealVote).where(RevealVote.group_id == g.id, RevealVote.vote.is_(True)))
    no = db.scalar(select(func.count()).select_from(RevealVote).where(RevealVote.group_id == g.id, RevealVote.vote.is_(False)))
    return VoteState(open=g.reveal_vote_open, yes=yes, no=no, total=total, needed=needed, revealed=g.status == "revealed")


class PersonOut(BaseModel):
    user_id: str
    name: str
    avatar_url: str | None


class RevealPair(BaseModel):
    giver: PersonOut
    receiver: PersonOut
    photo_url: str | None
    backup: bool = False  # N14: the giver is a backup Santa; the Santa who did not make it is not shown


@router.get("/groups/{group_id}/reveal", response_model=list[RevealPair])
def reveal(ctx: GroupCtx = Depends(group_ctx)):
    g, db = ctx.group, ctx.db
    if g.status != "revealed":
        raise HTTPException(403, "Пары раскрываются только по решению группы в день вручения")
    rescues = care.rescues_by_pair(db, g)
    pairs = {a.giver_id: a for a in db.scalars(select(Assignment).where(Assignment.group_id == g.id)).all()}
    people = set(pairs) | {a.receiver_id for a in pairs.values()} | {r.backup_id for r in rescues.values()}
    users = {u.id: u for u in db.scalars(select(User).where(User.id.in_(list(people)))).all()}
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
        rescue = rescues.get(a.id)
        if rescue is None and (a.orphaned or a.abandoned_at):
            continue  # nobody gave this gift; never show the Santa who did not make it
        shot = db.scalars(select(GiftScore).where(GiftScore.assignment_id == a.id, GiftScore.keep_for_reveal.is_(True),
                                                  GiftScore.photo_key.is_not(None))
                          .order_by(GiftScore.created_at.desc())).first()
        gu, ru = users[rescue.backup_id if rescue else a.giver_id], users[a.receiver_id]
        if rescue:
            shot = None  # the photo, if any, was the old Santa's
        out.append(RevealPair(backup=rescue is not None,
            giver=PersonOut(user_id=gu.id, name=gu.name, avatar_url=gu.avatar_url),
            receiver=PersonOut(user_id=ru.id, name=ru.name, avatar_url=ru.avatar_url),
            photo_url=f"/groups/{g.id}/photos/{shot.id}" if shot else None,
        ))
    return out
