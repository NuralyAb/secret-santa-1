"""N10: pooled gift. Hidden from the pair's receiver; the Santa stays anonymous (1.6)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from app.core.db import aware, utcnow
from app.core.deps import GroupCtx, group_ctx
from app.models import Assignment, Collab, Pledge, User

router = APIRouter(tags=["collab"])


class CollabIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    target: int = Field(gt=0)
    note: str | None = Field(None, max_length=500)


class Contributor(BaseModel):
    name: str
    amount: int


class CollabOut(BaseModel):
    id: str
    title: str
    note: str | None
    target: int
    collected: int  # Santa's own budget_max plus pledges
    pledged: int
    recipient_name: str
    contributors: list[Contributor]
    my_pledge: int | None
    mine: bool  # true only for the Santa who opened it
    currency: str


def _open_for_pledges(ctx: GroupCtx) -> None:
    ctx.require_drawn()
    if ctx.group.status == "revealed" or aware(ctx.group.gift_at) < utcnow():
        raise HTTPException(409, "Складчина закрыта: день вручения уже прошел")


def _out(ctx: GroupCtx, c: Collab, a: Assignment) -> CollabOut:
    db = ctx.db
    pledges = db.scalars(select(Pledge).where(Pledge.collab_id == c.id)).all()
    names = {u.id: u.name for u in db.scalars(select(User).where(User.id.in_([p.user_id for p in pledges]))).all()}
    pledged = sum(p.amount for p in pledges)
    return CollabOut(
        id=c.id, title=c.title, note=c.note, target=c.target, pledged=pledged,
        collected=ctx.group.budget_max + pledged, recipient_name=db.get(User, a.receiver_id).name,
        contributors=[Contributor(name=names.get(p.user_id, "?"), amount=p.amount) for p in pledges],
        my_pledge=next((p.amount for p in pledges if p.user_id == ctx.user.id), None),
        mine=a.giver_id == ctx.user.id, currency=ctx.group.currency,
    )


@router.post("/groups/{group_id}/collabs", response_model=CollabOut, status_code=201)
def open_collab(body: CollabIn, ctx: GroupCtx = Depends(group_ctx)):
    a = ctx.as_giver()
    _open_for_pledges(ctx)
    if body.target > ctx.group.budget_max * 3:
        raise HTTPException(422, f"Цель складчины не больше трех бюджетов: {ctx.group.budget_max * 3}")
    c = Collab(group_id=ctx.group.id, assignment_id=a.id, title=body.title.strip(), target=body.target, note=body.note)
    ctx.db.add(c)
    try:
        ctx.db.commit()
    except IntegrityError:
        ctx.db.rollback()
        raise HTTPException(409, "Складчина на этот подарок уже есть")
    return _out(ctx, c, a)


@router.get("/groups/{group_id}/collabs", response_model=list[CollabOut])
def list_collabs(ctx: GroupCtx = Depends(group_ctx)):
    if ctx.group.status == "open":
        return []
    rows = ctx.db.execute(select(Collab, Assignment).join(Assignment, Assignment.id == Collab.assignment_id)
                          .where(Collab.group_id == ctx.group.id)).all()
    # the receiver never learns about a pool for them (spec 024, AC 1)
    return [_out(ctx, c, a) for c, a in rows if a.receiver_id != ctx.user.id]


def _visible(ctx: GroupCtx, collab_id: str) -> tuple[Collab, Assignment]:
    c = ctx.db.get(Collab, collab_id)
    a = ctx.db.get(Assignment, c.assignment_id) if c else None
    if c is None or a is None or c.group_id != ctx.group.id or a.receiver_id == ctx.user.id:
        raise HTTPException(404, "Складчина не найдена")
    return c, a


class PledgeIn(BaseModel):
    amount: int = Field(gt=0)


@router.put("/groups/{group_id}/collabs/{collab_id}/pledge", response_model=CollabOut)
def pledge(collab_id: str, body: PledgeIn, ctx: GroupCtx = Depends(group_ctx)):
    c, a = _visible(ctx, collab_id)
    _open_for_pledges(ctx)
    if a.giver_id == ctx.user.id:
        raise HTTPException(404, "Складчина не найдена")
    if body.amount > ctx.group.budget_max:
        raise HTTPException(422, f"Взнос не больше бюджета группы: {ctx.group.budget_max}")
    p = ctx.db.get(Pledge, (c.id, ctx.user.id)) or Pledge(collab_id=c.id, user_id=ctx.user.id)
    p.amount = body.amount
    ctx.db.add(p)
    ctx.db.commit()
    return _out(ctx, c, a)


@router.delete("/groups/{group_id}/collabs/{collab_id}/pledge", response_model=CollabOut)
def unpledge(collab_id: str, ctx: GroupCtx = Depends(group_ctx)):
    c, a = _visible(ctx, collab_id)
    ctx.db.execute(delete(Pledge).where(Pledge.collab_id == c.id, Pledge.user_id == ctx.user.id))
    ctx.db.commit()
    return _out(ctx, c, a)
