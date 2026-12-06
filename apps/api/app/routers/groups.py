"""Groups and invites (M2), exclusions and draw (M4), progress (M7), budget (B1)."""

import secrets
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.services import roster
from app.services import notify
from app.core.config import get_settings
from app.core.db import aware, get_db, utcnow
from app.core.deps import GroupCtx, group_ctx
from app.services.draw import DrawImpossible, check
from app.models import Assignment, Exclusion, Group, Membership, User
from app.core.security import current_user
from app.services.groups import draw_input, group_link, members_of, perform_draw

router = APIRouter(tags=["groups"])
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def new_invite_code(db: Session) -> str:
    while True:
        code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(6))
        if not db.scalar(select(Group.id).where(Group.invite_code == code)):
            return code


class BudgetFields(BaseModel):
    budget_min: int = Field(ge=0, le=100_000_000)
    budget_max: int = Field(ge=0, le=100_000_000)
    currency: str = Field("KZT", pattern="^[A-Z]{3}$")

    @model_validator(mode="after")
    def check_budget(self):
        if self.budget_min > self.budget_max:
            raise ValueError("Минимальный бюджет больше максимального")
        return self


class GroupCreate(BudgetFields):
    title: str = Field(min_length=1, max_length=80)
    draw_at: datetime
    gift_at: datetime
    template: str | None = Field(None, pattern="^(office|family|friends)$")

    @model_validator(mode="after")
    def check_dates(self):
        if aware(self.draw_at) < utcnow():
            raise ValueError("Дата жеребьевки уже прошла")
        if aware(self.gift_at) < aware(self.draw_at):
            raise ValueError("Дата вручения раньше даты жеребьевки")
        return self


class MemberOut(BaseModel):
    user_id: str
    name: str
    avatar_url: str | None
    role: str


class Links(BaseModel):
    code: str
    web: str
    telegram: str | None


class GroupOut(BaseModel):
    id: str
    title: str
    budget_min: int
    budget_max: int
    currency: str
    draw_at: datetime
    gift_at: datetime
    status: str
    is_organizer: bool
    members_count: int


class MyStatus(BaseModel):
    bought: bool | None = None
    received: bool | None = None


class GroupDetail(GroupOut):
    members: list[MemberOut]
    my_sitting_out: bool = False  # N16
    my_backup_ready: bool = False  # N14
    sitting_out_count: int | None = None  # N16, organizer only, a number
    invite: Links
    my_status: MyStatus
    draw_error: str | None = None
    reveal_vote_open: bool
    template: str | None = None
    repeat_relaxed: bool = False
    previous_group_id: str | None = None


def links(group: Group) -> Links:
    s = get_settings()
    tg = None
    if s.telegram_bot_username:
        tg = f"https://t.me/{s.telegram_bot_username}/{s.telegram_app_name}?startapp={group.invite_code}"
    return Links(code=group.invite_code, web=f"{s.public_web_url}/join/{group.invite_code}", telegram=tg)


def _playing_count(db: Session, group_id: str) -> int:
    return db.scalar(select(func.count()).select_from(Membership).where(
        Membership.group_id == group_id, Membership.sitting_out.is_(False))) or 0


def _summary(db: Session, g: Group, user: User) -> GroupOut:
    count = _playing_count(db, g.id)  # N16: those who skip the year are not counted
    return GroupOut(
        id=g.id, title=g.title, budget_min=g.budget_min, budget_max=g.budget_max, currency=g.currency,
        draw_at=aware(g.draw_at), gift_at=aware(g.gift_at), status=g.status,
        is_organizer=g.organizer_id == user.id, members_count=count,
    )


def _detail(ctx: GroupCtx) -> GroupDetail:
    db, g, user = ctx.db, ctx.group, ctx.user
    rows = members_of(db, g.id)
    # N16: a member who skips the year is hidden from everyone but themselves
    members = [MemberOut(user_id=u.id, name=u.name, avatar_url=u.avatar_url, role=m.role)
               for m, u in rows if not m.sitting_out or u.id == user.id]
    status = MyStatus()
    if g.status != "open":
        mine = db.scalar(select(Assignment).where(Assignment.group_id == g.id, Assignment.giver_id == user.id))
        got = db.scalar(select(Assignment.received_at).where(Assignment.group_id == g.id, Assignment.receiver_id == user.id))
        status = MyStatus(bought=bool(mine and mine.bought_at), received=got is not None)
    base = _summary(db, g, user).model_dump()
    return GroupDetail(
        **base, members=members, invite=links(g), my_status=status,
        my_sitting_out=bool(ctx.membership.sitting_out), my_backup_ready=bool(ctx.membership.backup_ready),
        sitting_out_count=sum(1 for m, _ in rows if m.sitting_out) if ctx.is_organizer else None,
        draw_error=g.draw_error if ctx.is_organizer else None, reveal_vote_open=g.reveal_vote_open,
        template=g.template, repeat_relaxed=bool(g.repeat_relaxed) and ctx.is_organizer,
        previous_group_id=g.previous_group_id,
    )


