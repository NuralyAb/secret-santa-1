"""N17: my badges and level; a group's badges after the reveal."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.db import aware, get_db
from app.core.deps import GroupCtx, group_ctx
from app.core.security import current_user
from app.models import Achievement, User
from app.services import achievements as ach
from app.services.groups import members_of

router = APIRouter(tags=["achievements"])


class BadgeOut(BaseModel):
    key: str
    points: int
    per_group: bool
    count: int  # how many times earned (group badges repeat per group)
    last_at: datetime | None


class MyAchievements(BaseModel):
    badges: list[BadgeOut]
    points: int
    level: str
    to_next: int | None
    new: list[str]  # keys earned since the user last opened them


@router.get("/me/achievements", response_model=MyAchievements)
def my_achievements(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(Achievement).where(Achievement.user_id == user.id)).all()
    badges = []
    for b in ach.CATALOG:
        mine = [r for r in rows if r.key == b.key]
        badges.append(BadgeOut(key=b.key, points=b.points, per_group=b.per_group, count=len(mine),
                               last_at=max((aware(r.awarded_at) for r in mine), default=None)))
    points = sum(ach.BADGES[r.key].points for r in rows if r.key in ach.BADGES)
    name, to_next = ach.level(points)
    new = list(dict.fromkeys(r.key for r in sorted(rows, key=lambda r: aware(r.awarded_at)) if not r.seen))
    return MyAchievements(badges=badges, points=points, level=name, to_next=to_next, new=new)


@router.post("/me/achievements/seen", status_code=204)
def seen(user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.execute(update(Achievement).where(Achievement.user_id == user.id, Achievement.seen.is_(False))
               .values(seen=True))
    db.commit()


class MemberBadges(BaseModel):
    user_id: str
    keys: list[str]


@router.get("/groups/{group_id}/achievements", response_model=list[MemberBadges])
def group_achievements(ctx: GroupCtx = Depends(group_ctx)):
    """After the reveal only (constitution 1.5): this group's badges plus account-wide ones."""
    g, db = ctx.group, ctx.db
    if g.status != "revealed":
        raise HTTPException(403, "Значки участников видны после раскрытия")
    ids = [u.id for _, u in members_of(db, g.id) if not u.deleted_at]
    rows = db.scalars(select(Achievement).where(
        Achievement.user_id.in_(ids), Achievement.group_id.in_((g.id, "")))).all()
    order = {b.key: i for i, b in enumerate(ach.CATALOG)}
    out = []
    for uid in ids:
        keys = sorted({r.key for r in rows if r.user_id == uid}, key=lambda k: (-ach.BADGES[k].points, order[k]))
        if keys:
            out.append(MemberBadges(user_id=uid, keys=keys))
    return out
