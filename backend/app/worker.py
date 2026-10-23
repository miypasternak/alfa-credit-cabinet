"""Воркер кредитного конвейера: `python -m app.worker`.

Каждые WORKER_POLL_SECONDS берёт заявки с наступившим шагом и выполняет его.
Можно запускать несколько экземпляров — заявки разбираются через SELECT … FOR UPDATE SKIP LOCKED.
"""

import asyncio
import logging
import signal

from app.core.config import get_settings
from app.core.logging import setup_logging
from app.db.session import dispose_engine, get_sessionmaker
from app.integrations.client import close_sources, get_sources
from app.services.pipeline import run_due

log = logging.getLogger("worker")


async def run_forever(stop: asyncio.Event) -> None:
    s = get_settings()
    log.info("worker started")
    while not stop.is_set():
        try:
            async with get_sessionmaker()() as session:
                done = await run_due(session, get_sources())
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
    asyncio.run(main())
