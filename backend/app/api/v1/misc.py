"""Кредиты, уведомления, кабинет банка, демо-режим."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status

from app.api.deps import CurrentUser, SessionDep, require_role
from app.integrations.client import SourcesClient, get_sources
from app.models import User
from app.schemas.application import DemoSettingsOut, DemoSettingsPatch, LoanOut, NotificationOut
from app.schemas.bank import AnalystDecisionIn, AnalystViewOut, QueueItemOut
from app.schemas.common import ErrorOut
from app.services import bank, demo, loans, notifications

Client = Annotated[User, Depends(require_role("client"))]
Analyst = Annotated[User, Depends(require_role("analyst"))]
Sources = Annotated[SourcesClient, Depends(get_sources)]
ERRORS = {
    401: {"model": ErrorOut},
    403: {"model": ErrorOut},
    404: {"model": ErrorOut},
    409: {"model": ErrorOut},
    422: {"model": ErrorOut},
}

loans_router = APIRouter(prefix="/loans", tags=["loans"])


@loans_router.get("", response_model=list[LoanOut], summary="Кредиты компании")
async def list_loans(user: Client, session: SessionDep, company_id: Annotated[uuid.UUID, Query(alias="companyId")]):
    return await loans.list_for_company(session, user, company_id)


@loans_router.get("/{loan_id}", response_model=LoanOut, responses=ERRORS, summary="Кредит с графиком платежей")
async def get_loan(loan_id: uuid.UUID, user: Client, session: SessionDep):
    return await loans.get(session, user, loan_id)


notifications_router = APIRouter(prefix="/notifications", tags=["notifications"])


@notifications_router.get("", response_model=list[NotificationOut], summary="Уведомления внутри продукта")
async def list_notifications(user: CurrentUser, session: SessionDep):
    return await notifications.list_for(session, user)


@notifications_router.post("/read-all", status_code=status.HTTP_204_NO_CONTENT, summary="Отметить всё прочитанным")
async def read_all(user: CurrentUser, session: SessionDep) -> None:
    await notifications.read_all(session, user)


bank_router = APIRouter(prefix="/bank", tags=["bank"])


@bank_router.get("/queue", response_model=list[QueueItemOut], responses=ERRORS, summary="Очередь заявок")
async def queue(_: Analyst, session: SessionDep, filter: Annotated[str, Query()] = "manual"):  # noqa: A002
    return await bank.queue(session, filter)


@bank_router.get(
    "/applications/{app_id}",
    response_model=AnalystViewOut,
    responses=ERRORS,
    summary="Карточка заявки: источники, скоринг, расхождения, сводка",
)
async def view(app_id: uuid.UUID, _: Analyst, session: SessionDep):
    return await bank.view(session, app_id)


@bank_router.post(
    "/applications/{app_id}/decision",
    response_model=AnalystViewOut,
    responses=ERRORS,
    summary="Решение специалиста (обязательна текущая version — защита от гонки)",
)
async def decision(app_id: uuid.UUID, body: AnalystDecisionIn, analyst: Analyst, session: SessionDep):
    return await bank.decide(session, analyst, app_id, body)


demo_router = APIRouter(prefix="/demo", tags=["demo"])


@demo_router.get("/settings", response_model=DemoSettingsOut, summary="Демо: скорость конвейера и сбой БКИ")
async def get_demo(session: SessionDep):
    return await demo.get(session)


@demo_router.put("/settings", response_model=DemoSettingsOut, summary="Демо: изменить настройки")
async def put_demo(body: DemoSettingsPatch, session: SessionDep, sources: Sources):
    return await demo.update(session, sources, body)


@demo_router.post("/reset", status_code=status.HTTP_204_NO_CONTENT, summary="Демо: сбросить заявки и кредиты")
async def reset_demo(session: SessionDep, sources: Sources) -> None:
    await demo.reset(session, sources)
