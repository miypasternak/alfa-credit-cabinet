import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.api.v1.router import api_router
from app.core.config import get_settings
from app.core.errors import ApiError, register_error_handlers
from app.core.logging import RequestContextMiddleware, setup_logging
from app.db.session import dispose_engine, get_sessionmaker
from app.integrations.client import close_sources
from app.services.assistant.llm import close_llm


@asynccontextmanager
async def lifespan(_: FastAPI):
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
        version="0.1.0",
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

    return app


app = create_app()
