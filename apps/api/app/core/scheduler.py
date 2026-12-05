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


def _run(job):
    db = SessionLocal()
    try:
        job(db)
    except Exception:
        log.exception("scheduled job %s failed", job.__name__)
        db.rollback()
    finally:
        db.close()


def start() -> BackgroundScheduler:
    sched = BackgroundScheduler(timezone="UTC")
    sched.add_job(_run, "interval", minutes=1, args=[auto_draw_due], id="auto_draw")
    sched.add_job(_run, "interval", hours=1, args=[send_gift_reminders], id="reminders")
    sched.add_job(_run, "interval", hours=1, args=[cleanup_photos], id="photos")
    sched.add_job(_run, "interval", hours=6, args=[purge_delivery_addresses], id="addresses")
    sched.add_job(_run, "interval", minutes=1, args=[advance_deliveries], id="deliveries")
    sched.add_job(_run, "interval", hours=1, args=[alert_at_risk], id="at_risk")  # N14, one note a day
    sched.add_job(_run, "interval", hours=1, args=[award_due], id="achievements")  # N17
    sched.add_job(_run, "interval", hours=1, args=[notify_help_due], id="ratings")  # N18
    sched.start()
    _run(auto_draw_due)  # catch up after restart
    return sched