@router.post("/groups", response_model=GroupDetail, status_code=201)
def create_group(body: GroupCreate, user: User = Depends(current_user), db: Session = Depends(get_db)):
    g = Group(
        title=body.title.strip(), budget_min=body.budget_min, budget_max=body.budget_max, currency=body.currency,
        draw_at=body.draw_at, gift_at=body.gift_at, invite_code=new_invite_code(db), organizer_id=user.id,
        template=body.template,
    )
    db.add(g)
    db.flush()
    m = Membership(group_id=g.id, user_id=user.id, role="organizer")
    db.add(m)
    db.commit()
    return _detail(GroupCtx(group=g, membership=m, user=user, db=db))


@router.get("/groups", response_model=list[GroupOut])
def list_groups(user: User = Depends(current_user), db: Session = Depends(get_db)):
    groups = db.scalars(
        select(Group).join(Membership, Membership.group_id == Group.id).where(Membership.user_id == user.id)
        .order_by(Group.gift_at)
    ).all()
    return [_summary(db, g, user) for g in groups]


@router.get("/groups/{group_id}", response_model=GroupDetail)
def get_group(ctx: GroupCtx = Depends(group_ctx)):
    return _detail(ctx)


class GroupPatch(BaseModel):
    title: str | None = Field(None, min_length=1, max_length=80)
    budget_min: int | None = Field(None, ge=0)
    budget_max: int | None = Field(None, ge=0)
    currency: str | None = Field(None, pattern="^[A-Z]{3}$")
    draw_at: datetime | None = None
    gift_at: datetime | None = None


@router.patch("/groups/{group_id}", response_model=GroupDetail)
def patch_group(body: GroupPatch, ctx: GroupCtx = Depends(group_ctx)):
    ctx.require_organizer()
    g, db = ctx.group, ctx.db
    old_budget = (g.budget_min, g.budget_max, g.currency)
    if body.title is not None:
        g.title = body.title.strip()
    new_min = body.budget_min if body.budget_min is not None else g.budget_min
    new_max = body.budget_max if body.budget_max is not None else g.budget_max
    if new_min > new_max:
        raise HTTPException(422, "Минимальный бюджет больше максимального")
    g.budget_min, g.budget_max = new_min, new_max
    if body.currency:
        g.currency = body.currency
    if body.draw_at or body.gift_at:
        if g.status != "open":
            raise HTTPException(409, "После жеребьевки даты менять нельзя")
        draw_at = aware(body.draw_at or g.draw_at)
        gift_at = aware(body.gift_at or g.gift_at)
        if draw_at < utcnow() or gift_at < draw_at:
            raise HTTPException(422, "Проверьте даты: жеребьевка в будущем, вручение не раньше жеребьевки")
        g.draw_at, g.gift_at = draw_at, gift_at
    if g.status != "open" and (g.budget_min, g.budget_max, g.currency) != old_budget:
        # constitution 3.3: budget change after the draw notifies everyone
        ref = f"{g.id}:{g.budget_min}-{g.budget_max}{g.currency}"
        for _, u in members_of(db, g.id):
            notify.notify(db, u, "budget_changed", ref,
                          notify.t(u.locale, "budget_changed", title=g.title, budget=notify.fmt_budget(g)), group_link(g))
    db.commit()
    return _detail(ctx)


@router.delete("/groups/{group_id}/members/{user_id}", status_code=204)
def remove_member(user_id: str, ctx: GroupCtx = Depends(group_ctx)):
    ctx.require_organizer()
    if ctx.group.status != "open":
        raise HTTPException(409, "После жеребьевки состав менять нельзя")
    if user_id == ctx.user.id:
        raise HTTPException(422, "Организатор не может удалить себя")
    db = ctx.db
    m = db.scalar(select(Membership).where(Membership.group_id == ctx.group.id, Membership.user_id == user_id))
    if m is None:
        raise HTTPException(404, "Участник не найден")
    db.execute(delete(Exclusion).where(Exclusion.group_id == ctx.group.id,
                                       (Exclusion.user_a == user_id) | (Exclusion.user_b == user_id)))
    db.delete(m)
    db.commit()


# ---------- invites ----------

class InvitePreview(BaseModel):
    title: str
    budget_min: int
    budget_max: int
    currency: str
    draw_at: datetime
    gift_at: datetime
    members_count: int
    status: str
    organizer_name: str


def _by_code(db: Session, code: str) -> Group:
    g = db.scalar(select(Group).where(Group.invite_code == code.upper()))
    if g is None:
        raise HTTPException(404, "Приглашение не найдено")
    return g


