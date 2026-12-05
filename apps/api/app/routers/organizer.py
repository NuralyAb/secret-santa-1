"""Organizer tools: templates (N7), insights and nudges (N6), repeat and leave (N8)."""

from __future__ import annotations

from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.services import care, notify
from app.core.db import aware, utcnow
from app.core.deps import GroupCtx, group_ctx
from app.models import (
    DeliveryAddress,
    Exclusion,
    GiftProfile,
    Group,
    Membership,
    User,
    WishlistItem,
    WishlistMeta,
)
from app.services.groups import group_link, members_of
from app.routers.groups import GroupDetail, _detail, new_invite_code
from app.routers.ratings import rated_count

router = APIRouter(tags=["organizer"])

TEMPLATES = [
    {"key": "office", "draw_in_days": 3, "gift_in_days": 14,
     "budget": {"KZT": [5000, 10000], "RUB": [1000, 2000], "USD": [10, 20], "EUR": [10, 20]},
     "title": {"ru": "Офис", "en": "Office", "kk": "Кеңсе"},
     "hint": {"ru": "Добавьте исключения для тех, кто сидит рядом и легко догадается.",
              "en": "Add exclusions for desk neighbours who would guess too easily.",
              "kk": "Қатар отыратын және оңай болжайтындар үшін ерекшеліктер қосыңыз."}},
    {"key": "family", "draw_in_days": 3, "gift_in_days": 20,
     "budget": {"KZT": [10000, 20000], "RUB": [2000, 4000], "USD": [20, 40], "EUR": [20, 40]},
     "title": {"ru": "Семья", "en": "Family", "kk": "Отбасы"},
     "hint": {"ru": "Укажите семьи в настройках, чтобы супруги не дарили друг другу.",
              "en": "Set families in settings so partners do not gift each other.",
              "kk": "Жұбайлар бір-біріне сыйламауы үшін баптауларда отбасыларды көрсетіңіз."}},
    {"key": "friends", "draw_in_days": 2, "gift_in_days": 10,
     "budget": {"KZT": [3000, 7000], "RUB": [700, 1500], "USD": [7, 15], "EUR": [7, 15]},
     "title": {"ru": "Друзья", "en": "Friends", "kk": "Достар"},
     "hint": {"ru": "Договоритесь о месте вручения заранее.",
              "en": "Agree on where to exchange gifts in advance.",
              "kk": "Сыйлық беретін орынды алдын ала келісіңіз."}},
]


def _loc(d: dict, locale: str) -> str:
    return d.get(locale) or d["ru"]


@router.get("/group-templates")
def group_templates(locale: str = "ru"):
    return {"templates": [{**t, "title": _loc(t["title"], locale), "hint": _loc(t["hint"], locale)} for t in TEMPLATES]}


# ---------- insights and nudges (N6) ----------

class Person(BaseModel):
    user_id: str
    name: str


class Hint(BaseModel):
    kind: str  # wishlist | profile | bought | families | template
    text: str
    count: int = 0
    action: str | None = None  # nudge kind or "settings"


class InsightsOut(BaseModel):
    no_wishlist: list[Person]
    no_profile: list[Person]
    not_bought: int | None
    not_received: int | None
    hints: list[Hint]
    # N14-N16: counts only, never names or pairs (constitution 1.4)
    at_risk: int | None = None
    backup_ready: int = 0
    reassigned: int = 0
    sitting_out: int = 0
    rated: int = 0  # N18: how many receivers rated their gift, no stars or averages


@router.get("/groups/{group_id}/insights", response_model=InsightsOut)
def insights(ctx: GroupCtx = Depends(group_ctx)):
    ctx.require_organizer()
    db, g = ctx.db, ctx.group
    everyone = members_of(db, g.id)
    rows = care.playing(db, g.id)  # N16: those who skip the year get no hints or nudges
    with_items = set(db.scalars(select(WishlistItem.user_id).where(WishlistItem.group_id == g.id)).all())
    with_profile = set(db.scalars(select(GiftProfile.user_id).where(
        GiftProfile.user_id.in_([u.id for _, u in rows]))).all())
    no_wl = [Person(user_id=u.id, name=u.name) for _, u in rows if u.id not in with_items]
    no_pr = [Person(user_id=u.id, name=u.name) for _, u in rows if u.id not in with_profile]
    not_bought = not_received = risk = None
    hints: list[Hint] = []
    if g.status != "open":
        total, bought, received = care.progress_counts(db, g)
        not_bought, not_received = total - bought, total - received
        if g.status == "drawn":
            risk = len(care.at_risk(db, g))
            if risk:
                hints.append(Hint(kind="rescue", count=risk, action="rescue",
                                  text=f"Подарков под угрозой: {risk}"))
        if not_bought:
            hints.append(Hint(kind="bought", count=not_bought, action="bought",
                              text=f"{not_bought} из {total} еще не купили подарок"))
    if no_wl:
        hints.append(Hint(kind="wishlist", count=len(no_wl), action="wishlist",
                          text=f"У {len(no_wl)} участников пустой вишлист"))
    if no_pr:
        hints.append(Hint(kind="profile", count=len(no_pr), action="profile",
                          text=f"{len(no_pr)} участников не прошли анкету"))
    if g.status == "open" and g.template == "family" and not any(m.family_tag for m, _ in rows):
        hints.append(Hint(kind="families", action="settings",
                          text="Укажите семьи, чтобы супруги не дарили друг другу"))
    if g.status == "open" and len(rows) < 3:
        hints.append(Hint(kind="members", count=3 - len(rows), action="invite",
                          text=f"Пригласите еще {3 - len(rows)}, чтобы провести жеребьевку"))
    return InsightsOut(no_wishlist=no_wl, no_profile=no_pr, not_bought=not_bought, not_received=not_received,
                       hints=hints, at_risk=risk, backup_ready=len(care.backups(db, g)),
                       reassigned=g.reassigned_count or 0,
                       sitting_out=sum(1 for m, u in everyone if m.sitting_out and not u.deleted_at),
                       rated=rated_count(db, g) if g.status != "open" else 0)


