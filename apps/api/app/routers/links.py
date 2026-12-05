"""N2: product preview from a shop link."""

from __future__ import annotations

import hashlib
import time
from collections import defaultdict, deque
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.integrations import linkpreview
from app.core.db import aware, get_db, utcnow
from app.models import LinkPreviewCache, User
from app.core.security import current_user

router = APIRouter(tags=["links"])
PER_MINUTE = 20
_rate: dict[str, deque] = defaultdict(deque)


class LinkIn(BaseModel):
    url: str = Field(min_length=8, max_length=1000)


class LinkOut(BaseModel):
    title: str | None
    price: int | None
    currency: str | None
    image_url: str | None
    site: str | None


@router.post("/link-preview", response_model=LinkOut)
def link_preview(body: LinkIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    now = time.monotonic()
    q = _rate[user.id]
    while q and now - q[0] > 60:
        q.popleft()
    if len(q) >= PER_MINUTE:
        raise HTTPException(429, "Слишком много ссылок подряд, подождите минуту")
    q.append(now)
    url = body.url.strip()
    key = hashlib.sha256(url.encode()).hexdigest()
    cached = db.get(LinkPreviewCache, key)
    if cached and utcnow() - aware(cached.fetched_at) < timedelta(hours=24):
        return LinkOut(**cached.data)
    try:
        data = linkpreview.fetch(url)
    except linkpreview.UnsafeUrl as e:
        raise HTTPException(422, str(e))
    row = cached or LinkPreviewCache(url_hash=key)
    row.data, row.fetched_at = data, utcnow()
    db.add(row)
    db.commit()
    return LinkOut(**data)
