"""Anonymous chat (M6), quick questions (N3), anti-spoiler (N12).

Rule: a pair is reached only through ctx.as_giver(). ctx.as_receiver() is used
internally and its giver_id never leaves the server.
"""

from __future__ import annotations

import time
from collections import defaultdict, deque
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.services import achievements, notify, questions, spoiler
from app.core.db import aware
from app.core.deps import GroupCtx, group_ctx
from app.models import (
    Assignment,
    Message,
    User,
)
from app.core.security import current_user
from app.services.groups import group_link

router = APIRouter(tags=["pairs"])


# ---------- chat (M6) ----------

ChatRole = Literal["recipient", "santa"]
_rate: dict[str, deque] = defaultdict(deque)
CHAT_PER_MINUTE = 30


class MessageIn(BaseModel):
    body: str | None = Field(None, max_length=1000)
    question_key: str | None = None  # N3: Santa asks a ready-made question
    answer_to: int | None = None  # N3: receiver answers it
    option: str | None = Field(None, max_length=200)
    force: bool = False  # N12: send despite a spoiler warning


class MessageOut(BaseModel):
    id: int
    body: str
    mine: bool
    created_at: datetime
    kind: str = "text"
    payload: dict | None = None


class SpoilerIn(BaseModel):
    body: str = Field(min_length=1, max_length=1000)


def _chat_assignment(ctx: GroupCtx, chat: ChatRole) -> tuple[Assignment, str]:
    if chat == "recipient":  # I am the Santa
        a = ctx.as_giver(allow_rescued=True)
        if a.rescued_at:  # N14: the pair went to a backup, the old chat is closed
            raise HTTPException(403, "Чат закрыт: получатель передан запасному Санте")
        return a, "santa"
    return ctx.as_receiver(), "receiver"


def _payload_for(m: Message, locale: str) -> dict | None:
    """Questions are rendered in the reader's language."""
    p = m.payload or None
    if p and m.kind == "question" and p.get("key") in questions.Q:
        return {**p, "text": questions.text(p["key"], locale),
                "options": [o for o in questions.catalog(locale) if o["key"] == p["key"]][0]["options"]
                + [{"key": questions.FREE_TEXT, "label": questions.OTHER_LABEL.get(locale, "Свой ответ")}]}
    return p


def _out(m: Message, my_role: str, locale: str) -> MessageOut:
    body = m.body
    if m.kind == "question" and (m.payload or {}).get("key") in questions.Q:
        body = questions.text(m.payload["key"], locale)
    return MessageOut(id=m.id, body=body, mine=m.sender_role == my_role, created_at=aware(m.created_at),
                      kind=m.kind or "text", payload=_payload_for(m, locale))


@router.get("/chat/questions")
def chat_questions(user: User = Depends(current_user)):
    return {"questions": questions.catalog(user.locale)}


@router.get("/groups/{group_id}/chat/{chat}", response_model=list[MessageOut])
def read_chat(chat: ChatRole, after: int = 0, ctx: GroupCtx = Depends(group_ctx)):
    a, my_role = _chat_assignment(ctx, chat)
    rows = ctx.db.scalars(
        select(Message).where(Message.assignment_id == a.id, Message.id > after).order_by(Message.id).limit(200)
    ).all()
    return [_out(m, my_role, ctx.user.locale) for m in rows]


@router.post("/groups/{group_id}/chat/recipient/check", response_model=spoiler.SpoilerCheck)
def check_spoiler(body: SpoilerIn, ctx: GroupCtx = Depends(group_ctx)):
    """N12: only the Santa of the pair may ask."""
    ctx.as_giver()
    return spoiler.check(body.body.strip(), ctx.user)


def _rate_limit(user_id: str) -> None:
    now = time.monotonic()
    q = _rate[user_id]
    while q and now - q[0] > 60:
        q.popleft()
    if len(q) >= CHAT_PER_MINUTE:
        raise HTTPException(429, "Слишком много сообщений, подождите минуту")
    q.append(now)


@router.post("/groups/{group_id}/chat/{chat}", response_model=MessageOut, status_code=201)
def send_message(chat: ChatRole, body: MessageIn, ctx: GroupCtx = Depends(group_ctx)):
    a, my_role = _chat_assignment(ctx, chat)
    db = ctx.db
    kind, payload, text = "text", None, (body.body or "").strip()

    if body.question_key is not None:
        if my_role != "santa":
            raise HTTPException(422, "Готовые вопросы задает только Санта")
        if body.question_key not in questions.Q:
            raise HTTPException(422, "Неизвестный вопрос")
        kind, payload = "question", {"key": body.question_key, "answer": None}
        text = questions.text(body.question_key, ctx.user.locale)
    elif body.answer_to is not None:
        if my_role != "receiver":
            raise HTTPException(422, "Отвечает на вопрос подопечный")
        q = db.get(Message, body.answer_to)
        if q is None or q.assignment_id != a.id or q.kind != "question":
            raise HTTPException(404, "Вопрос не найден")
        if (q.payload or {}).get("answer") is not None:
            raise HTTPException(409, "На этот вопрос уже есть ответ")
        key = q.payload["key"]
        option = (body.option or "").strip()
        label = questions.label(key, option, ctx.user.locale)
        if label is None:
            if not option or option == questions.FREE_TEXT or len(option) > 200:
                raise HTTPException(422, "Выберите вариант или напишите ответ до 200 символов")
            label = option
        text = label
        kind, payload = "answer", {"question_id": q.id, "key": key, "option": option}
        q.payload = {**q.payload, "answer": label}
    else:
        if not text:
            raise HTTPException(422, "Сообщение пустое")
        if my_role == "santa" and not body.force:
            verdict = spoiler.local_check(text, ctx.user)
            if verdict.risk == "high":
                raise HTTPException(409, {"code": "spoiler", "message": "Сообщение может вас выдать",
                                          "reasons": verdict.reasons})

    _rate_limit(ctx.user.id)
    m = Message(assignment_id=a.id, sender_role=my_role, body=text, kind=kind, payload=payload)
    db.add(m)
    db.flush()
    if kind == "question":
        achievements.on_question(db, ctx.group, a)
    # nobody reads the Santa side of a rescued or orphaned pair: do not ping the placeholder giver
    silent = my_role == "receiver" and (a.orphaned or a.rescued_at)
    other = None if silent else db.get(User, a.receiver_id if my_role == "santa" else a.giver_id)
    if other is not None:
        key = "msg_from_santa" if my_role == "santa" else "msg_from_recipient"
        bucket = int(time.time() // 300)
        notify.notify(db, other, "message", f"{a.id}:{my_role}:{bucket}",
                      notify.t(other.locale, key, title=ctx.group.title), group_link(ctx.group))
    db.commit()
    return _out(m, my_role, ctx.user.locale)
