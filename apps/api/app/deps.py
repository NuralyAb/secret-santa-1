from dataclasses import dataclass

from fastapi import Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import get_db
from .models import Assignment, Group, Membership, User
from .security import current_user


@dataclass
class GroupCtx:
    group: Group
    membership: Membership
    user: User
    db: Session

    @property
    def is_organizer(self) -> bool:
        return self.group.organizer_id == self.user.id

    def require_organizer(self) -> None:
        if not self.is_organizer:
            raise HTTPException(403, "Это может сделать только организатор")

    def require_drawn(self) -> None:
        if self.group.status == "open":
            raise HTTPException(409, "Жеребьевка еще не проведена")

    def as_giver(self) -> Assignment:
        """The only way to reach a pair: as its giver (constitution 1.2)."""
        self.require_drawn()
        a = self.db.scalar(
            select(Assignment).where(Assignment.group_id == self.group.id, Assignment.giver_id == self.user.id)
        )
        if a is None:
            raise HTTPException(404, "Вы не участвовали в этой жеребьевке")
        return a

    def as_receiver(self) -> Assignment:
        """Internal use only: never expose giver_id from this object."""
        self.require_drawn()
        a = self.db.scalar(
            select(Assignment).where(Assignment.group_id == self.group.id, Assignment.receiver_id == self.user.id)
        )
        if a is None:
            raise HTTPException(404, "Вы не участвовали в этой жеребьевке")
        return a


def group_ctx(group_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)) -> GroupCtx:
    group = db.get(Group, group_id)
    membership = None
    if group is not None:
        membership = db.scalar(
            select(Membership).where(Membership.group_id == group_id, Membership.user_id == user.id)
        )
    if group is None or membership is None:
        raise HTTPException(404, "Группа не найдена")
    return GroupCtx(group=group, membership=membership, user=user, db=db)
