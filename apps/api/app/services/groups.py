"""Group helpers and the draw transaction."""

from __future__ import annotations

import logging

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.services import notify
from app.core.config import get_settings
from app.services.draw import DrawImpossible, DrawInput
from app.services.draw import draw as run_draw
from app.models import (
    Assignment,
    Collab,
    Exclusion,
    Group,
    Membership,
    Pledge,
    User,
)

log = logging.getLogger("santamatch.services.groups")


def group_link(group: Group) -> str:
    s = get_settings()
    return f"{s.public_web_url}/g/{group.id}"


def members_of(db: Session, group_id: str) -> list[tuple[Membership, User]]:
    rows = db.execute(
        select(Membership, User).join(User, User.id == Membership.user_id).where(Membership.group_id == group_id)
        .order_by(Membership.joined_at)
    ).all()
    return [(m, u) for m, u in rows]


def previous_pairs(db: Session, group: Group) -> list[tuple[str, str]]:
    """N8: last game's pairs as directed bans. Read inside the draw only, never returned (1.2)."""
    if not group.previous_group_id:
        return []
    rows = db.scalars(select(Assignment).where(Assignment.group_id == group.previous_group_id)).all()
    # placeholder givers of orphaned or rescued pairs never actually gave (N14, N15)
    return [(a.giver_id, a.receiver_id) for a in rows if not (a.orphaned or a.rescued_at)]


def draw_input(db: Session, group: Group, with_previous: bool = True) -> DrawInput:
    rows = [(m, u) for m, u in members_of(db, group.id) if not m.sitting_out]  # N16
    excl = db.scalars(select(Exclusion).where(Exclusion.group_id == group.id)).all()
    return DrawInput(
        participants=[u.id for _, u in rows],
        names={u.id: u.name for _, u in rows},
        exclusions=[(e.user_a, e.user_b) for e in excl],
        families={m.user_id: m.family_tag for m, _ in rows},
        forbidden=previous_pairs(db, group) if with_previous else (),
    )


def pooled_budget_max(db: Session, group: Group, assignment: Assignment) -> int:
    """N10 + constitution 3.2: a pooled gift may cost budget_max plus the pledges."""
    collab = db.scalar(select(Collab).where(Collab.assignment_id == assignment.id))
    if collab is None:
        return group.budget_max
    pledged = db.scalar(select(func.coalesce(func.sum(Pledge.amount), 0)).where(Pledge.collab_id == collab.id))
    return group.budget_max + int(pledged or 0)


def perform_draw(db: Session, group_id: str) -> Group:
    """Spec 004, step 6: one transaction, lock, status check, insert, status=drawn."""
    group = db.execute(select(Group).where(Group.id == group_id).with_for_update()).scalar_one_or_none()
    if group is None:
        raise HTTPException(404, "Группа не найдена")
    if group.status != "open":
        raise HTTPException(409, "Жеребьевка уже проведена")
    inp = draw_input(db, group)
    relaxed = False
    try:
        pairs = run_draw(inp)
    except DrawImpossible as e:
        if not group.previous_group_id:
            group.draw_error = e.message
            db.commit()
            raise HTTPException(422, {"code": e.code, "message": e.message})
        try:  # spec 022: drop last year's bans rather than fail
            pairs, relaxed = run_draw(draw_input(db, group, with_previous=False)), True
        except DrawImpossible as e2:
            group.draw_error = e2.message
            db.commit()
            raise HTTPException(422, {"code": e2.code, "message": e2.message})
    group.repeat_relaxed = relaxed
    for giver, receiver in pairs.items():
        db.add(Assignment(group_id=group.id, giver_id=giver, receiver_id=receiver))
    group.status = "drawn"
    group.draw_error = None
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Жеребьевка уже проведена")
    for m, user in members_of(db, group.id):
        if m.sitting_out:  # N16: no draw news for those who skip the year
            continue
        notify.notify(db, user, "drawn", group.id, notify.t(user.locale, "drawn", title=group.title), group_link(group))
    from app.services import achievements  # local import: achievements builds on this module

    achievements.on_draw(db, group)
    db.commit()
    return group
