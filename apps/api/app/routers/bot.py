"""N1: Telegram webhook."""

import hmac

from fastapi import APIRouter, Header, HTTPException, Request

from app.integrations import bot
from app.core.config import get_settings

router = APIRouter(tags=["bot"], include_in_schema=False)


@router.post("/telegram/webhook/{secret}")
async def webhook(secret: str, request: Request, x_telegram_bot_api_secret_token: str | None = Header(None)):
    expected = get_settings().telegram_webhook_secret
    if not expected or not hmac.compare_digest(secret, expected) or \
            not hmac.compare_digest(x_telegram_bot_api_secret_token or "", expected):
        raise HTTPException(403, "forbidden")
    try:
        update = await request.json()
    except ValueError:
        return {"ok": True}
    bot.handle(update)
    return {"ok": True}
