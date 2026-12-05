"""N14 backup Santa, N15 leave after the draw, N16 sit out.

Everything here repairs or covers pairs without telling anyone who gave to whom
(constitution 1.1, 1.6, 1.7). Callers get counts, never pairs.
"""

from __future__ import annotations

import random
import secrets
from collections import Counter
from datetime import timedelta

from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.services import notify
from app.core.db import aware, utcnow
from app.services.draw import LeavePlan, max_match, plan_leave
from app.models import (
    Assignment,
    Collab,
    Delivery,
    GiftScore,
    Group,
    IdeaCache,
    Membership,
    Message,
    Pledge,
    Rescue,
    RevealVote,
    User,
)
from app.services.groups import draw_input, group_link, members_of

RISK_WINDOW = timedelta(hours=48)


# ---------- who plays (N16) ----------

def playing(db: Session, group_id: str) -> list[tuple[Membership, User]]:
    """Members in this year's game: not sitting out, account not deleted."""
    return [(m, u) for m, u in members_of(db, group_id) if not m.sitting_out and not u.deleted_at]


# ---------- risk and progress (N14) ----------

def is_at_risk(a: Assignment, g: Group, now=None) -> bool:
    if a.rescued_at:
        return False
    if a.abandoned_at or a.orphaned:
        return True
    now = now or utcnow()
    return a.bought_at is None and aware(g.gift_at) - now < RISK_WINDOW


def pairs_of(db: Session, g: Group) -> list[Assignment]:
    return list(db.scalars(select(Assignment).where(Assignment.group_id == g.id)).all())


def at_risk(db: Session, g: Group) -> list[Assignment]:
    now = utcnow()
    return [a for a in pairs_of(db, g) if is_at_risk(a, g, now)]


def rescues_by_pair(db: Session, g: Group) -> dict[str, Rescue]:
    return {r.assignment_id: r for r in db.scalars(select(Rescue).where(Rescue.group_id == g.id)).all()}


def progress_counts(db: Session, g: Group) -> tuple[int, int, int]:
    """M7 with N14: a rescued pair counts once, with the backup's marks."""
    rows = pairs_of(db, g)
    rescues = rescues_by_pair(db, g)
    bought = 0
    for a in rows:
        r = rescues.get(a.id)
        if (r.bought_at if r else (None if a.orphaned else a.bought_at)) is not None:
            bought += 1
    received = sum(1 for a in rows if a.received_at is not None)
    return len(rows), bought, received


def tree_counts(db: Session, g: Group) -> tuple[int, int, int, int]:
    """N20 living tree: (total, bought, wrapped, received). Counts only, like progress_counts.

    Before the draw every playing member is an ornament. After it a pair is one ornament,
    lit once bought or wrapped, glowing once wrapped; a rescued pair uses the backup's marks.
    """
    if g.status == "open":
        return len(playing(db, g.id)), 0, 0, 0
    rows = pairs_of(db, g)
    rescues = rescues_by_pair(db, g)
    bought = wrapped = 0
    for a in rows:
        r = rescues.get(a.id)
        mark = r if r else (None if a.orphaned else a)
        if mark is None:
            continue
        if mark.wrapped_at is not None:
            wrapped += 1
        if mark.bought_at is not None or mark.wrapped_at is not None:
            bought += 1
    received = sum(1 for a in rows if a.received_at is not None)
    return len(rows), bought, wrapped, received


def unbought_givers(db: Session, g: Group) -> list[str]:
    """N6 nudge "bought": whoever is actually on the hook now (Santa or backup)."""
    rescues = rescues_by_pair(db, g)
    out = []
    for a in pairs_of(db, g):
        r = rescues.get(a.id)
        if r is not None:
            if r.bought_at is None:
                out.append(r.backup_id)
        elif not (a.orphaned or a.abandoned_at) and a.bought_at is None:
            out.append(a.giver_id)
    return out


# ---------- rescue (N14) ----------

def backups(db: Session, g: Group) -> list[str]:
    gave_up = set(db.scalars(select(Assignment.giver_id).where(
        Assignment.group_id == g.id, Assignment.abandoned_at.is_not(None))).all())
    return [u.id for m, u in playing(db, g.id) if m.backup_ready and u.id not in gave_up]


