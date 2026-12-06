"""Corporate mode (spec 036): the organizer imports a list of colleagues."""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.core.deps import GroupCtx, group_ctx
from app.models import GroupInvite
from app.services import roster

router = APIRouter(tags=["roster"])


class RosterIn(BaseModel):
    text: str = Field(min_length=3, max_length=200_000)


class RosterResult(BaseModel):
    invited: int
    joined: int
    already: int
    duplicates: int
    invalid: list[str]
    invalid_count: int


class InviteOut(BaseModel):
    id: str
    email: str
    name: str | None
    department: str | None
    joined: bool


def _open_organizer(ctx: GroupCtx) -> None:
    ctx.require_organizer()
    if ctx.group.status != "open":
        raise HTTPException(409, "После жеребьевки приглашать нельзя")


@router.post("/groups/{group_id}/roster", response_model=RosterResult)
def import_roster(body: RosterIn, ctx: GroupCtx = Depends(group_ctx)):
    _open_organizer(ctx)
    result = roster.import_list(ctx.db, ctx.group, body.text)
    if not (result["invited"] or result["joined"] or result["already"] or result["duplicates"]):
        raise HTTPException(422, "В списке не нашлось ни одной почты. Одна строка: почта, имя, отдел.")
    return RosterResult(**result)


@router.get("/groups/{group_id}/roster", response_model=list[InviteOut])
def list_roster(ctx: GroupCtx = Depends(group_ctx)):
    ctx.require_organizer()
    rows = ctx.db.scalars(select(GroupInvite).where(GroupInvite.group_id == ctx.group.id)
                          .order_by(GroupInvite.joined_at.is_not(None), GroupInvite.created_at)).all()
    return [InviteOut(id=r.id, email=r.email, name=r.name, department=r.family_tag, joined=r.joined_at is not None)
            for r in rows]


@router.delete("/groups/{group_id}/roster/{invite_id}", status_code=204)
def cancel_invite(invite_id: str, ctx: GroupCtx = Depends(group_ctx)):
    _open_organizer(ctx)
    inv = ctx.db.get(GroupInvite, invite_id)
    if inv is None or inv.group_id != ctx.group.id:
        raise HTTPException(404, "Приглашение не найдено")
    if inv.joined_at is not None:
        raise HTTPException(409, "Участник уже в группе: удалите его из списка участников")
    ctx.db.delete(inv)
    ctx.db.commit()
