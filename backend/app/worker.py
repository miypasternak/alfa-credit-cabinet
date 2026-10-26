"""Воркер кредитного конвейера: `python -m app.worker`.

Каждые WORKER_POLL_SECONDS берёт заявки с наступившим шагом и выполняет его.
Можно запускать несколько экземпляров — заявки разбираются через SELECT … FOR UPDATE SKIP LOCKED.
"""

import asyncio
import logging
import os
import signal
import sys
import tempfile
import time

from app.core.config import get_settings
from app.core.logging import setup_logging
from app.db.session import dispose_engine, get_sessionmaker
from app.integrations.client import close_sources, get_sources
from app.services.pipeline import run_due

log = logging.getLogger("worker")

# Пульс для healthcheck в Docker: файл обновляется после каждого удачного прохода по очереди.
# Нет связи с базой или процесс завис — файл стареет, и контейнер становится unhealthy.
HEARTBEAT = os.environ.get("WORKER_HEARTBEAT_FILE") or os.path.join(tempfile.gettempdir(), "worker-heartbeat")
HEARTBEAT_MAX_AGE_S = 60


def _beat() -> None:
    try:
        with open(HEARTBEAT, "w") as f:
            f.write(str(time.time()))
    except OSError:
        pass  # без пульса воркер всё равно работает


def healthcheck() -> int:
    """`python -m app.worker --health`: 0 — пульс свежее минуты."""
    try:
        return 0 if time.time() - os.path.getmtime(HEARTBEAT) < HEARTBEAT_MAX_AGE_S else 1
    except OSError:
        return 1


async def run_forever(stop: asyncio.Event) -> None:
    s = get_settings()
    log.info("worker started")
    while not stop.is_set():
        try:
            async with get_sessionmaker()() as session:
                done = await run_due(session, get_sources())
            _beat()
            if done:
                log.info(f"pipeline steps done: {done}")
        except Exception:
            log.exception("worker iteration failed")  # БД недоступна и т.п. — пробуем снова
        try:
            await asyncio.wait_for(stop.wait(), timeout=s.worker_poll_seconds)
        except TimeoutError:
            pass
    log.info("worker stopped")


async def main() -> None:
    setup_logging(get_settings().log_level)
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop.set)
        except NotImplementedError:  # Windows
            pass
    try:
        await run_forever(stop)
    finally:
        await close_sources()
        await dispose_engine()


if __name__ == "__main__":
    if "--health" in sys.argv:
        sys.exit(healthcheck())
    asyncio.run(main())