class NudgeIn(BaseModel):
    kind: str = Field(pattern="^(wishlist|profile|bought)$")


class NudgeOut(BaseModel):
    sent: int


@router.post("/groups/{group_id}/nudge", response_model=NudgeOut)
def nudge(body: NudgeIn, ctx: GroupCtx = Depends(group_ctx)):
    ctx.require_organizer()
    db, g = ctx.db, ctx.group
    day = utcnow().date().isoformat()
    if body.kind == "bought":
        if g.status == "open":
            raise HTTPException(409, "Жеребьевка еще не проведена")
        targets = [db.get(User, i) for i in care.unbought_givers(db, g)]
    else:
        info = insights(ctx)
        people = info.no_wishlist if body.kind == "wishlist" else info.no_profile
        targets = [db.get(User, p.user_id) for p in people]
    days = max(0, (aware(g.gift_at).date() - utcnow().date()).days)
    sent = 0
    for u in targets:
        if u is None or u.deleted_at:
            continue
        text = notify.t(u.locale, f"nudge_{body.kind}", title=g.title, days=days, budget=notify.fmt_budget(g))
        if notify.notify(db, u, f"nudge_{body.kind}", f"{g.id}:{day}", text, group_link(g)):
            sent += 1
    db.commit()
    return NudgeOut(sent=sent)  # only a number (constitution 1.4)


# ---------- repeat and leave (N8) ----------

class RepeatIn(BaseModel):
    title: str | None = Field(None, min_length=1, max_length=80)
    draw_at: datetime | None = None
    gift_at: datetime | None = None


def _next_year(d: datetime) -> datetime:
    d = aware(d)
    try:
        return d.replace(year=d.year + 1)
    except ValueError:  # 29 February
        return d + timedelta(days=365)


@router.post("/groups/{group_id}/repeat", response_model=GroupDetail, status_code=201)
def repeat(body: RepeatIn, ctx: GroupCtx = Depends(group_ctx)):
    ctx.require_organizer()
    db, old = ctx.db, ctx.group
    if old.status == "open":
        raise HTTPException(409, "Повторить можно после жеребьевки")
    draw_at = aware(body.draw_at) if body.draw_at else _next_year(old.draw_at)
    gift_at = aware(body.gift_at) if body.gift_at else _next_year(old.gift_at)
    if draw_at < utcnow():
        draw_at = utcnow() + timedelta(days=3)
    if gift_at < draw_at:
        gift_at = draw_at + timedelta(days=11)
    title = body.title or old.title
    g = Group(title=title.strip(), budget_min=old.budget_min, budget_max=old.budget_max, currency=old.currency,
              draw_at=draw_at, gift_at=gift_at, invite_code=new_invite_code(db), organizer_id=ctx.user.id,
              template=old.template, previous_group_id=old.id)
    db.add(g)
    db.flush()
    me = None
    for m, u in members_of(db, old.id):
        if u.deleted_at:
            continue
        nm = Membership(group_id=g.id, user_id=u.id, role="organizer" if u.id == ctx.user.id else "member",
                        family_tag=m.family_tag)
        db.add(nm)
        if u.id == ctx.user.id:
            me = nm
    active = {u.id for _, u in members_of(db, old.id) if not u.deleted_at}
    for e in db.scalars(select(Exclusion).where(Exclusion.group_id == old.id)).all():
        if e.user_a in active and e.user_b in active:
            db.add(Exclusion(group_id=g.id, user_a=e.user_a, user_b=e.user_b))
    db.flush()
    for _, u in members_of(db, g.id):
        if u.id != ctx.user.id:
            notify.notify(db, u, "repeat_added", g.id,
                          notify.t(u.locale, "repeat_added", title=g.title, budget=notify.fmt_budget(g)), group_link(g))
    db.commit()
    return _detail(GroupCtx(group=g, membership=me, user=ctx.user, db=db))


@router.post("/groups/{group_id}/leave", status_code=204)
def leave(ctx: GroupCtx = Depends(group_ctx)):
    """N8 before the draw; N15 after it, until gift day, with the pairs mended."""
    db = ctx.db
    if ctx.is_organizer:
        raise HTTPException(409, "Организатор не может выйти. Передайте группу или удалите участников.")
    if ctx.group.status != "open":
        g = db.execute(select(Group).where(Group.id == ctx.group.id).with_for_update()).scalar_one()
        care.check_leave(db, g, ctx.user)
        care.leave_after_draw(db, g, ctx.user)
    from sqlalchemy import delete

    gid, uid = ctx.group.id, ctx.user.id
    db.execute(delete(Exclusion).where(Exclusion.group_id == gid, (Exclusion.user_a == uid) | (Exclusion.user_b == uid)))
    db.execute(delete(WishlistItem).where(WishlistItem.group_id == gid, WishlistItem.user_id == uid))
    db.execute(delete(WishlistMeta).where(WishlistMeta.group_id == gid, WishlistMeta.user_id == uid))
    db.execute(delete(DeliveryAddress).where(DeliveryAddress.group_id == gid, DeliveryAddress.user_id == uid))
    db.delete(ctx.membership)
    db.commit()
