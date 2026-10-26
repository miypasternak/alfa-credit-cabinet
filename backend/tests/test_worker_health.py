"""Healthcheck воркера для Docker: пульс после прохода по очереди, устаревший пульс — unhealthy."""

import os
import time

from app import worker


def test_heartbeat(tmp_path, monkeypatch):
    hb = tmp_path / "hb"
    monkeypatch.setattr(worker, "HEARTBEAT", str(hb))
    assert worker.healthcheck() == 1  # пульса ещё нет
    worker._beat()
    assert worker.healthcheck() == 0
    old = time.time() - 120
    os.utime(hb, (old, old))
    assert worker.healthcheck() == 1
