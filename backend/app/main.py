import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse
from sqlalchemy import text

from app.api.v1.router import api_router
from app.core.config import get_settings
from app.core.errors import ApiError, register_error_handlers
from app.core.logging import RequestContextMiddleware, setup_logging
from app.core.metrics import render as render_metrics
from app.db.session import dispose_engine, get_sessionmaker
from app.integrations.client import close_sources
from app.services.assistant.llm import close_llm

# Учебные секреты из .env.example — одинаковые у всех, кто скачал проект: по ним можно подделать вход
DEMO_SECRETS = {
    "local-dev-secret-please-change-0123456789abcdef",
    "change-me-to-a-long-random-string-at-least-32-chars",
}


@asynccontextmanager
async def lifespan(_: FastAPI):
    if get_settings().jwt_secret.get_secret_value() in DEMO_SECRETS:
        logging.getLogger("app").warning(
            "JWT_SECRET — учебный из .env.example. Для стенда, доступного не только с этого компьютера, "
            "задайте свой случайный секрет (скрипты start.cmd / start.sh делают это сами)"
        )
    stop = asyncio.Event()
    task = None
    if get_settings().embedded_worker:  # для локального запуска без отдельного процесса воркера
        from app.worker import run_forever

        task = asyncio.create_task(run_forever(stop))
    yield
    stop.set()
    if task:
        await task
    await close_sources()
    await close_llm()
    await dispose_engine()


def create_app() -> FastAPI:
    s = get_settings()
    setup_logging(s.log_level)
    app = FastAPI(
        title="Кредитный кабинет МСБ — API",
        version="1.0.0",
        description="Кредитный конвейер МСБ: вход, продукты, компании, заявки, кредиты, кабинет банка.",
        lifespan=lifespan,
        docs_url="/docs",
        openapi_url="/openapi.json",
    )
    app.add_middleware(RequestContextMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=s.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"],
        allow_headers=["Authorization", "Content-Type", "Idempotency-Key", "X-Request-ID"],
    )
    register_error_handlers(app)
    app.include_router(api_router)

    @app.get("/health", tags=["service"], summary="Liveness: процесс жив")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/ready", tags=["service"], summary="Readiness: есть связь с БД")
    async def ready() -> dict[str, str]:
        try:
            async with get_sessionmaker()() as session:
                await session.execute(text("SELECT 1"))
        except Exception as exc:
            raise ApiError(503, "db_unavailable", "База данных недоступна.") from exc
        return {"status": "ready"}

    @app.get(
        "/metrics",
        tags=["service"],
        summary="Метрики для Prometheus",
        description="Счётчики запросов и помощника этого процесса + состояние конвейера из базы. "
        "Без персональных данных; наружу через nginx не публикуется.",
        response_class=PlainTextResponse,
    )
    async def metrics() -> Response:
        async with get_sessionmaker()() as session:
            body, ctype = await render_metrics(session)
        return Response(body, media_type=ctype)

    return app


app = create_app()
