import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, Header, Query, UploadFile

from app.api.deps import SessionDep, require_role
from app.integrations.client import SourcesClient, get_sources
from app.models import User
from app.schemas.application import (
    AcceptOffer,
    ApplicationOut,
    ApplicationPatch,
    CreateApplication,
    EventOut,
    SignRequest,
)
from app.schemas.common import ErrorOut
from app.services import applications as svc

router = APIRouter(prefix="/applications", tags=["applications"])
Client = Annotated[User, Depends(require_role("client"))]
Sources = Annotated[SourcesClient, Depends(get_sources)]
ERRORS = {401: {"model": ErrorOut}, 404: {"model": ErrorOut}, 409: {"model": ErrorOut}, 422: {"model": ErrorOut}}


@router.get("", response_model=list[ApplicationOut], summary="Заявки компании")
async def list_applications(
    user: Client, session: SessionDep, company_id: Annotated[uuid.UUID, Query(alias="companyId")]
):
    return await svc.list_for_company(session, user, company_id)


@router.post(
    "",
    response_model=ApplicationOut,
    status_code=201,
    responses=ERRORS,
    summary="Создать черновик (данные компании и выручка подставляются из источников)",
)
async def create(body: CreateApplication, user: Client, session: SessionDep, sources: Sources):
    return await svc.create(session, sources, user, body)


@router.get("/{app_id}", response_model=ApplicationOut, responses=ERRORS, summary="Заявка")
async def get(app_id: uuid.UUID, user: Client, session: SessionDep):
    return svc.to_out(await svc.get_own(session, user, app_id))


@router.patch("/{app_id}", response_model=ApplicationOut, responses=ERRORS, summary="Автосохранение черновика")
async def patch(app_id: uuid.UUID, body: ApplicationPatch, user: Client, session: SessionDep):
    return await svc.patch(session, user, app_id, body)


@router.get("/{app_id}/events", response_model=list[EventOut], responses=ERRORS, summary="Журнал событий заявки")
async def events(app_id: uuid.UUID, user: Client, session: SessionDep):
    return await svc.events(session, await svc.get_own(session, user, app_id))


@router.post(
    "/{app_id}/submit",
    response_model=ApplicationOut,
    responses={**ERRORS, 400: {"model": ErrorOut}},
    summary="Отправить заявку (обязателен заголовок Idempotency-Key)",
)
async def submit(
    app_id: uuid.UUID,
    user: Client,
    session: SessionDep,
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key", max_length=100)] = None,
):
    return await svc.submit(session, user, app_id, idempotency_key)


@router.post(
    "/{app_id}/documents", response_model=ApplicationOut, responses=ERRORS, summary="Загрузить документ (multipart)"
)
async def upload(
    app_id: uuid.UUID,
    user: Client,
    session: SessionDep,
    sources: Sources,
    code: Annotated[str, Form()],
    file: Annotated[UploadFile, File()],
):
    return await svc.upload_document(session, sources, user, app_id, code, file)


@router.post(
    "/{app_id}/provide-info",
    response_model=ApplicationOut,
    responses=ERRORS,
    summary="Вернуть на проверку после загрузки документов",
)
async def provide_info(app_id: uuid.UUID, user: Client, session: SessionDep):
    return await svc.provide_info(session, user, app_id)


@router.post(
    "/{app_id}/offer/accept",
    response_model=ApplicationOut,
    responses=ERRORS,
    summary="Принять условия (для контрпредложения — с выбранным сроком)",
)
async def accept(app_id: uuid.UUID, user: Client, session: SessionDep, body: AcceptOffer | None = None):
    return await svc.accept_offer(session, user, app_id, body or AcceptOffer())


@router.post(
    "/{app_id}/offer/decline", response_model=ApplicationOut, responses=ERRORS, summary="Отказаться от предложения"
)
async def decline(app_id: uuid.UUID, user: Client, session: SessionDep):
    return await svc.decline_offer(session, user, app_id)


@router.post(
    "/{app_id}/sign",
    response_model=ApplicationOut,
    responses=ERRORS,
    summary="Подписать договор (ПЭП: подтверждение паролем)",
)
async def sign(app_id: uuid.UUID, body: SignRequest, user: Client, session: SessionDep):
    return await svc.sign(session, user, app_id, body)


@router.post("/{app_id}/cancel", response_model=ApplicationOut, responses=ERRORS, summary="Отменить заявку")
async def cancel(app_id: uuid.UUID, user: Client, session: SessionDep):
    return await svc.cancel(session, user, app_id)
