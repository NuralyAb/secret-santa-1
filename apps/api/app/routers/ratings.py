"""N18: mutual rating after the gift.

The receiver rates the gift (stars and an optional thank-you), the Santa rates the receiver's
hints (stars and fixed tags only, no free text that could give the Santa away). Each side sees
only the rating about itself; a rating row has no author id (constitution 1.3). The receiver
sees the Santa's rating only from gift day and without a time.
"""

from __future__ import annotations

from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.db import aware, get_db, utcnow
from app.core.deps import GroupCtx, group_ctx
from app.core.security import current_user
from app.models import Assignment, Group, Rating, Rescue, User
from app.routers.recipient import my_rescue
from app.services import achievements, notify
from app.services.groups import group_link

router = APIRouter(tags=["ratings"])

EDIT_WINDOW = timedelta(days=7)
HelpTag = Literal["wishlist", "profile", "answers", "hard"]


class GiftIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    stars: int = Field(ge=1, le=5)
    text: str | None = Field(None, max_length=300)
    show_in_feed: bool = False


class HelpIn(BaseModel):
    model_config = ConfigDict(extra="forbid")  # a Santa writes no free text: it could give them away
    stars: int = Field(ge=1, le=5)
    tags: list[HelpTag] = Field(default_factory=list, max_length=3)


class GiftRatingOut(BaseModel):
    stars: int
    text: str | None
    show_in_feed: bool


class HelpRatingOut(BaseModel):
    stars: int
    tags: list[str]


class ReceiverSide(BaseModel):
    can_rate: bool
    mine: GiftRatingOut | None  # what I said about the gift
    about_me: HelpRatingOut | None  # what my Santa said about my hints: from gift day, no author, no time


class SantaSide(BaseModel):
    can_rate: bool
    receiver_name: str
    mine: HelpRatingOut | None
    about_me: GiftRatingOut | None  # the receiver's stars and thanks for my gift


class RatingOut(BaseModel):
    as_receiver: ReceiverSide | None
    as_santa: SantaSide | None
    open_until: str


def _window(g: Group) -> None:
    if utcnow() > aware(g.gift_at) + EDIT_WINDOW:
        raise HTTPException(409, "Оценку можно поставить или изменить в течение недели после вручения")


def _given(g: Group, a: Assignment) -> bool:
    """Rating opens once the gift is received or gift day has come."""
    return a.received_at is not None or utcnow() >= aware(g.gift_at)


def _require_given(g: Group, a: Assignment) -> None:
    if not _given(g, a):
        raise HTTPException(409, "Оценить можно после вручения подарка")
    _window(g)


def _upsert(db: Session, a: Assignment, kind: str) -> Rating:
    r = db.get(Rating, (a.id, kind))
    if r is None:
        r = Rating(assignment_id=a.id, kind=kind, stars=0)
        db.add(r)
    return r


def _santa_pair(ctx: GroupCtx, rescue_id: str | None) -> tuple[Assignment, Rescue | None]:
    """The pair whose gift I gave: my own, or a pair I rescued as a backup (N14)."""
    if rescue_id:
        r = my_rescue(ctx, rescue_id)
        return ctx.db.get(Assignment, r.assignment_id), r
    return ctx.as_giver(), None


def _help_visible(g: Group) -> bool:
    return utcnow() >= aware(g.gift_at)


@router.put("/groups/{group_id}/rating/gift", response_model=GiftRatingOut)
def rate_gift(body: GiftIn, ctx: GroupCtx = Depends(group_ctx)):
    g, db = ctx.group, ctx.db
    a = ctx.as_receiver()
    giver = achievements.giver_side(db, a)
    if giver is None:
        raise HTTPException(409, "Этот подарок некому оценить")
    _require_given(g, a)
    r = _upsert(db, a, "gift")
    r.stars, r.text, r.show_in_feed = body.stars, (body.text or "").strip() or None, body.show_in_feed
    db.flush()
    achievements.award(db, ctx.user.id, "thankful", g)
    santa = db.get(User, giver)
    if santa is not None:
        notify.notify(db, santa, "rated_gift", a.id, notify.t(santa.locale, "rated_gift", title=g.title), group_link(g))
    if body.stars == 5 and _help_visible(g):  # before gift day the hourly job gives it (N17)
        achievements.award(db, giver, "bullseye", g)
    db.commit()
    return GiftRatingOut(stars=r.stars, text=r.text, show_in_feed=r.show_in_feed)


@router.put("/groups/{group_id}/rating/help", response_model=HelpRatingOut)
def rate_help(body: HelpIn, rescue_id: str | None = None, ctx: GroupCtx = Depends(group_ctx)):
    g, db = ctx.group, ctx.db
    a, _ = _santa_pair(ctx, rescue_id)
    _require_given(g, a)
    r = _upsert(db, a, "help")
    r.stars, r.tags = body.stars, list(dict.fromkeys(body.tags))
    db.flush()
    if _help_visible(g):  # earlier, the hourly job tells the receiver from gift day
        notify_help(db, g, a)
    db.commit()
    return HelpRatingOut(stars=r.stars, tags=r.tags or [])


