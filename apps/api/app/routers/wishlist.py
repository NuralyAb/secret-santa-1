"""Wishlist (M3).
"""

from __future__ import annotations


from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, HttpUrl
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.services.budget import is_over_budget
from app.core.deps import GroupCtx, group_ctx
from app.models import (
    Group,
    Membership,
    WishlistItem,
    WishlistMeta,
)

router = APIRouter(tags=["pairs"])


# ---------- wishlist (M3) ----------

class ItemIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    comment: str | None = Field(None, max_length=1000)
    url: HttpUrl | None = None
    price: int | None = Field(None, ge=0, le=100_000_000)
    image_url: HttpUrl | None = None


class ItemOut(BaseModel):
    id: str
    title: str
    comment: str | None
    url: str | None
    price: int | None
    image_url: str | None = None
    over_budget: bool


def _item_out(i: WishlistItem, budget_max: int) -> ItemOut:
    return ItemOut(id=i.id, title=i.title, comment=i.comment, url=i.url, price=i.price, image_url=i.image_url,
                   over_budget=is_over_budget(i.price, budget_max))


class MetaIn(BaseModel):
    do_not_give: str | None = Field(None, max_length=1000)
    sizes: str | None = Field(None, max_length=500)


class WishlistOut(BaseModel):
    items: list[ItemOut]
    do_not_give: str | None
    sizes: str | None


def _items(db: Session, group: Group, user_id: str) -> list[ItemOut]:
    rows = db.scalars(
        select(WishlistItem).where(WishlistItem.group_id == group.id, WishlistItem.user_id == user_id)
        .order_by(WishlistItem.created_at)
    ).all()
    return [_item_out(i, group.budget_max) for i in rows]


def _wishlist(db: Session, group: Group, user_id: str) -> WishlistOut:
    meta = db.get(WishlistMeta, (group.id, user_id))
    return WishlistOut(items=_items(db, group, user_id), do_not_give=meta.do_not_give if meta else None,
                       sizes=meta.sizes if meta else None)


@router.get("/groups/{group_id}/wishlist", response_model=WishlistOut)
def my_wishlist(ctx: GroupCtx = Depends(group_ctx)):
    return _wishlist(ctx.db, ctx.group, ctx.user.id)


@router.post("/groups/{group_id}/wishlist/items", response_model=ItemOut, status_code=201)
def add_item(body: ItemIn, ctx: GroupCtx = Depends(group_ctx)):
    count = ctx.db.scalar(select(func.count()).select_from(WishlistItem).where(
        WishlistItem.group_id == ctx.group.id, WishlistItem.user_id == ctx.user.id))
    if count >= 30:
        raise HTTPException(422, "В вишлисте не больше 30 позиций")
    item = WishlistItem(group_id=ctx.group.id, user_id=ctx.user.id, title=body.title.strip(), comment=body.comment,
                        url=str(body.url) if body.url else None, price=body.price,
                        image_url=str(body.image_url) if body.image_url else None)
    ctx.db.add(item)
    ctx.db.commit()
    return _item_out(item, ctx.group.budget_max)


def _own_item(ctx: GroupCtx, item_id: str) -> WishlistItem:
    item = ctx.db.get(WishlistItem, item_id)
    if item is None or item.user_id != ctx.user.id or item.group_id != ctx.group.id:
        raise HTTPException(404, "Позиция не найдена")
    return item


@router.put("/groups/{group_id}/wishlist/items/{item_id}", response_model=ItemOut)
def update_item(item_id: str, body: ItemIn, ctx: GroupCtx = Depends(group_ctx)):
    item = _own_item(ctx, item_id)
    item.title, item.comment = body.title.strip(), body.comment
    item.url, item.price = (str(body.url) if body.url else None), body.price
    item.image_url = str(body.image_url) if body.image_url else None
    ctx.db.commit()
    return _item_out(item, ctx.group.budget_max)


@router.delete("/groups/{group_id}/wishlist/items/{item_id}", status_code=204)
def delete_item(item_id: str, ctx: GroupCtx = Depends(group_ctx)):
    ctx.db.delete(_own_item(ctx, item_id))
    ctx.db.commit()


@router.put("/groups/{group_id}/wishlist/meta", response_model=WishlistOut)
def put_meta(body: MetaIn, ctx: GroupCtx = Depends(group_ctx)):
    meta = ctx.db.get(WishlistMeta, (ctx.group.id, ctx.user.id)) or WishlistMeta(group_id=ctx.group.id, user_id=ctx.user.id)
    meta.do_not_give, meta.sizes = body.do_not_give, body.sizes
    ctx.db.add(meta)
    ctx.db.commit()
    return _wishlist(ctx.db, ctx.group, ctx.user.id)


@router.post("/groups/{group_id}/wishlist/copy-from/{source_group_id}", response_model=WishlistOut)
def copy_wishlist(source_group_id: str, ctx: GroupCtx = Depends(group_ctx)):
    db = ctx.db
    member = db.scalar(select(Membership).where(Membership.group_id == source_group_id, Membership.user_id == ctx.user.id))
    if member is None:
        raise HTTPException(404, "Группа не найдена")
    for i in db.scalars(select(WishlistItem).where(WishlistItem.group_id == source_group_id,
                                                   WishlistItem.user_id == ctx.user.id)).all():
        db.add(WishlistItem(group_id=ctx.group.id, user_id=ctx.user.id, title=i.title, comment=i.comment,
                            url=i.url, price=i.price, image_url=i.image_url))
    db.commit()
    return _wishlist(db, ctx.group, ctx.user.id)
