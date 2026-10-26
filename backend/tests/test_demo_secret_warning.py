"""Запуск с учебным JWT_SECRET из .env.example — предупреждение в журнале."""

import logging

from app.core.config import get_settings
from app.main import DEMO_SECRETS, app, lifespan


async def test_warns_about_demo_secret(monkeypatch, caplog):
    secret = next(iter(DEMO_SECRETS))
    monkeypatch.setenv("JWT_SECRET", secret)
    get_settings.cache_clear()
    try:
        with caplog.at_level(logging.WARNING, logger="app"):
            async with lifespan(app):
                pass
        assert any("JWT_SECRET — учебный" in r.getMessage() for r in caplog.records)
    finally:
        get_settings.cache_clear()


async def test_no_warning_for_own_secret(monkeypatch, caplog):
    monkeypatch.setenv("JWT_SECRET", "x" * 64)
    get_settings.cache_clear()
    try:
        with caplog.at_level(logging.WARNING, logger="app"):
            async with lifespan(app):
                pass
        assert not any("JWT_SECRET" in r.getMessage() for r in caplog.records)
    finally:
        get_settings.cache_clear()
