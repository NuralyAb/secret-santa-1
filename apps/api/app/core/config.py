from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "sqlite:///./santamatch.db"
    jwt_secret: str = "dev-secret-change-me"  # noqa: S105  local default, production sets JWT_SECRET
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

    delivery_key: str = ""  # Fernet key; empty means derived from jwt_secret (dev only)
    delivery_provider: str = "mock"

    upload_dir: str = "./uploads"
    scheduler_enabled: bool = True
    gift_scores_per_day: int = 5


@lru_cache
def get_settings() -> Settings:
    return Settings()
