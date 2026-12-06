from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", str_strip_whitespace=True)  # values pasted into hosting dashboards often end in a newline

    database_url: str = "sqlite:///./santamatch.db"
    jwt_secret: str = "dev-secret-change-me"  # noqa: S105  local default; production_errors() refuses it
    jwt_ttl_days: int = 30

    public_web_url: str = "http://localhost:5173"
    cors_origins: str = "http://localhost:5173"

    telegram_bot_token: str = ""
    telegram_bot_username: str = ""
    telegram_app_name: str = "app"
    telegram_webhook_secret: str = ""

    mail_driver: str = "console"  # console | resend
    resend_api_key: str = ""
    mail_from: str = "SantaMatch <noreply@example.com>"
    dev_login: bool = False

    anthropic_api_key: str = ""
    ai_model: str = "claude-opus-5-5"
    ai_timeout_seconds: float = 20.0
    ai_fast_model: str = "claude-haiku-5-5"  # anti-spoiler: short, cheap checks
    # auto: Claude when ANTHROPIC_API_KEY is set, else OpenAI when OPENAI_API_KEY is set
    ai_provider: str = "auto"  # auto | anthropic | openai
    openai_api_key: str = ""
    openai_model: str = "gpt-5.4-mini"
    openai_fast_model: str = "gpt-5.4-nano"

    delivery_key: str = ""  # Fernet key; empty means derived from jwt_secret (dev only)
    delivery_provider: str = "mock"

    upload_dir: str = "./uploads"
    scheduler_enabled: bool = True
    notify_sync: bool = False  # deliver inside the request; on by itself on Vercel, where threads stop after the response
    cron_secret: str = ""  # serverless hosts (Vercel Cron) call /cron/* with "Authorization: Bearer <secret>"
    gift_scores_per_day: int = 5


DEV_JWT_SECRET = "dev-secret-change-me"  # noqa: S105  public on purpose, refused in production


def is_production(s: Settings) -> bool:
    """Deployed means served over https or backed by a real database; local runs use http and SQLite."""
    return s.public_web_url.startswith("https://") or not s.database_url.startswith("sqlite")


def production_errors(s: Settings) -> list[str]:
    """Settings that must never reach production. The app refuses to start if any are found."""
    if not is_production(s):
        return []
    errors = []
    if s.jwt_secret == DEV_JWT_SECRET or len(s.jwt_secret) < 32:
        errors.append("JWT_SECRET is missing or shorter than 32 characters. "
                      "Generate one: python -c \"import secrets; print(secrets.token_urlsafe(48))\"")
    return errors


@lru_cache
def get_settings() -> Settings:
    return Settings()
