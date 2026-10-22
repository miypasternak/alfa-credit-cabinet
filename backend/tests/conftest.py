"""Тесты гоняются на PostgreSQL (TEST_DATABASE_URL) или, если он не задан, на SQLite.
CI/докер: TEST_DATABASE_URL=postgresql+asyncpg://app:app@localhost:5432/credit_test"""

import os
import tempfile

os.environ.setdefault("JWT_SECRET", "test-secret-0123456789-0123456789-abcdef")
os.environ.setdefault("APP_ENV", "test")
os.environ.setdefault("LOG_LEVEL", "WARNING")
_db = os.environ.get("TEST_DATABASE_URL") or f"sqlite+aiosqlite:///{tempfile.gettempdir()}/alfa_auth_test.db"
os.environ["DATABASE_URL"] = _db

import httpx  # noqa: E402
import pytest  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.db.base import Base  # noqa: E402
from app.db.session import dispose_engine, get_engine, get_sessionmaker  # noqa: E402
from app.main import create_app  # noqa: E402
from app.seed.__main__ import seed  # noqa: E402

get_settings.cache_clear()


@pytest.fixture(autouse=True)
async def db():
    """Чистая схема и демо-данные перед каждым тестом."""
    engine = get_engine()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    async with get_sessionmaker()() as session:
        await seed(session)
    yield
    await dispose_engine()


@pytest.fixture
async def session():
    async with get_sessionmaker()() as s:
        yield s


@pytest.fixture
async def client():
    app = create_app()
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as c:
        yield c


async def login(client: httpx.AsyncClient, email: str = "coffee@demo.ru", password: str = "demo") -> httpx.Response:
    return await client.post("/api/v1/auth/login", json={"email": email, "password": password})