def notify_help(db: Session, g: Group, a: Assignment) -> None:
    receiver = db.get(User, a.receiver_id)
    if receiver is not None:
        notify.notify(db, receiver, "rated_help", a.id, notify.t(receiver.locale, "rated_help", title=g.title),
                      group_link(g))


def _gift_out(r: Rating | None) -> GiftRatingOut | None:
    return GiftRatingOut(stars=r.stars, text=r.text, show_in_feed=r.show_in_feed) if r else None


def _help_out(r: Rating | None) -> HelpRatingOut | None:
    return HelpRatingOut(stars=r.stars, tags=r.tags or []) if r else None


@router.get("/groups/{group_id}/rating", response_model=RatingOut)
def get_rating(rescue_id: str | None = None, ctx: GroupCtx = Depends(group_ctx)):
    g, db = ctx.group, ctx.db
    ctx.require_drawn()
    as_receiver = as_santa = None
    if not rescue_id and not ctx.membership.sitting_out:
        a = db.scalar(select(Assignment).where(Assignment.group_id == g.id, Assignment.receiver_id == ctx.user.id))
        if a is not None:
            as_receiver = ReceiverSide(
                can_rate=_given(g, a) and achievements.giver_side(db, a) is not None,
                mine=_gift_out(db.get(Rating, (a.id, "gift"))),
                about_me=_help_out(db.get(Rating, (a.id, "help"))) if _help_visible(g) else None,
            )
    try:
        a, _ = _santa_pair(ctx, rescue_id)
    except HTTPException:
        if rescue_id:
            raise
        a = None  # no pair as a Santa: sitting out, rescued away (N14) or left (N15)
    if a is not None:
        receiver = db.get(User, a.receiver_id)
        as_santa = SantaSide(
            can_rate=_given(g, a), receiver_name=receiver.name if receiver else "",
            mine=_help_out(db.get(Rating, (a.id, "help"))), about_me=_gift_out(db.get(Rating, (a.id, "gift"))),
        )
    return RatingOut(as_receiver=as_receiver, as_santa=as_santa,
                     open_until=(aware(g.gift_at) + EDIT_WINDOW).isoformat())


class Average(BaseModel):
    count: int
    average: float | None  # shown from 2 ratings: one rating would just be that person's stars


class MyRatings(BaseModel):
    as_santa: Average
    as_receiver: Average


def _avg(stars: list[int]) -> Average:
    return Average(count=len(stars), average=round(sum(stars) / len(stars), 1) if len(stars) >= 2 else None)


@router.get("/me/ratings", response_model=MyRatings)
def my_ratings(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Only the user sees these averages, across all years."""
    now = utcnow()
    rescued = set(db.scalars(select(Rescue.assignment_id)).all())
    own = select(Rating.stars).join(Assignment, Assignment.id == Rating.assignment_id).where(
        Rating.kind == "gift", Assignment.giver_id == user.id, Assignment.orphaned.is_(False))
    as_santa = [s for s, aid in db.execute(own.add_columns(Rating.assignment_id)).all() if aid not in rescued]
    as_santa += list(db.scalars(select(Rating.stars).join(Rescue, Rescue.assignment_id == Rating.assignment_id)
                                .where(Rating.kind == "gift", Rescue.backup_id == user.id)).all())
    as_receiver = list(db.scalars(
        select(Rating.stars).join(Assignment, Assignment.id == Rating.assignment_id)
        .join(Group, Group.id == Assignment.group_id)
        .where(Rating.kind == "help", Assignment.receiver_id == user.id, Group.gift_at <= now)).all())
    return MyRatings(as_santa=_avg(as_santa), as_receiver=_avg(as_receiver))


def rated_count(db: Session, g: Group) -> int:
    """N6: how many receivers rated their gift. One number, no stars or averages (constitution 1.4)."""
    return db.scalar(select(func.count()).select_from(Rating).join(Assignment, Assignment.id == Rating.assignment_id)
                     .where(Assignment.group_id == g.id, Rating.kind == "gift")) or 0


def notify_help_due(db: Session) -> int:
    """Hourly: tell receivers about their Santa's rating once gift day comes."""
    now = utcnow()
    rows = db.execute(select(Assignment, Group).join(Rating, Rating.assignment_id == Assignment.id)
                      .join(Group, Group.id == Assignment.group_id)
                      .where(Rating.kind == "help", Group.gift_at <= now,
                             Group.gift_at >= now - achievements.LOOKBACK)).all()
    for a, g in rows:
        notify_help(db, g, a)
    db.commit()
    return len(rows)
