"""Scheduled jobs over HTTP, for hosts without a long-running process (Vercel Cron).

The in-process scheduler (app/core/scheduler.py) runs the same jobs; turn it off with SCHEDULER_ENABLED=false
when these endpoints are used. Every job is safe to run more often than planned.
"""

import hmac

from fastapi import APIRouter, Header, HTTPException

from app.core.config import get_settings
from app.core.scheduler import FREQUENT, HOURLY, run_job

router = APIRouter(prefix="/cron", tags=["cron"], include_in_schema=False)


def _check(authorization: str | None) -> None:
    secret = get_settings().cron_secret
    if not secret or not hmac.compare_digest(authorization or "", f"Bearer {secret}"):
        raise HTTPException(404, "Not found")


def _run_all(jobs) -> dict:
    for job in jobs:
        run_job(job)  # a failing job is logged and does not stop the others
    return {"ran": [j.__name__ for j in jobs]}


@router.get("/frequent")
def frequent(authorization: str | None = Header(None)):
    """Auto draw and delivery steps: every few minutes where the plan allows, at least daily."""
    _check(authorization)
    return _run_all(FREQUENT)


@router.get("/hourly")
def hourly(authorization: str | None = Header(None)):
    """Reminders, photo cleanup, gifts at risk, achievements, rating nudges, address purge."""
    _check(authorization)
    return _run_all(HOURLY)
