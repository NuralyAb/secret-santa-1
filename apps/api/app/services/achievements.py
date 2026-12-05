"""N17: badges and Santa levels.

Badges come from data the game already keeps. Before a group is revealed only the owner sees a
group badge, and nobody gets an event about someone else's badge (constitution 1.1, 1.4, 1.7).
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.db import aware, utcnow
from app.models import (
    Achievement,
    Assignment,
    BestVote,
    Group,
    Membership,
    Message,
    Rating,
    Rescue,
    User,
    WishlistItem,
)
from app.services import notify
from app.services.groups import group_link


@dataclass(frozen=True)
class Badge:
    key: str
    points: int
    per_group: bool  # False: one per account


CATALOG = [
    Badge("quiz", 10, False),
    Badge("early_wishlist", 10, True),
    Badge("curious", 10, True),
    Badge("on_time", 15, True),
    Badge("backup_ready", 15, True),
    Badge("rescuer", 40, True),
    Badge("bullseye", 25, True),
    Badge("best_gift", 40, True),
    Badge("thankful", 5, True),
    Badge("organizer", 20, True),
    Badge("veteran", 30, False),
]
BADGES = {b.key: b for b in CATALOG}
LEVELS = [(0, "Эльф-стажер"), (30, "Эльф"), (80, "Помощник Санты"), (160, "Санта"), (300, "Главный Санта")]

EARLY_WISHLIST_ITEMS = 3
CURIOUS_QUESTIONS = 3
ON_TIME = timedelta(days=3)
VETERAN_YEARS = 3
BEST_GIFT_AFTER = timedelta(days=3)  # the best gift vote is settled 3 days after gift day
LOOKBACK = timedelta(days=30)  # the hourly job looks at groups whose gift day was this recent


def level(points: int) -> tuple[str, int | None]:
    """(level name, points to the next level or None at the top)."""
    name, nxt = LEVELS[0][1], None
    for threshold, title in LEVELS:
        if points >= threshold:
            name = title
        else:
            nxt = threshold - points
            break
    return name, nxt


def award(db: Session, user_id: str, key: str, group: Group | None = None) -> bool:
    """Give a badge once. A group badge needs a playing member of that group (N16). Tells only the owner."""
    badge = BADGES[key]
    group_id = group.id if (badge.per_group and group is not None) else ""
    if badge.per_group:
        if group is None:
            return False
        m = db.scalar(select(Membership).where(Membership.group_id == group.id, Membership.user_id == user_id))
        if m is None or m.sitting_out:
            return False
    exists = db.scalar(select(Achievement.id).where(
        Achievement.user_id == user_id, Achievement.key == key, Achievement.group_id == group_id))
    if exists:
        return False
    user = db.get(User, user_id)
    if user is None or user.deleted_at:
        return False
    db.add(Achievement(user_id=user_id, key=key, group_id=group_id))
    db.flush()
    notify.notify(db, user, "achievement", f"{key}:{group_id}", notify.t(user.locale, "achievement"),
                  group_link(group) if group is not None else None)
    return True


# ---------- events: called from the request that met the condition ----------

def on_draw(db: Session, g: Group) -> None:
    """early_wishlist: 3+ wishes before the draw. Counted at the draw, so later wishes never count."""
    counts = Counter(db.scalars(select(WishlistItem.user_id).where(WishlistItem.group_id == g.id)).all())
    for user_id, n in counts.items():
        if n >= EARLY_WISHLIST_ITEMS:
            award(db, user_id, "early_wishlist", g)


def on_question(db: Session, g: Group, a: Assignment) -> None:
    asked = db.scalar(select(func.count()).select_from(Message).where(
        Message.assignment_id == a.id, Message.kind == "question"))
    if asked >= CURIOUS_QUESTIONS:
        award(db, a.giver_id, "curious", g)


def on_bought(db: Session, g: Group, user_id: str, rescue: bool) -> None:
    if rescue:
        award(db, user_id, "rescuer", g)
    if aware(g.gift_at) - utcnow() >= ON_TIME:
        award(db, user_id, "on_time", g)


def on_best_vote(db: Session, g: Group) -> None:
    """best_gift once every playing member voted; otherwise the hourly job settles it."""
    from app.services import care  # care imports this module's neighbours

    voters = db.scalar(select(func.count()).select_from(BestVote).where(BestVote.group_id == g.id))
    if voters >= len(care.playing(db, g.id)):
        _settle_best_gift(db, g)


def _settle_best_gift(db: Session, g: Group) -> None:
    from app.routers.feed import winner_of  # the feed owns the winner rule

    giver = winner_of(db, g)
    if giver is not None:
        award(db, giver, "best_gift", g)


def giver_side(db: Session, a: Assignment) -> str | None:
    """Who actually gave this pair's gift: the backup of a rescued pair, else the Santa (N14, N15)."""
    r = db.scalar(select(Rescue).where(Rescue.assignment_id == a.id))
    if r is not None:
        return r.backup_id
    return None if a.orphaned else a.giver_id


# ---------- hourly: conditions that depend on time ----------

def award_due(db: Session) -> int:
    """After gift day: backup_ready, organizer, bullseye from 5 stars, veteran, best_gift."""
    from app.services import care

    now = utcnow()
    given = 0
    groups = db.scalars(select(Group).where(
        Group.status.in_(("drawn", "revealed")), Group.gift_at <= now, Group.gift_at >= now - LOOKBACK)).all()
    for g in groups:
        playing = care.playing(db, g.id)
        for m, u in playing:
            if m.backup_ready:
                given += award(db, u.id, "backup_ready", g)
        if len(playing) >= 3:
            given += award(db, g.organizer_id, "organizer", g)
        pairs = care.pairs_of(db, g)
        five = set(db.scalars(select(Rating.assignment_id).where(
            Rating.assignment_id.in_([a.id for a in pairs]), Rating.kind == "gift", Rating.stars == 5)).all())
        for a in pairs:
            if a.id in five and (giver := giver_side(db, a)):
                given += award(db, giver, "bullseye", g)
        for _, u in playing:
            years = db.scalar(select(func.count(func.distinct(Assignment.group_id))).select_from(Assignment)
                              .join(Group, Group.id == Assignment.group_id)
                              .where(Assignment.giver_id == u.id, Group.gift_at <= now))
            if years >= VETERAN_YEARS:
                given += award(db, u.id, "veteran")
        if g.status == "revealed" and now - aware(g.gift_at) >= BEST_GIFT_AFTER:
            _settle_best_gift(db, g)
    db.commit()
    return given
