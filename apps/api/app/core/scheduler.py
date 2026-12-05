"""Auto draw at draw_at, gift-day reminders, photo cleanup, gifts at risk (specs 004, 008, 013, 028).

On start it also catches up on draws that were due while the service was down.
"""

import logging

from apscheduler.schedulers.background import BackgroundScheduler

from app.routers.ratings import notify_help_due
from app.services.achievements import award_due
from app.services.care import alert_at_risk
from app.core.db import SessionLocal
from app.services.jobs import (
    advance_deliveries,
    auto_draw_due,
    cleanup_photos,
    purge_delivery_addresses,
    send_gift_reminders,
)

log = logging.getLogger("santamatch.scheduler")


# Every minute: due draws and mock delivery steps. Every hour: the rest (N14 at risk, N17 achievements, N18 ratings).
FREQUENT = (auto_draw_due, advance_deliveries)
HOURLY = (send_gift_reminders, cleanup_photos, purge_delivery_addresses, alert_at_risk, award_due, notify_help_due)


def run_job(job):
    db = SessionLocal()
    try:
        return job(db)
    except Exception:
        log.exception("scheduled job %s failed", job.__name__)
        db.rollback()
        return None
    finally:
        db.close()


def start() -> BackgroundScheduler:
    sched = BackgroundScheduler(timezone="UTC")
    for job in FREQUENT:
        sched.add_job(run_job, "interval", minutes=1, args=[job], id=job.__name__)
    for job in HOURLY:
        sched.add_job(run_job, "interval", hours=1, args=[job], id=job.__name__)
    sched.start()
    run_job(auto_draw_due)  # catch up after restart
    return sched
