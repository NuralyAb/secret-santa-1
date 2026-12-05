"""Profile (M1), gift profile (F1), account deletion (M10)."""

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, HttpUrl
from sqlalchemy.orm import Session

from app.services import achievements
from app.services import profile as gp
from app.core.db import get_db
from app.models import GiftProfile, User
from app.core.security import COOKIE, current_user, hash_password, verify_password
from app.services.account import delete_account

router = APIRouter(tags=["me"])


class MeOut(BaseModel):
    id: str
    name: str
    avatar_url: str | None
    locale: str
    has_email: bool
    has_telegram: bool
    has_gift_profile: bool
    has_password: bool


def _me(user: User, db: Session) -> MeOut:
    return MeOut(
        id=user.id, name=user.name, avatar_url=user.avatar_url, locale=user.locale,
        has_email=bool(user.email), has_telegram=bool(user.telegram_id),
        has_gift_profile=db.get(GiftProfile, user.id) is not None,
        has_password=bool(user.password_hash),
    )


@router.get("/me", response_model=MeOut)
def get_me(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return _me(user, db)


class MePatch(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=80)
    avatar_url: HttpUrl | None = None
    locale: str | None = Field(None, pattern="^(ru|en|kk)$")


@router.patch("/me", response_model=MeOut)
def patch_me(body: MePatch, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if body.name is not None:
        user.name = body.name.strip()
    if body.avatar_url is not None:
        user.avatar_url = str(body.avatar_url)
    if body.locale is not None:
        user.locale = body.locale
    db.commit()
    return _me(user, db)


class PasswordIn(BaseModel):
    password: str = Field(min_length=8, max_length=128)
    current_password: str | None = Field(None, max_length=128)


class PasswordOut(BaseModel):
    token: str


@router.put("/me/password", response_model=PasswordOut)
def set_password(body: PasswordIn, response: Response, user: User = Depends(current_user),
                 db: Session = Depends(get_db)):
    """Spec 001, AC 11: changing the password signs out other sessions."""
    if user.password_hash and not verify_password(body.current_password or "", user.password_hash):
        raise HTTPException(400, "Текущий пароль неверный")
    if not user.email:
        raise HTTPException(409, "Сначала привяжите почту: пароль работает только со входом по почте")
    user.password_hash = hash_password(body.password)
    user.token_version += 1
    db.commit()
    from app.routers.auth import _issue
    return PasswordOut(token=_issue(response, user, False).token)


@router.delete("/me", status_code=204)
def delete_me(response: Response, user: User = Depends(current_user), db: Session = Depends(get_db)):
    delete_account(db, user)
    response.delete_cookie(COOKIE)


@router.get("/profile/questions")
def questions():
    return {"questions": gp.QUESTIONS, "archetypes": gp.ARCHETYPES, "axes": gp.AXES}


class GiftProfileIn(BaseModel):
    answers: dict
    visible_to_santa: bool = True


class GiftProfileOut(BaseModel):
    archetype: str
    archetype_label: str
    axes: dict[str, int]
    interests: list[str]
    taboo: list[str]
    answers: dict
    visible_to_santa: bool


def _out(p: GiftProfile) -> GiftProfileOut:
    return GiftProfileOut(
        archetype=p.archetype, archetype_label=gp.ARCHETYPES[p.archetype], axes=p.axes,
        interests=p.interests, taboo=p.taboo, answers=p.answers, visible_to_santa=p.visible_to_santa,
    )


@router.put("/me/gift-profile", response_model=GiftProfileOut)
def put_gift_profile(body: GiftProfileIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    try:
        result = gp.compute(body.answers)
    except gp.ProfileError as e:
        raise HTTPException(422, str(e))
    p = db.get(GiftProfile, user.id) or GiftProfile(user_id=user.id)
    p.answers, p.axes, p.archetype = result["answers"], result["axes"], result["archetype"]
    p.interests, p.taboo, p.visible_to_santa = result["interests"], result["taboo"], body.visible_to_santa
    db.add(p)
    db.flush()
    achievements.award(db, user.id, "quiz")
    db.commit()
    return _out(p)


@router.get("/me/gift-profile", response_model=GiftProfileOut)
def get_gift_profile(user: User = Depends(current_user), db: Session = Depends(get_db)):
    p = db.get(GiftProfile, user.id)
    if p is None:
        raise HTTPException(404, "Профиль еще не заполнен")
    return _out(p)


@router.post("/profile/preview")
def preview(body: GiftProfileIn):
    """Score answers before sign-up (the quiz runs before registration)."""
    try:
        r = gp.compute(body.answers)
    except gp.ProfileError as e:
        raise HTTPException(422, str(e))
    return {k: r[k] for k in ("archetype", "archetype_label", "axes", "interests", "taboo")}
