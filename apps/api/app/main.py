import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import get_settings
from sqlalchemy import inspect, text

from .db import Base, engine
from .routers import auth, groups, me, pairs

logging.basicConfig(level=logging.INFO)


def _add_missing_columns() -> None:
    """Hackathon-grade migration: add nullable columns that create_all skips on existing tables."""
    added = {"users": {"password_hash": "VARCHAR(200)"}}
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
        from .scheduler import start

        scheduler = start()
    yield
    if scheduler:
        scheduler.shutdown(wait=False)


def create_app() -> FastAPI:
    s = get_settings()
    app = FastAPI(title="SantaMatch API", version="0.1.0", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[o.strip() for o in s.cors_origins.split(",") if o.strip()],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    for r in (auth.router, me.router, groups.router, pairs.router):
        app.include_router(r)

    @app.get("/health")
    def health():
        return {"ok": True}

    return app


app = create_app()
