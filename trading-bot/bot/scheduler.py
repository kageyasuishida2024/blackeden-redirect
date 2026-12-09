"""APSchedulerで定期実行：相場スキャン・口座照合・日次レビュー。"""
from __future__ import annotations

import logging

from apscheduler.schedulers.background import BackgroundScheduler

from .engine import Engine
from .report import daily_review

log = logging.getLogger(__name__)


def start_scheduler(engine: Engine, step_feed: bool = False) -> BackgroundScheduler:
    cfg = engine.cfg.schedule
    sched = BackgroundScheduler(timezone="UTC", job_defaults={"coalesce": True, "max_instances": 1})

    def scan_job():
        if step_feed and engine.feed is not None:
            engine.feed.step()
        try:
            for r in engine.scan():
                log.info("%s %s %s %.6f @ %s", r.status, r.side, r.symbol, r.qty, r.price)
        except Exception:  # noqa: BLE001
            log.exception("スキャン失敗")
            engine.db.log_event("スキャン中に例外", "ERROR")

    def reconcile_job():
        try:
            engine.reconcile()
        except Exception:  # noqa: BLE001
            log.exception("照合失敗")

    def review_job():
        r = daily_review(engine.db, engine.status())
        log.info("日次レビュー作成: %s", r["path"])

    sched.add_job(scan_job, "interval", seconds=cfg.scan_seconds, id="scan")
    sched.add_job(reconcile_job, "interval", minutes=cfg.account_check_minutes, id="reconcile")
    sched.add_job(review_job, "cron", hour=cfg.daily_review_hour, minute=1, id="review")
    sched.start()
    scan_job()  # 起動直後に1回
    return sched
