# M1. Регистрация и вход

## Истории

- Как пользователь Telegram, я открываю Mini App и сразу вхожу без пароля.
- Как пользователь без Telegram, я ввожу почту, получаю ссылку или 6-значный код и вхожу.
- Как пользователь, я задаю имя и аватар в профиле.

## Решения

- Mini App: клиент отправляет `initData`, сервер проверяет HMAC-SHA256 с ключом `HMAC_SHA256("WebAppData", BOT_TOKEN)` и `auth_date` не старше 24 часов.
- Почта: `POST /auth/email/start` создает одноразовый токен (ссылка) и код из 6 цифр, хранит только SHA-256, срок 15 минут. `POST /auth/email/verify` принимает токен или пару почта + код.
- Сессия: JWT (HS256), 30 дней. Веб: httpOnly cookie `session`. Mini App: заголовок `Authorization: Bearer`.
- В режиме разработки (`MAIL_DRIVER=console`) письмо печатается в лог, а код возвращается в ответе только при `DEV_LOGIN=true`.

## Критерии приемки

1. Given валидный initData, When `POST /auth/telegram`, Then 200 и токен; пользователь создан с именем и аватаром из Telegram.
2. Given initData с измененным полем, When `POST /auth/telegram`, Then 401.
3. Given initData старше 24 часов, Then 401.
4. Given почта, When start и verify с верным кодом, Then 200 и токен; повторный verify тем же кодом дает 400.
5. Given неверный код 5 раз подряд, Then код аннулируется.
6. Given токен, When `GET /me`, Then имя, аватар, язык; When `PATCH /me` с новым именем, Then имя изменено.
