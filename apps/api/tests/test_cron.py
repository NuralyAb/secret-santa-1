"""Scheduled jobs over HTTP for serverless hosts, and the hosted Postgres URL fix."""

from app.core.config import get_settings
from app.core.db import normalize_url


def test_cron_needs_the_secret(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "cron_secret", "")
    assert client.get("/cron/frequent").status_code == 404  # off unless a secret is set
    monkeypatch.setattr(get_settings(), "cron_secret", "s3cret-value-for-cron")
    assert client.get("/cron/frequent").status_code == 404
    assert client.get("/cron/hourly", headers={"Authorization": "Bearer wrong"}).status_code == 404


def test_cron_runs_jobs(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "cron_secret", "s3cret-value-for-cron")
    auth = {"Authorization": "Bearer s3cret-value-for-cron"}
    r = client.get("/cron/frequent", headers=auth)
    assert r.status_code == 200 and "auto_draw_due" in r.json()["ran"]
    r = client.get("/cron/hourly", headers=auth)
    assert r.status_code == 200 and "send_gift_reminders" in r.json()["ran"]


def test_hosted_postgres_url_gets_psycopg_driver():
    assert normalize_url("postgres://u:p@h/db?sslmode=require") == "postgresql+psycopg://u:p@h/db?sslmode=require"
    assert normalize_url("postgresql://u:p@h/db") == "postgresql+psycopg://u:p@h/db"
    assert normalize_url("postgresql+psycopg://u@h/db") == "postgresql+psycopg://u@h/db"
    assert normalize_url("sqlite://") == "sqlite://"


def test_settings_drop_pasted_newlines(monkeypatch):
    from app.core.config import Settings

    monkeypatch.setenv("PUBLIC_WEB_URL", "https://app.example.com\n")
    monkeypatch.setenv("OPENAI_API_KEY", " sk-test\r\n")
    s = Settings()
    assert s.public_web_url == "https://app.example.com" and s.openai_api_key == "sk-test"
