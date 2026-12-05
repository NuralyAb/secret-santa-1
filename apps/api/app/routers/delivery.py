"""N11: hidden delivery. The address goes to its owner and the provider only (4.1)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.integrations import delivery as dl
from app.services import notify
from app.core.deps import GroupCtx, group_ctx
from app.models import Delivery, DeliveryAddress, User
from app.services.groups import group_link

router = APIRouter(tags=["delivery"])


class AddressIn(BaseModel):
    city: str = Field(min_length=1, max_length=80)
    address: str = Field(min_length=3, max_length=300)
    phone: str = Field(min_length=5, max_length=30)
    note: str | None = Field(None, max_length=300)


class AddressOut(AddressIn):
    pass


@router.get("/groups/{group_id}/delivery-address", response_model=AddressOut | None)
def get_address(ctx: GroupCtx = Depends(group_ctx)):
    row = ctx.db.get(DeliveryAddress, (ctx.group.id, ctx.user.id))
    data = dl.decrypt(row.data_enc) if row else None
    return AddressOut(**data) if data else None


@router.put("/groups/{group_id}/delivery-address", response_model=AddressOut)
def put_address(body: AddressIn, ctx: GroupCtx = Depends(group_ctx)):
    row = ctx.db.get(DeliveryAddress, (ctx.group.id, ctx.user.id)) or \
        DeliveryAddress(group_id=ctx.group.id, user_id=ctx.user.id)
    row.data_enc = dl.encrypt(body.model_dump())
    ctx.db.add(row)
    ctx.db.commit()
    return body


@router.delete("/groups/{group_id}/delivery-address", status_code=204)
def delete_address(ctx: GroupCtx = Depends(group_ctx)):
    row = ctx.db.get(DeliveryAddress, (ctx.group.id, ctx.user.id))
    if row:
        ctx.db.delete(row)
        ctx.db.commit()


class DeliveryView(BaseModel):
    status: str
    tracking: str


class DeliveryOut(BaseModel):
    outgoing: DeliveryView | None  # as Santa
    address_ready: bool | None  # as Santa: only whether the receiver left an address
    incoming: DeliveryView | None  # as receiver: no Santa in here
    my_address: bool


def _view(d: Delivery | None) -> DeliveryView | None:
    return DeliveryView(status=d.status, tracking=d.tracking) if d else None


@router.get("/groups/{group_id}/delivery", response_model=DeliveryOut)
def delivery_state(ctx: GroupCtx = Depends(group_ctx)):
    db, g = ctx.db, ctx.group
    out = DeliveryOut(outgoing=None, address_ready=None, incoming=None,
                      my_address=db.get(DeliveryAddress, (g.id, ctx.user.id)) is not None)
    if g.status == "open":
        return out
    try:
        mine = ctx.as_giver()
        out.outgoing = _view(db.scalar(select(Delivery).where(Delivery.assignment_id == mine.id)))
        out.address_ready = db.get(DeliveryAddress, (g.id, mine.receiver_id)) is not None
    except HTTPException:
        pass
    try:
        inc = ctx.as_receiver()
        out.incoming = _view(db.scalar(select(Delivery).where(Delivery.assignment_id == inc.id)))
    except HTTPException:
        pass
    return out


class SendIn(BaseModel):
    size: str = Field("S", pattern="^(S|M|L)$")


@router.post("/groups/{group_id}/delivery", response_model=DeliveryView, status_code=201)
def send_gift(body: SendIn, ctx: GroupCtx = Depends(group_ctx)):
    a = ctx.as_giver()
    db, g = ctx.db, ctx.group
    row = db.get(DeliveryAddress, (g.id, a.receiver_id))
    address = dl.decrypt(row.data_enc) if row else None
    if not address:
        raise HTTPException(409, "Подопечный еще не указал адрес. Спросите его в чате, не называя себя.")
    prov = dl.provider()
    tracking = prov.create(address, body.size)  # the address leaves the server only here
    d = Delivery(assignment_id=a.id, provider=prov.name, tracking=tracking, size=body.size)
    db.add(d)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Доставка уже оформлена")
    receiver = db.get(User, a.receiver_id)
    notify.notify(db, receiver, "gift_on_way", a.id,
                  notify.t(receiver.locale, "gift_on_way", title=g.title, tracking=tracking), group_link(g))
    db.commit()
    return _view(d)
