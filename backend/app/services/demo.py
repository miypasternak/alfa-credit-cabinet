"""Демо-режим для проверки жюри: скорость конвейера, сбой БКИ, сброс данных. В prod недоступен."""

import logging

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import ApiError
from app.integrations.client import SourcesClient
from app.models import (
    Application,
    ApplicationEvent,
    AssistantMessage,
    Document,
    FeedHidden,
    Loan,
    NotificationRead,
    RateCounter,
)
from app.schemas.application import DemoSettingsOut, DemoSettingsPatch
from app.seed.applications import seed_demo_applications
from app.seed.news import seed_news
from app.services import studio
from app.services.pipeline import demo_settings

log = logging.getLogger(__name__)


def _guard() -> None:
    if get_settings().app_env == "prod":
        raise ApiError(404, "not_found", "Нет такого метода.")


async def get(session: AsyncSession) -> DemoSettingsOut:
    _guard()
    s = await demo_settings(session)
    await session.commit()
    return DemoSettingsOut(bki_down=s.bki_down, speed=s.speed)


async def update(session: AsyncSession, sources: SourcesClient, body: DemoSettingsPatch) -> DemoSettingsOut:
    _guard()
    s = await demo_settings(session)
    if body.speed is not None:
        s.speed = body.speed
    if body.bki_down is not None:
        s.bki_down = body.bki_down
        try:  # сбой виден и в самом имитаторе — для обзора компании и Swagger
            await sources.set_control(bki_down=body.bki_down)
        except Exception:
            log.warning("demo: simulator control unavailable")
    await session.commit()
    return DemoSettingsOut(bki_down=s.bki_down, speed=s.speed)


async def reset(session: AsyncSession, sources: SourcesClient) -> None:
    _guard()
    for model in (
        AssistantMessage,
        RateCounter,
        Loan,
        Document,
        ApplicationEvent,
        Application,
        NotificationRead,
        FeedHidden,
    ):
        await session.execute(delete(model))
    await studio.reset_all(session)  # клиенты из студии удаляются, персоны из файлов остаются
    s = await demo_settings(session)
    s.speed, s.bki_down = 1, False
    await session.commit()
    try:
        await sources.reset_simulator(studio=True)
    except Exception:
        log.warning("demo: simulator reset unavailable")
    await seed_demo_applications(session)
    await seed_news(session, redate=True)  # лента снова «свежая»
