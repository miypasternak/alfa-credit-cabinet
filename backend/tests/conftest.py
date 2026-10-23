"""Тесты гоняются на PostgreSQL (TEST_DATABASE_URL) или, если он не задан, на SQLite.
CI/докер: TEST_DATABASE_URL=postgresql+asyncpg://app:app@localhost:5432/credit_test"""

import os
import tempfile

os.environ.setdefault("JWT_SECRET", "test-secret-0123456789-0123456789-abcdef")
os.environ.setdefault("APP_ENV", "test")
os.environ.setdefault("LOG_LEVEL", "WARNING")
os.environ.setdefault("UPLOAD_DIR", f"{tempfile.gettempdir()}/alfa_uploads_test")
os.environ["SIM_STORE_PATH"] = f"{tempfile.gettempdir()}/alfa_sim_test/studio.json"
_db = os.environ.get("TEST_DATABASE_URL") or f"sqlite+aiosqlite:///{tempfile.gettempdir()}/alfa_auth_test.db"
os.environ["DATABASE_URL"] = _db

import importlib.util  # noqa: E402
import pathlib  # noqa: E402

import httpx  # noqa: E402
import pytest  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.db.base import Base  # noqa: E402
from app.db.session import dispose_engine, get_engine, get_sessionmaker  # noqa: E402
from app.integrations.client import SourcesClient, get_sources  # noqa: E402
from app.main import create_app  # noqa: E402
from app.models import Product  # noqa: E402
from app.seed.__main__ import seed  # noqa: E402
from app.seed.news import seed_news  # noqa: E402
from app.services.assistant.service import limiter  # noqa: E402
from mock_services import main as mock_external  # noqa: E402

get_settings.cache_clear()


def _migration(num: str):
    path = next(pathlib.Path(__file__).parents[1].glob(f"alembic/versions/*_{num}_*.py"))
    spec = importlib.util.spec_from_file_location(f"m{num}", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _migration_products() -> list[dict]:
    """Справочник продуктов берём прямо из миграций (0002 + ставки из 0005) — те же данные, что попадут в БД."""
    rates = _migration("0005").RATES
    return [{**p, "rate_from": rates[p["code"]]} for p in _migration("0002").PRODUCTS]


PRODUCTS = _migration_products()


@pytest.fixture(autouse=True)
async def db():
    """Чистая схема и демо-данные перед каждым тестом."""
    engine = get_engine()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    async with get_sessionmaker()() as session:
        session.add_all(Product(**p) for p in PRODUCTS)
        await session.commit()
        await seed(session)
        await seed_news(session)
    await mock_external.reset(studio=True)
    limiter.reset()
    yield
    await dispose_engine()


@pytest.fixture
async def session():
    async with get_sessionmaker()() as s:
        yield s


def make_sources(retries: int = 1) -> SourcesClient:
    """Клиент интеграций, который ходит в настоящий сервис-имитатор (в памяти, без сети)."""
    http = httpx.AsyncClient(transport=httpx.ASGITransport(app=mock_external.app), base_url="http://external")
    return SourcesClient(http, retries=retries, cache_ttl_s=0)


@pytest.fixture
async def sources():
    s = make_sources()
    yield s
    await s.http.aclose()


@pytest.fixture
async def client(sources):
    app = create_app()
    app.dependency_overrides[get_sources] = lambda: sources
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as c:
        yield c


async def token_for(client: httpx.AsyncClient, email: str) -> dict[str, str]:
    r = await client.post("/api/v1/auth/login", json={"email": email, "password": "demo"})
    return {"Authorization": f"Bearer {r.json()['token']}"}


async def login(client: httpx.AsyncClient, email: str = "coffee@demo.ru", password: str = "demo") -> httpx.Response:
    return await client.post("/api/v1/auth/login", json={"email": email, "password": password})
