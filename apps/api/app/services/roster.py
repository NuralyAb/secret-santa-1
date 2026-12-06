"""Corporate mode (spec 036): invite a whole list of colleagues by email, with departments."""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import utcnow
from app.models import Group, GroupInvite, Membership, User
from app.services import notify

EMAIL = re.compile(r"^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$")
SPLIT = re.compile(r"[,;\t]")
MAX_LINES = 1000


@dataclass
class Entry:
    email: str
    name: str | None
    department: str | None


@dataclass
class Parsed:
    entries: list[Entry] = field(default_factory=list)
    invalid: list[str] = field(default_factory=list)
    duplicates: int = 0


def parse(text: str) -> Parsed:
    """One person per line: email, then optional name and department, split by comma, semicolon or tab.

    A CSV header and empty lines are skipped. Angle brackets from mail clients ("Name <a@b.kz>") are accepted.
    """
    out, seen = Parsed(), set()
    for raw in text.splitlines()[:MAX_LINES]:
        line = raw.strip().strip("\ufeff")
        if not line:
            continue
        m = re.match(r"^(.*?)<([^>]+)>\s*[,;\t]?\s*(.*)$", line)
        if m:  # "Айгерим Ахметова <a@b.kz>, Отдел"
            fields = [m.group(2), m.group(1).strip(' "'), m.group(3)]
        else:
            fields = [f.strip().strip('"') for f in SPLIT.split(line)]
        emails = [f for f in fields if "@" in f]
        if not emails:
            if not out.entries and not out.invalid:
                continue  # a header row such as "email,name,department"
            out.invalid.append(line[:120])
            continue
        email = emails[0].lower()
        if not EMAIL.match(email) or len(email) > 254:
            out.invalid.append(line[:120])
            continue
        rest = [f for f in fields if f and f != emails[0]]
        if email in seen:
            out.duplicates += 1
            continue
        seen.add(email)
        name = rest[0][:80] if rest else None
        dept = rest[1][:40] if len(rest) > 1 else None
        out.entries.append(Entry(email, name, dept))
    return out


def _join(db: Session, g: Group, user: User, inv: GroupInvite) -> bool:
    """Add the user to the group from their invite. False if they are already in it."""
    m = db.scalar(select(Membership).where(Membership.group_id == g.id, Membership.user_id == user.id))
    inv.joined_at = inv.joined_at or utcnow()
    if m is not None:
        if inv.family_tag and not m.family_tag:
            m.family_tag = inv.family_tag
        return False
    db.add(Membership(group_id=g.id, user_id=user.id, family_tag=inv.family_tag))
    if inv.name and not user.name.strip():
        user.name = inv.name
    return True


def invite_text(g: Group, name: str | None) -> tuple[str, str]:
    link = f"{get_settings().public_web_url}/join/{g.invite_code}"
    hello = f"{name}, " if name else ""
    return (f"Приглашение в Тайного Санту: {g.title}",
            f"{hello}вас пригласили в Тайного Санту \"{g.title}\". "
            f"Бюджет {notify.fmt_budget(g)}. Войдите с этой почтой, и вы сразу окажетесь в группе: {link}")


def import_list(db: Session, g: Group, text: str) -> dict:
    parsed = parse(text)
    existing = {i.email: i for i in db.scalars(select(GroupInvite).where(GroupInvite.group_id == g.id))}
    users = {u.email: u for u in db.scalars(select(User).where(
        User.email.in_([e.email for e in parsed.entries]), User.deleted_at.is_(None)))} if parsed.entries else {}
    invited = joined = already = 0
    mails: list[tuple[str, str, str]] = []
    for e in parsed.entries:
        inv = existing.get(e.email)
        if inv is None:
            inv = GroupInvite(group_id=g.id, email=e.email, name=e.name, family_tag=e.department)
            db.add(inv)
            existing[e.email] = inv
        else:
            inv.name = e.name or inv.name
            inv.family_tag = e.department or inv.family_tag
        user = users.get(e.email)
        if user is not None:
            if _join(db, g, user, inv):
                joined += 1
            else:
                already += 1
            continue
        invited += 1
        mails.append((e.email, *invite_text(g, e.name)))
    db.commit()
    for to, subject, body in mails:
        notify.submit(notify.send_email, to, subject, body)
    return {"invited": invited, "joined": joined, "already": already, "duplicates": parsed.duplicates,
            "invalid": parsed.invalid[:20], "invalid_count": len(parsed.invalid)}


def claim(db: Session, user: User) -> int:
    """On sign-in: join every open group whose organizer invited this email."""
    if not user.email:
        return 0
    rows = db.execute(
        select(GroupInvite, Group).join(Group, Group.id == GroupInvite.group_id)
        .where(GroupInvite.email == user.email.lower(), GroupInvite.joined_at.is_(None), Group.status == "open")
    ).all()
    n = sum(1 for inv, g in rows if _join(db, g, user, inv))
    if rows:
        db.commit()
    return n


def apply_on_join(db: Session, g: Group, user: User) -> None:
    """Joined by link or code: still take the department from the invite."""
    if not user.email:
        return
    inv = db.scalar(select(GroupInvite).where(GroupInvite.group_id == g.id, GroupInvite.email == user.email.lower()))
    if inv is not None:
        _join(db, g, user, inv)
