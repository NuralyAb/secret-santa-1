"""Gift score from photos (F2).
"""

from __future__ import annotations

import os
import uuid
from datetime import datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import func, select

from app.integrations import ai
from app.services import achievements
from app.services.budget import budget_subscore
from app.core.config import get_settings
from app.core.db import aware, utcnow
from app.core.deps import GroupCtx, group_ctx
from app.services.gift_score import WEIGHTS, total_score
from app.models import (
    Assignment,
    GiftScore,
)
from app.services.groups import pooled_budget_max

from app.routers.recipient import recipient_context

router = APIRouter(tags=["pairs"])


# ---------- gift score (F2) ----------

ALLOWED_TYPES = {"image/jpeg", "image/png", "image/webp", "image/heic"}
MAX_BYTES = 8 * 1024 * 1024


class CriterionOut(BaseModel):
    key: str
    weight: int
    points: float
    explanation: str


class GiftScoreOut(BaseModel):
    id: str
    score: int
    level: str
    level_label: str
    detected_item: str
    price_used: int | None
    price_source: Literal["santa", "estimate", "unknown"]
    criteria: list[CriterionOut]
    warnings: list[str]
    risks: list[str]
    tips: list[str]
    created_at: datetime


def _score_out(s: GiftScore) -> GiftScoreOut:
    b = s.breakdown
    return GiftScoreOut(id=s.id, score=s.score, level=s.level, created_at=aware(s.created_at), **b)


@router.post("/groups/{group_id}/gift-score", response_model=GiftScoreOut, status_code=201)
async def gift_score(
    ctx: GroupCtx = Depends(group_ctx),
    photos: list[UploadFile] = File(...),
    price: int | None = Form(None, ge=0),
    keep_for_reveal: bool = Form(False),
):
    a = ctx.as_giver()
    s = get_settings()
    if not 1 <= len(photos) <= 3:
        raise HTTPException(422, "Нужно от 1 до 3 фото")
    since = utcnow() - timedelta(days=1)
    used = ctx.db.scalar(select(func.count()).select_from(GiftScore).where(
        GiftScore.assignment_id == a.id, GiftScore.created_at >= since))
    if used >= s.gift_scores_per_day:
        raise HTTPException(429, f"Не больше {s.gift_scores_per_day} оценок в день. Попробуйте завтра.")
    if not ai.available():
        raise HTTPException(503, "Оценка временно недоступна")

    images: list[bytes] = []
    for f in photos:
        raw = await f.read(MAX_BYTES + 1)
        if f.content_type not in ALLOWED_TYPES or len(raw) > MAX_BYTES:
            raise HTTPException(422, "Нужны фото в формате JPEG, PNG или WEBP до 8 МБ")
        try:
            img, _ = ai.prepare_image(raw)
        except Exception:
            raise HTTPException(422, "Не удалось открыть изображение")
        images.append(img)

    context = recipient_context(ctx, a)
    try:
        result = ai.assess_gift(images, context, ctx.user.locale)
    except ai.AIUnavailable:
        raise HTTPException(503, "Не получилось оценить подарок. Попробуйте еще раз через минуту.")
    if not result.is_gift_photo:
        raise HTTPException(422, "На фото не видно подарка. Сфотографируйте его крупнее.")

    g = ctx.group
    if price is not None:
        price_used, price_source = price, "santa"
    elif result.estimated_price:
        price_used, price_source = (result.estimated_price.min + result.estimated_price.max) // 2, "estimate"
    else:
        price_used, price_source = None, "unknown"
    budget_max = pooled_budget_max(ctx.db, g, a)
    bc = budget_subscore(price_used, g.budget_min, budget_max)
    sub = result.subscores.model_dump()
    total = total_score(sub, bc.subscore, bc.warnings)
    expl = result.explanations.model_dump()
    budget_text = (f"Цена {price_used} {g.currency}"
                   + (" (примерно)" if price_source == "estimate" else "")
                   + f", бюджет {g.budget_min}-{budget_max} {g.currency}"
                   + (" с учетом складчины." if budget_max > g.budget_max else ".")) if price_used is not None \
        else "Цена неизвестна."
    criteria = [CriterionOut(key=k, weight=w, points=total.weighted[k],
                             explanation=budget_text if k == "budget" else expl.get(k, ""))
                for k, w in WEIGHTS.items()]

    photo_key = None
    os.makedirs(s.upload_dir, exist_ok=True)
    photo_key = f"{uuid.uuid4()}.jpg"
    with open(os.path.join(s.upload_dir, photo_key), "wb") as fh:
        fh.write(images[0])

    breakdown = {
        "level_label": total.level_label, "detected_item": result.detected_item, "price_used": price_used,
        "price_source": price_source, "criteria": [c.model_dump() for c in criteria], "warnings": total.warnings,
        "risks": result.risks[:3], "tips": result.tips[:3],
    }
    row = GiftScore(assignment_id=a.id, score=total.score, level=total.level, breakdown=breakdown,
                    photo_key=photo_key, keep_for_reveal=keep_for_reveal)
    ctx.db.add(row)
    if row.level == "bullseye":
        achievements.award(ctx.db, ctx.user.id, "bullseye", g)  # N17: seen only by this Santa before the reveal
    ctx.db.commit()
    return _score_out(row)


@router.get("/groups/{group_id}/gift-scores", response_model=list[GiftScoreOut])
def my_gift_scores(ctx: GroupCtx = Depends(group_ctx)):
    a = ctx.as_giver()
    rows = ctx.db.scalars(select(GiftScore).where(GiftScore.assignment_id == a.id)
                          .order_by(GiftScore.created_at.desc())).all()
    return [_score_out(r) for r in rows]


@router.get("/groups/{group_id}/photos/{score_id}")
def photo(score_id: str, ctx: GroupCtx = Depends(group_ctx)):
    s = ctx.db.get(GiftScore, score_id)
    if s is None or not s.photo_key:
        raise HTTPException(404, "Фото не найдено")
    a = ctx.db.get(Assignment, s.assignment_id)
    if a is None or a.group_id != ctx.group.id:
        raise HTTPException(404, "Фото не найдено")
    is_giver = a.giver_id == ctx.user.id
    public = ctx.group.status == "revealed" and s.keep_for_reveal
    if not (is_giver or public):
        raise HTTPException(404, "Фото не найдено")
    path = os.path.join(get_settings().upload_dir, s.photo_key)
    if not os.path.isfile(path):  # serverless hosts keep files only for the life of one instance
        raise HTTPException(404, "Фото не найдено")
    return FileResponse(path, media_type="image/jpeg")