def run_rescue(db: Session, g: Group, rng: random.Random | None = None) -> tuple[int, int]:
    """Spec 028: one pair per backup first, then repeat backups, never the receiver, never the pair's own
    Santa, never across an exclusion or family. Returns (rescued, unrescued), numbers only."""
    rng = rng or secrets.SystemRandom()
    risky = at_risk(db, g)
    if not risky:
        return 0, 0
    inp = draw_input(db, g, with_previous=False)
    pool = backups(db, g)
    by_id = {a.id: a for a in risky}

    def ok(b: str, a: Assignment) -> bool:
        return b != a.receiver_id and b != a.giver_id and inp.allowed(b, a.receiver_id)

    adj = {a.id: [b for b in pool if ok(b, a)] for a in risky}
    chosen = max_match(list(by_id), adj, rng)
    load = Counter(chosen.values())
    rest = [aid for aid in by_id if aid not in chosen]
    rng.shuffle(rest)
    for aid in rest:
        cands = adj[aid]
        if not cands:
            continue
        low = min(load[b] for b in cands)
        pick = rng.choice([b for b in cands if load[b] == low])
        chosen[aid] = pick
        load[pick] += 1
    now = utcnow()
    for aid, b in chosen.items():
        by_id[aid].rescued_at = now
        rescue = Rescue(group_id=g.id, assignment_id=aid, backup_id=b)
        db.add(rescue)
        db.flush()
        user = db.get(User, b)
        if user:
            notify.notify(db, user, "backup_needed", rescue.id,
                          notify.t(user.locale, "backup_needed", title=g.title, budget=notify.fmt_budget(g)),
                          group_link(g))
    return len(chosen), len(risky) - len(chosen)


def alert_at_risk(db: Session) -> int:
    """Daily note to organizers inside the last 48 hours: only the number of gifts at risk."""
    now = utcnow()
    sent = 0
    for g in db.scalars(select(Group).where(Group.status == "drawn")).all():
        if not (now < aware(g.gift_at) <= now + RISK_WINDOW):
            continue
        n = len(at_risk(db, g))
        org = db.get(User, g.organizer_id)
        if n and org and notify.notify(db, org, "at_risk", f"{g.id}:{now.date()}",
                                       notify.t(org.locale, "at_risk", title=g.title, n=n), group_link(g)):
            sent += 1
    db.commit()
    return sent


# ---------- leave after the draw (N15) ----------

def _drop_pair_data(db: Session, ids: list[str]) -> None:
    """Messages, scores, ideas, pools, deliveries and rescues of pairs that are removed or rewritten."""
    if not ids:
        return
    collabs = select(Collab.id).where(Collab.assignment_id.in_(ids))
    db.execute(delete(Pledge).where(Pledge.collab_id.in_(collabs)))
    for model in (Message, GiftScore, IdeaCache, Collab, Delivery, Rescue):
        db.execute(delete(model).where(model.assignment_id.in_(ids)))


def _movable(db: Session, rows: list[Assignment]) -> set[str]:
    """Spec 029 step 2: pairs nobody has invested in yet can be reshuffled."""
    ids = [a.id for a in rows]
    touched: set[str] = set()
    for model in (Message, GiftScore, Collab, Delivery):
        touched |= set(db.scalars(select(model.assignment_id).where(model.assignment_id.in_(ids))).all())
    return {a.giver_id for a in rows
            if not (a.bought_at or a.wrapped_at or a.rescued_at or a.abandoned_at or a.orphaned)
            and a.id not in touched}


def check_leave(db: Session, g: Group, user: User) -> None:
    if g.organizer_id == user.id:
        raise HTTPException(409, "Организатор не может выйти. Передайте группу или удалите участников.")
    if g.status != "drawn" or utcnow() >= aware(g.gift_at):
        raise HTTPException(409, "После дня вручения выйти нельзя")
    if len([u for _, u in playing(db, g.id) if u.id != user.id]) < 3:
        raise HTTPException(409, "После выхода останется меньше 3 участников.")


def _situation(db: Session, g: Group, user: User):
    rows = pairs_of(db, g)
    inc = next((a for a in rows if a.receiver_id == user.id), None)  # someone gives to the leaver
    out = next((a for a in rows if a.giver_id == user.id), None)  # the leaver gives to someone
    santa_free = inc is not None and not (inc.orphaned or inc.rescued_at or inc.abandoned_at)
    receiver_needs = out is not None and not (out.orphaned or out.rescued_at)
    return rows, inc, out, santa_free, receiver_needs


