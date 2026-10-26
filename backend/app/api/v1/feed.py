"""Лента, помощник и редакция ленты."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, status

from app.api.deps import CurrentUser, SessionDep, require_role
from app.integrations.client import SourcesClient, get_sources
from app.models import User
from app.schemas.common import ErrorOut
from app.schemas.feed import (
    AssistantCheckOut,
    AssistantHistoryOut,
    AssistantReplyOut,
    AssistantRequest,
    AssistantStatusOut,
    FeedItemOut,
    NewsIn,
    NewsOut,
    NewsPatch,
)
from app.services import feed
from app.services.assistant import service as assistant
from app.services.assistant.llm import LlmClient, get_llm

Client = Annotated[User, Depends(require_role("client"))]
Analyst = Annotated[User, Depends(require_role("analyst"))]
Sources = Annotated[SourcesClient, Depends(get_sources)]
Llm = Annotated[LlmClient | None, Depends(get_llm)]
ERRORS = {401: {"model": ErrorOut}, 403: {"model": ErrorOut}, 404: {"model": ErrorOut}, 422: {"model": ErrorOut}}

feed_router = APIRouter(prefix="/feed", tags=["feed"])


@feed_router.get("", response_model=list[FeedItemOut], responses=ERRORS, summary="Персональная лента")
async def get_feed(
    user: Client, session: SessionDep, sources: Sources, company_id: Annotated[uuid.UUID, Query(alias="companyId")]
):
    return await feed.build(session, sources, user, company_id)


@feed_router.get("/hidden", response_model=list[FeedItemOut], responses=ERRORS, summary="Скрытые карточки")
async def get_hidden(
    user: Client, session: SessionDep, sources: Sources, company_id: Annotated[uuid.UUID, Query(alias="companyId")]
):
    return await feed.build(session, sources, user, company_id, hidden_only=True)


@feed_router.post(
    "/{item_id}/hide", status_code=status.HTTP_204_NO_CONTENT, responses=ERRORS, summary="Скрыть карточку"
)
async def hide(user: Client, session: SessionDep, item_id: Annotated[str, Path(max_length=120)]) -> None:
    await feed.hide(session, user, item_id)


@feed_router.delete(
    "/{item_id}/hide", status_code=status.HTTP_204_NO_CONTENT, responses=ERRORS, summary="Вернуть скрытую карточку"
)
async def unhide(user: Client, session: SessionDep, item_id: Annotated[str, Path(max_length=120)]) -> None:
    await feed.unhide(session, user, item_id)


assistant_router = APIRouter(prefix="/assistant", tags=["assistant"])


@assistant_router.post(
    "/chat",
    response_model=AssistantReplyOut,
    responses={**ERRORS, 429: {"model": ErrorOut}},
    summary="Вопрос помощнику",
    description="Подбор продукта, объяснение терминов и решения по заявке. "
    "mode=llm — ответ сформулировала модель с открытыми весами, rules — базовый режим на правилах.",
)
async def chat(body: AssistantRequest, user: Client, session: SessionDep, llm: Llm):
    return await assistant.chat(session, llm, user, body)


@assistant_router.get(
    "/history",
    response_model=AssistantHistoryOut,
    responses=ERRORS,
    summary="Переписка с помощником",
    description="Одна переписка на пару «пользователь + компания»: последние 50 сообщений за 30 дней, старые сначала.",
)
async def get_history(user: Client, session: SessionDep, company_id: Annotated[str, Query(alias="companyId")]):
    return await assistant.history(session, user, company_id)


@assistant_router.delete(
    "/history", status_code=status.HTTP_204_NO_CONTENT, responses=ERRORS, summary="Новый диалог: очистить переписку"
)
async def clear_history(
    user: Client, session: SessionDep, company_id: Annotated[str, Query(alias="companyId")]
) -> None:
    await assistant.clear(session, user, company_id)


@assistant_router.get(
    "/status",
    response_model=AssistantStatusOut,
    responses=ERRORS,
    summary="Подключена ли модель и как прошёл последний вызов",
    description="Для индикатора «ИИ-помощник» в демо-панели. Тексты вопросов не возвращаются.",
)
async def llm_status(_: CurrentUser, llm: Llm):
    return assistant.status(llm)


@assistant_router.post(
    "/status/check",
    response_model=AssistantCheckOut,
    responses={**ERRORS, 429: {"model": ErrorOut}},
    summary="Проверить связь с моделью и её скорость",
)
async def llm_check(user: CurrentUser, llm: Llm):
    return await assistant.check(llm, user)


news_router = APIRouter(prefix="/bank/news", tags=["bank"])


@news_router.get("", response_model=list[NewsOut], responses=ERRORS, summary="Материалы ленты (редакция)")
async def list_news(_: Analyst, session: SessionDep):
    return await feed.list_news(session)


@news_router.post(
    "",
    response_model=NewsOut,
    status_code=201,
    responses={**ERRORS, 409: {"model": ErrorOut}},
    summary="Добавить материал в ленту",
)
async def create_news(body: NewsIn, _: Analyst, session: SessionDep):
    return await feed.create_news(session, body)


@news_router.patch("/{news_id}", response_model=NewsOut, responses=ERRORS, summary="Изменить или снять материал")
async def patch_news(news_id: str, body: NewsPatch, _: Analyst, session: SessionDep):
    return await feed.patch_news(session, news_id, body)
