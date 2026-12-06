"""Spec 008-notifications. Texts never contain pair names (constitution 1.1)."""

from __future__ import annotations

import logging
import os
from concurrent.futures import wait
from contextvars import ContextVar
from concurrent.futures import ThreadPoolExecutor

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import NotificationLog, User

log = logging.getLogger("santamatch.notify")
_pool = ThreadPoolExecutor(max_workers=8)
# On serverless hosts the request waits for its deliveries (see wait_for_deliveries); they still run in parallel.
_pending: ContextVar[list | None] = ContextVar("notify_pending", default=None)


def _sync_mode() -> bool:
    return get_settings().notify_sync or bool(os.environ.get("VERCEL"))


def submit(fn, *args) -> None:
    """Run a delivery in the background; in sync mode the current request will wait for it."""
    fut = _pool.submit(fn, *args)
    if _sync_mode():
        pending = _pending.get()
        if pending is None:
            fut.result()
        else:
            pending.append(fut)


def start_request() -> list:
    pending: list = []
    _pending.set(pending)
    return pending


def wait_for_deliveries(pending: list, timeout: float = 50) -> None:
    if pending:
        wait(pending, timeout=timeout)

TEXTS = {
    "ru": {
        "achievement": "У вас новый значок в SantaMatch. Откройте профиль, чтобы посмотреть.",
        "rated_gift": 'Ваш подопечный в группе "{title}" оценил подарок. Откройте группу, чтобы посмотреть.',
        "rated_help": 'Ваш Тайный Санта в группе "{title}" поблагодарил вас за подсказки.',
        "drawn": 'Жеребьевка в группе "{title}" прошла. Узнайте, кому вы дарите.',
        "draw_failed": 'Автожеребьевка в группе "{title}" не прошла: {reason}',
        "msg_from_santa": 'Новое сообщение от Тайного Санты в группе "{title}".',
        "msg_from_recipient": 'Новое сообщение от вашего подопечного в группе "{title}".',
        "gift_soon": 'До вручения подарков в группе "{title}" осталось {days} дн. Бюджет: {budget}.',
        "budget_changed": 'Организатор изменил бюджет группы "{title}": {budget}.',
        "login": "Код для входа в SantaMatch: {code}. Или откройте ссылку: {link}. Срок действия 15 минут.",
        "login_subject": "Вход в SantaMatch",
        "open_app": "Открыть",
        "nudge_wishlist": 'Организатор группы "{title}" напоминает: добавьте пару идей в вишлист, Санте будет проще.',
        "nudge_profile": 'Организатор группы "{title}" напоминает: пройдите анкету за минуту, это подсказка вашему Санте.',
        "nudge_bought": 'До вручения в группе "{title}" осталось {days} дн. Самое время купить подарок. Бюджет: {budget}.',
        "repeat_added": 'Вас добавили в новую игру "{title}". Бюджет {budget}. Если не участвуете, выйдите из группы до жеребьевки.',
        "gift_on_way": 'Вам едет подарок от Тайного Санты в группе "{title}". Трек: {tracking}.',
        "gift_handed": 'Ваш подопечный в группе "{title}" получил подарок.',
        "bot_welcome": "Привет! Это SantaMatch: Тайный Санта без хаоса в чатах. Откройте приложение, чтобы создать группу или вступить по приглашению.",
        "bot_join": "Вас пригласили в Тайного Санту. Нажмите кнопку, чтобы вступить.",
        "bot_help": "Я присылаю результаты жеребьевки, сообщения от Санты и напоминания. Все остальное в приложении.",
        "bot_join_btn": "Вступить",
        "backup_needed": 'Нужна ваша помощь в группе "{title}": один участник ждет подарок. Бюджет {budget}. Откройте группу, чтобы посмотреть его вишлист.',
        "at_risk": 'В группе "{title}" подарков под угрозой: {n}. Откройте группу, чтобы передать их запасным Сантам.',
        "receiver_changed": 'В группе "{title}" у вас новый получатель. Откройте группу, чтобы посмотреть.',
        "receiver_left_bought": 'Ваш получатель в группе "{title}" вышел из игры. Подарок можно передать ему лично или оставить себе. У вас новый получатель, откройте группу.',
        "receiver_left_backup": 'Ваш получатель в группе "{title}" вышел из игры. Вы в списке запасных Сант на случай, если кому-то понадобится помощь.',
    },
    "en": {
        "achievement": "You earned a new badge in SantaMatch. Open your profile to see it.",
        "rated_gift": 'Your giftee in "{title}" rated your gift. Open the group to see it.',
        "rated_help": 'Your Secret Santa in "{title}" thanked you for the hints.',
        "drawn": 'The draw in "{title}" is done. See who you are gifting.',
        "draw_failed": 'Automatic draw in "{title}" failed: {reason}',
        "msg_from_santa": 'New message from your Secret Santa in "{title}".',
        "msg_from_recipient": 'New message from your giftee in "{title}".',
        "gift_soon": '{days} day(s) left until gift day in "{title}". Budget: {budget}.',
        "budget_changed": 'The organizer changed the budget of "{title}": {budget}.',
        "login": "Your SantaMatch login code: {code}. Or open the link: {link}. Valid for 15 minutes.",
        "login_subject": "Sign in to SantaMatch",
        "open_app": "Open",
        "nudge_wishlist": 'The organizer of "{title}" reminds you to add a few ideas to your wishlist.',
        "nudge_profile": 'The organizer of "{title}" reminds you to take the one-minute quiz. It helps your Santa.',
        "nudge_bought": '{days} day(s) left in "{title}". Time to buy the gift. Budget: {budget}.',
        "repeat_added": 'You were added to a new game "{title}". Budget {budget}. Leave the group before the draw if you are out.',
        "gift_on_way": 'A gift from your Secret Santa in "{title}" is on its way. Tracking: {tracking}.',
        "gift_handed": 'Your giftee in "{title}" received the gift.',
        "bot_welcome": "Hi! This is SantaMatch: Secret Santa without chat chaos. Open the app to create a group or join by invite.",
        "bot_join": "You are invited to a Secret Santa. Tap the button to join.",
        "bot_help": "I send draw results, messages from your Santa and reminders. Everything else is in the app.",
        "bot_join_btn": "Join",
        "backup_needed": 'Your help is needed in "{title}": someone is waiting for a gift. Budget {budget}. Open the group to see their wishlist.',
        "at_risk": 'Gifts at risk in "{title}": {n}. Open the group to hand them to backup Santas.',
        "receiver_changed": 'You have a new giftee in "{title}". Open the group to see who.',
        "receiver_left_bought": 'Your giftee in "{title}" left the game. You can give them the gift in person or keep it. You have a new giftee, open the group.',
        "receiver_left_backup": 'Your giftee in "{title}" left the game. You are on the backup Santa list in case someone needs help.',
    },
    "kk": {
        "achievement": "SantaMatch-та жаңа белгі алдыңыз. Көру үшін профильді ашыңыз.",
        "rated_gift": '"{title}" тобындағы сыйлық алушыңыз сыйлықты бағалады. Көру үшін топты ашыңыз.',
        "rated_help": '"{title}" тобындағы Құпия Сантаңыз кеңестеріңіз үшін алғыс айтты.',
        "drawn": '"{title}" тобында жеребе тартылды. Кімге сыйлық беретініңізді біліңіз.',
        "draw_failed": '"{title}" тобында автоматты жеребе өтпеді: {reason}',
        "msg_from_santa": '"{title}" тобында Құпия Сантадан жаңа хабарлама.',
        "msg_from_recipient": '"{title}" тобында сыйлық алушыңыздан жаңа хабарлама.',
        "gift_soon": '"{title}" тобында сыйлық беруге {days} күн қалды. Бюджет: {budget}.',
        "budget_changed": 'Ұйымдастырушы "{title}" тобының бюджетін өзгертті: {budget}.',
        "login": "SantaMatch-қа кіру коды: {code}. Немесе сілтемені ашыңыз: {link}. 15 минут жарамды.",
        "login_subject": "SantaMatch-қа кіру",
        "open_app": "Ашу",
        "nudge_wishlist": '"{title}" тобының ұйымдастырушысы еске салады: тілектер тізіміне бірнеше идея қосыңыз.',
        "nudge_profile": '"{title}" тобының ұйымдастырушысы еске салады: бір минуттық сауалнамадан өтіңіз, бұл Сантаңызға көмектеседі.',
        "nudge_bought": '"{title}" тобында сыйлық беруге {days} күн қалды. Сыйлық сатып алатын уақыт. Бюджет: {budget}.',
        "repeat_added": 'Сізді "{title}" жаңа ойынына қосты. Бюджет {budget}. Қатыспасаңыз, жеребеге дейін топтан шығыңыз.',
        "gift_on_way": '"{title}" тобында Құпия Сантадан сыйлық келе жатыр. Трек: {tracking}.',
        "gift_handed": '"{title}" тобындағы сыйлық алушыңыз сыйлықты алды.',
        "bot_welcome": "Сәлем! Бұл SantaMatch: чаттағы шатасусыз Құпия Санта. Топ құру немесе шақыру арқылы кіру үшін қосымшаны ашыңыз.",
        "bot_join": "Сізді Құпия Сантаға шақырды. Қосылу үшін батырманы басыңыз.",
        "bot_help": "Мен жеребе нәтижесін, Сантаның хабарламаларын және еске салғыштарды жіберемін. Қалғанының бәрі қосымшада.",
        "bot_join_btn": "Қосылу",
        "backup_needed": '"{title}" тобында көмегіңіз керек: бір қатысушы сыйлық күтіп отыр. Бюджет {budget}. Оның тілектер тізімін көру үшін топты ашыңыз.',
        "at_risk": '"{title}" тобында қауіп төнген сыйлықтар: {n}. Оларды қосалқы Санталарға беру үшін топты ашыңыз.',
        "receiver_changed": '"{title}" тобында сізде жаңа сыйлық алушы бар. Көру үшін топты ашыңыз.',
        "receiver_left_bought": '"{title}" тобындағы сыйлық алушыңыз ойыннан шықты. Сыйлықты оған жеке беруге немесе өзіңізге қалдыруға болады. Сізде жаңа сыйлық алушы бар, топты ашыңыз.',
        "receiver_left_backup": '"{title}" тобындағы сыйлық алушыңыз ойыннан шықты. Біреуге көмек керек болса, сіз қосалқы Санталар тізіміндесіз.',
    },
}


