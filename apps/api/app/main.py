import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from starlette.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import get_settings, production_errors
from sqlalchemy import inspect, text

from app.core.db import Base, engine
from app.services import notify
from app.routers import achievements, auth, bot, collab, cron, roster, delivery, feed, groups, links, me, organizer, ratings, santa, rescue, wishlist, recipient, chat, score, reveal

logging.basicConfig(level=logging.INFO)


def _add_missing_columns() -> None:
    """Hackathon-grade migration: add nullable columns that create_all skips on existing tables."""
    added = {
        "users": {"password_hash": "VARCHAR(200)"},
        "groups": {"template": "VARCHAR(20)", "previous_group_id": "VARCHAR(36)",
                   "repeat_relaxed": "BOOLEAN DEFAULT FALSE", "reassigned_count": "INTEGER DEFAULT 0"},
        "memberships": {"backup_ready": "BOOLEAN DEFAULT FALSE", "sitting_out": "BOOLEAN DEFAULT FALSE"},
        "wishlist_items": {"image_url": "VARCHAR(1000)"},
        "assignments": {"viewed_at": "TIMESTAMP WITH TIME ZONE", "ideas_at": "TIMESTAMP WITH TIME ZONE",
                        "wrapped_at": "TIMESTAMP WITH TIME ZONE",
                        "handover_hash": "VARCHAR(64)", "abandoned_at": "TIMESTAMP WITH TIME ZONE",
                        "rescued_at": "TIMESTAMP WITH TIME ZONE", "orphaned": "BOOLEAN DEFAULT FALSE"},
        "messages": {"kind": "VARCHAR(10) DEFAULT 'text'", "payload": "JSON"},
    }
    insp = inspect(engine)
    with engine.begin() as conn:
        for table, cols in added.items():
            have = {c["name"] for c in insp.get_columns(table)}
            for name, ddl in cols.items():
                if name not in have:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}"))


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(engine)
    _add_missing_columns()
    scheduler = None
    if get_settings().scheduler_enabled:
        from app.core.scheduler import start

        scheduler = start()
    yield
    if scheduler:
        scheduler.shutdown(wait=False)


def create_app() -> FastAPI:
    s = get_settings()
    errors = production_errors(s)
    if errors:
        raise RuntimeError("Unsafe production settings:\n- " + "\n- ".join(errors))
    app = FastAPI(title="SantaMatch API", version="0.1.0", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[o.strip() for o in s.cors_origins.split(",") if o.strip()],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    for r in (auth.router, me.router, groups.router, wishlist.router, recipient.router, chat.router, score.router, reveal.router, santa.router, organizer.router, feed.router,
              collab.router, delivery.router, links.router, bot.router, rescue.router, achievements.router, ratings.router, cron.router, roster.router):
        app.include_router(r)

    @app.middleware("http")
    async def deliver_before_responding(request: Request, call_next):
        # Serverless hosts stop background threads after the response: notifications finish first (spec 035, 036).
        pending = notify.start_request()
        response = await call_next(request)
        await run_in_threadpool(notify.wait_for_deliveries, pending)
        return response

    @app.get("/health")
    def health():
        return {"ok": True}

    return app


app = create_app()