def _plan(db: Session, g: Group, user: User, rows, inc, out, rng) -> LeavePlan:
    live = {a.giver_id: a.receiver_id for a in rows if not (a.orphaned or a.rescued_at)}
    live[inc.giver_id], live[out.giver_id] = inc.receiver_id, out.receiver_id
    inp = draw_input(db, g, with_previous=False)
    return plan_leave(live, user.id, _movable(db, rows), inp.allowed, rng)


def leave_preview(db: Session, g: Group, user: User) -> bool:
    """True if only a direct glue is possible, so one person could guess the leaver's pair (1.7)."""
    check_leave(db, g, user)
    rows, inc, out, santa_free, receiver_needs = _situation(db, g, user)
    if not (santa_free and receiver_needs):
        return False
    # whether a full reshuffle exists does not depend on the random order
    return _plan(db, g, user, rows, inc, out, random.Random(0)).kind == "glue"  # noqa: S311  fixed seed on purpose, not security


def leave_after_draw(db: Session, g: Group, user: User, rng: random.Random | None = None) -> str:
    """Spec 029. Mends the pairs in the caller's transaction and returns the plan kind. The caller removes
    the membership. Nobody but the moved Santas learns anything, and they learn only their new receiver."""
    rows, inc, out, santa_free, receiver_needs = _situation(db, g, user)
    my_rescues = db.scalars(select(Rescue).where(Rescue.group_id == g.id, Rescue.backup_id == user.id)).all()
    for r in my_rescues:  # pairs the leaver was saving go back to "at risk"
        a = db.get(Assignment, r.assignment_id)
        if a:
            a.rescued_at = None
        db.delete(r)
    db.execute(delete(RevealVote).where(RevealVote.group_id == g.id, RevealVote.user_id == user.id))

    kind = "none"
    now = utcnow()
    notes: list[tuple[str, str]] = []  # (user_id, text key)
    if santa_free and receiver_needs:
        plan = _plan(db, g, user, rows, inc, out, rng)
        kind = plan.kind
        moved = {inc.giver_id, out.giver_id, *plan.reassigned}
        gone = [a for a in rows if a.giver_id in moved]
        bought_for_leaver = inc.bought_at is not None
        _drop_pair_data(db, [a.id for a in gone])
        for a in gone:
            db.delete(a)
        db.flush()  # free the unique (group, giver) and (group, receiver) slots before inserting
        if plan.kind == "orphan":
            db.add(Assignment(group_id=g.id, giver_id=plan.giver_of_leaver, receiver_id=plan.receiver_of_leaver,
                              orphaned=True))
            _set_backup(db, g, plan.giver_of_leaver)
            notes.append((plan.giver_of_leaver, "receiver_left_backup"))
        else:
            for giver, receiver in plan.new_pairs.items():
                db.add(Assignment(group_id=g.id, giver_id=giver, receiver_id=receiver))
            notes.append((plan.giver_of_leaver, "receiver_left_bought" if bought_for_leaver else "receiver_changed"))
            notes.extend((gid, "receiver_changed") for gid in plan.reassigned)
            g.reassigned_count = (g.reassigned_count or 0) + len(plan.reassigned) + 1
    else:
        if inc is not None:
            if santa_free:
                _set_backup(db, g, inc.giver_id)
                notes.append((inc.giver_id, "receiver_left_backup"))
            _drop_pair_data(db, [inc.id])
            db.delete(inc)
        if out is not None:
            # the receiver keeps its row: rescued by a backup, or now orphaned and at risk
            db.execute(delete(Message).where(Message.assignment_id == out.id))
            out.orphaned = True
            out.bought_at = out.wrapped_at = None
            out.abandoned_at = out.abandoned_at or now
            kind = "orphan" if receiver_needs else "none"
    db.flush()
    for uid, key in notes:
        u = db.get(User, uid)
        if u:
            notify.notify(db, u, key, f"{g.id}:{user.id}", notify.t(u.locale, key, title=g.title), group_link(g))
    return kind


def _set_backup(db: Session, g: Group, user_id: str) -> None:
    m = db.scalar(select(Membership).where(Membership.group_id == g.id, Membership.user_id == user_id))
    if m:
        m.backup_ready = True