def t(locale: str, key: str, **kw) -> str:
    table = TEXTS.get(locale) or TEXTS["ru"]
    return table.get(key, TEXTS["ru"][key]).format(**kw)


def fmt_budget(group) -> str:
    return f"{group.budget_min:,}-{group.budget_max:,} {group.currency}".replace(",", " ")


def _send_telegram(chat_id: int, text: str, url: str | None, button: str | None = None) -> None:
    s = get_settings()
    payload: dict = {"chat_id": chat_id, "text": text}
    if url:
        payload["reply_markup"] = {"inline_keyboard": [[{"text": button or t("ru", "open_app"), "web_app": {"url": url}}]]}
    httpx.post(f"https://api.telegram.org/bot{s.telegram_bot_token}/sendMessage", json=payload, timeout=10)


def send_email(to: str, subject: str, text: str) -> None:
    s = get_settings()
    if s.mail_driver == "resend" and s.resend_api_key:
        httpx.post(
            "https://api.resend.com/emails",
            headers={"Authorization": f"Bearer {s.resend_api_key}"},
            json={"from": s.mail_from, "to": [to], "subject": subject, "text": text},
            timeout=10,
        )
    else:
        log.warning("EMAIL to=%s subject=%s\n%s", to, subject, text)


def _deliver(user_id: str, telegram_id: int | None, email: str | None, text: str, url: str | None) -> None:
    s = get_settings()
    try:
        if telegram_id and s.telegram_bot_token:
            _send_telegram(telegram_id, text, url)
        elif email:
            send_email(email, "SantaMatch", f"{text}\n\n{url or s.public_web_url}")
        else:
            log.info("NOTIFY user=%s: %s", user_id, text)
    except Exception:  # a channel failure must not break the main action (spec 008, AC 3)
        log.exception("notification delivery failed for user %s", user_id)


def notify(db: Session, user: User, kind: str, ref: str, text: str, url: str | None = None) -> bool:
    """Log once per (user, kind, ref) and deliver in the background. Returns False on duplicate."""
    if user.deleted_at:
        return False
    exists = db.scalar(
        select(NotificationLog.id).where(
            NotificationLog.user_id == user.id, NotificationLog.kind == kind, NotificationLog.ref == ref
        )
    )
    if exists:
        return False
    db.add(NotificationLog(user_id=user.id, kind=kind, ref=ref, text=text))
    db.flush()
    submit(_deliver, user.id, user.telegram_id, user.email, text, url)
    return True
