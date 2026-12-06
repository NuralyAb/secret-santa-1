"""Spec 001-auth."""

import secrets
import time
from collections import defaultdict, deque
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from sqlalchemy.orm import object_session

from app.services import roster
from app.services import notify
from app.core.config import get_settings
from app.core.db import aware, get_db, utcnow
from app.models import EmailLogin, User
from app.core.security import (
    COOKIE,
    TelegramAuthError,
    create_token,
    hash_password,
    sha256,
    verify_password,
    verify_telegram_init_data,
)

router = APIRouter(prefix="/auth", tags=["auth"])
MAX_CODE_ATTEMPTS = 5
LOCALES = {"ru", "en", "kk"}
MAX_PASSWORD_FAILS = 10
LOCK_SECONDS = 15 * 60
_fails: dict[str, deque] = defaultdict(deque)  # per process; enough for one API instance


class TokenOut(BaseModel):
    token: str
    user_id: str
    is_new: bool


def _issue(response: Response, user: User, is_new: bool) -> TokenOut:
    db = object_session(user)
    if db is not None:
        roster.claim(db, user)  # spec 036: invited by the organizer's list, joined on first sign-in
    token = create_token(user)
    s = get_settings()
    response.set_cookie(
        COOKIE, token, httponly=True, samesite="lax", secure=s.public_web_url.startswith("https"),
        max_age=s.jwt_ttl_days * 86400,
    )
    return TokenOut(token=token, user_id=user.id, is_new=is_new)


class TelegramIn(BaseModel):
    init_data: str


@router.post("/telegram", response_model=TokenOut)
def telegram_login(body: TelegramIn, response: Response, db: Session = Depends(get_db)):
    try:
        tg = verify_telegram_init_data(body.init_data, get_settings().telegram_bot_token)
    except TelegramAuthError:
        raise HTTPException(401, "Не удалось проверить вход через Telegram")
    tg_id = int(tg["id"])
    user = db.scalar(select(User).where(User.telegram_id == tg_id))
    is_new = user is None
    if is_new:
        name = " ".join(filter(None, [tg.get("first_name"), tg.get("last_name")])).strip() or "Участник"
        locale = tg.get("language_code", "ru")[:2]
        user = User(name=name[:80], telegram_id=tg_id, avatar_url=tg.get("photo_url"),
                    locale=locale if locale in LOCALES else "ru")
        db.add(user)
        db.commit()
    return _issue(response, user, is_new)


class EmailStartIn(BaseModel):
    email: EmailStr
    locale: str = "ru"


class EmailStartOut(BaseModel):
    sent: bool
    dev_code: str | None = None


@router.post("/email/start", response_model=EmailStartOut)
def email_start(body: EmailStartIn, db: Session = Depends(get_db)):
    s = get_settings()
    email = body.email.lower()
    token = secrets.token_urlsafe(32)
    code = f"{secrets.randbelow(1_000_000):06d}"
    db.add(EmailLogin(email=email, token_hash=sha256(token), code_hash=sha256(f"{email}:{code}"),
                      expires_at=utcnow() + timedelta(minutes=15)))
    db.commit()
    link = f"{s.public_web_url}/login?token={token}"
    locale = body.locale if body.locale in LOCALES else "ru"
    notify.send_email(email, notify.t(locale, "login_subject"), notify.t(locale, "login", code=code, link=link))
    return EmailStartOut(sent=True, dev_code=code if s.dev_login else None)


class EmailVerifyIn(BaseModel):
    token: str | None = None
    email: EmailStr | None = None
    code: str | None = None
    locale: str = "ru"

    @field_validator("code")
    @classmethod
    def digits(cls, v):
        if v is not None and (len(v) != 6 or not v.isdigit()):
            raise ValueError("Код состоит из 6 цифр")
        return v


@router.post("/email/verify", response_model=TokenOut)
def email_verify(body: EmailVerifyIn, response: Response, db: Session = Depends(get_db)):
    now = utcnow()
    login: EmailLogin | None = None
    if body.token:
        login = db.scalar(select(EmailLogin).where(EmailLogin.token_hash == sha256(body.token)))
    elif body.email and body.code:
        email = body.email.lower()
        login = db.scalar(
            select(EmailLogin).where(EmailLogin.email == email, EmailLogin.used_at.is_(None))
            .order_by(EmailLogin.created_at.desc())
        )
        if login and login.code_hash != sha256(f"{email}:{body.code}"):
            login.attempts += 1
            if login.attempts >= MAX_CODE_ATTEMPTS:
                login.used_at = now
            db.commit()
            raise HTTPException(400, "Неверный код")
    else:
        raise HTTPException(422, "Нужна ссылка или почта с кодом")

    if login is None or login.used_at is not None or aware(login.expires_at) < now:
        raise HTTPException(400, "Ссылка или код недействительны. Запросите новый.")
    login.used_at = now
    user = db.scalar(select(User).where(User.email == login.email))
    is_new = user is None
    if is_new:
        locale = body.locale if body.locale in LOCALES else "ru"
        user = User(name=login.email.split("@")[0][:80], email=login.email, locale=locale)
        db.add(user)
    db.commit()
    return _issue(response, user, is_new)


class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    name: str = Field(min_length=1, max_length=80)
    locale: str = "ru"


class PasswordLoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


@router.post("/register", response_model=TokenOut, status_code=201)
def register(body: RegisterIn, response: Response, db: Session = Depends(get_db)):
    email = body.email.lower()
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(409, "Эта почта уже зарегистрирована. Войдите по паролю или по коду из письма.")
    user = User(name=body.name.strip(), email=email, password_hash=hash_password(body.password),
                locale=body.locale if body.locale in LOCALES else "ru")
    db.add(user)
    db.commit()
    return _issue(response, user, True)


@router.post("/login", response_model=TokenOut)
def password_login(body: PasswordLoginIn, response: Response, db: Session = Depends(get_db)):
    email = body.email.lower()
    now = time.monotonic()
    fails = _fails[email]
    while fails and now - fails[0] > LOCK_SECONDS:
        fails.popleft()
    if len(fails) >= MAX_PASSWORD_FAILS:
        raise HTTPException(429, "Слишком много попыток. Подождите 15 минут или войдите по коду из письма.")
    user = db.scalar(select(User).where(User.email == email, User.deleted_at.is_(None)))
    if not verify_password(body.password, user.password_hash if user else None):
        fails.append(now)
        raise HTTPException(401, "Неверная почта или пароль")
    fails.clear()
    return _issue(response, user, False)


@router.post("/logout", status_code=204)
def logout(response: Response):
    response.delete_cookie(COOKIE)
