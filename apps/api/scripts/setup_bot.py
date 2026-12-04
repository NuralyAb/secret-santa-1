"""N1: set the bot webhook, commands and menu button.

Usage: TELEGRAM_BOT_TOKEN=... TELEGRAM_WEBHOOK_SECRET=... PUBLIC_API_URL=https://api.example.com \\
       PUBLIC_WEB_URL=https://app.example.com python scripts/setup_bot.py
"""

import os
import sys

import httpx

token = os.environ["TELEGRAM_BOT_TOKEN"]
secret = os.environ["TELEGRAM_WEBHOOK_SECRET"]
api_url = os.environ["PUBLIC_API_URL"].rstrip("/")
web_url = os.environ["PUBLIC_WEB_URL"].rstrip("/")
base = f"https://api.telegram.org/bot{token}"

calls = [
    ("setWebhook", {"url": f"{api_url}/telegram/webhook/{secret}", "secret_token": secret,
                    "allowed_updates": ["message"]}),
    ("setMyCommands", {"commands": [{"command": "start", "description": "Открыть SantaMatch"},
                                    {"command": "help", "description": "Что умеет бот"}]}),
    ("setChatMenuButton", {"menu_button": {"type": "web_app", "text": "SantaMatch", "web_app": {"url": web_url}}}),
]
ok = True
for method, payload in calls:
    r = httpx.post(f"{base}/{method}", json=payload, timeout=10).json()
    print(method, r.get("ok"), r.get("description", ""))
    ok &= bool(r.get("ok"))
sys.exit(0 if ok else 1)