@router.get("/invites/{code}", response_model=InvitePreview)
def invite_preview(code: str, db: Session = Depends(get_db)):
    g = _by_code(db, code)
    count = _playing_count(db, g.id)
    org = db.get(User, g.organizer_id)
    return InvitePreview(
        title=g.title, budget_min=g.budget_min, budget_max=g.budget_max, currency=g.currency,
        draw_at=aware(g.draw_at), gift_at=aware(g.gift_at), members_count=count, status=g.status,
        organizer_name=org.name if org else "",
    )


class JoinIn(BaseModel):
    sit_out: bool = False  # N16: "join, but skip this year"


@router.post("/invites/{code}/join", response_model=GroupOut)
def join(code: str, body: JoinIn | None = None, user: User = Depends(current_user), db: Session = Depends(get_db)):
    g = _by_code(db, code)
    existing = db.scalar(select(Membership).where(Membership.group_id == g.id, Membership.user_id == user.id))
    if existing is None:
        if g.status != "open":
            raise HTTPException(409, "Жеребьевка в этой группе уже прошла, вступить нельзя")
        db.add(Membership(group_id=g.id, user_id=user.id, sitting_out=bool(body and body.sit_out)))
        db.flush()
        roster.apply_on_join(db, g, user)  # spec 036: the department from the organizer's list
        db.commit()
    return _summary(db, g, user)


# ---------- exclusions and draw ----------

class ExclusionsIn(BaseModel):
    pairs: list[tuple[str, str]] = []
    families: dict[str, str | None] = {}


class ExclusionsOut(BaseModel):
    pairs: list[tuple[str, str]]
    families: dict[str, str | None]
    feasible: bool
    reason: str | None
    problem_user_ids: list[str] = []


def _exclusions_state(ctx: GroupCtx) -> ExclusionsOut:
    db, g = ctx.db, ctx.group
    excl = db.scalars(select(Exclusion).where(Exclusion.group_id == g.id)).all()
    fams = {m.user_id: m.family_tag for m, _ in members_of(db, g.id)}
    reason, users = None, []
    try:
        check(draw_input(db, g))
    except DrawImpossible as e:
        reason, users = e.message, e.user_ids
    return ExclusionsOut(pairs=[(e.user_a, e.user_b) for e in excl], families=fams,
                         feasible=reason is None, reason=reason, problem_user_ids=users)


@router.get("/groups/{group_id}/exclusions", response_model=ExclusionsOut)
def get_exclusions(ctx: GroupCtx = Depends(group_ctx)):
    ctx.require_organizer()
    return _exclusions_state(ctx)


@router.put("/groups/{group_id}/exclusions", response_model=ExclusionsOut)
def put_exclusions(body: ExclusionsIn, ctx: GroupCtx = Depends(group_ctx)):
    ctx.require_organizer()
    if ctx.group.status != "open":
        raise HTTPException(409, "После жеребьевки исключения менять нельзя")
    db, g = ctx.db, ctx.group
    member_ids = {m.user_id: m for m, _ in members_of(db, g.id)}
    for a, b in body.pairs:
        if a not in member_ids or b not in member_ids or a == b:
            raise HTTPException(422, "Исключение должно связывать двух разных участников группы")
    for uid in body.families:
        if uid not in member_ids:
            raise HTTPException(422, "Семья может включать только участников группы")
    db.execute(delete(Exclusion).where(Exclusion.group_id == g.id))
    for a, b in {tuple(sorted(p)) for p in body.pairs}:
        db.add(Exclusion(group_id=g.id, user_a=a, user_b=b))
    for uid, m in member_ids.items():
        tag = (body.families.get(uid) or "").strip() or None
        m.family_tag = tag[:40] if tag else None
    db.commit()
    return _exclusions_state(ctx)


@router.post("/groups/{group_id}/draw")
def draw_now(ctx: GroupCtx = Depends(group_ctx)):
    ctx.require_organizer()
    g = perform_draw(ctx.db, ctx.group.id)
    return {"status": g.status}  # never the pairs (spec 004, AC 10)


class ProgressOut(BaseModel):
    total: int
    bought: int
    received: int


@router.get("/groups/{group_id}/progress", response_model=ProgressOut)
def progress(ctx: GroupCtx = Depends(group_ctx)):
    ctx.require_organizer()
    from app.services import care

    total, bought, received = care.progress_counts(ctx.db, ctx.group)  # N14: rescued pairs use backup marks
    return ProgressOut(total=total, bought=bought, received=received)


class TreeOut(BaseModel):
    status: str
    total: int
    bought: int  # bought or wrapped
    wrapped: int
    received: int


@router.get("/groups/{group_id}/tree", response_model=TreeOut)
def tree(ctx: GroupCtx = Depends(group_ctx)):
    """N20: the living tree. Any member; counts only, never whose Santa lit what."""
    from app.services import care

    total, bought, wrapped, received = care.tree_counts(ctx.db, ctx.group)
    return TreeOut(status=ctx.group.status, total=total, bought=bought, wrapped=wrapped, received=received)
