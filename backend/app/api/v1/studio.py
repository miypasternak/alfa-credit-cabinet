"""Студия синтетических данных (только демо-стенд): профили, предпросмотр решения, клиенты, импорт и экспорт."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status

from app.api.deps import SessionDep
from app.integrations.client import SourcesClient, get_sources
from app.schemas.common import ErrorOut
from app.schemas.studio import (
    ImportIn,
    PersonaOut,
    PreviewIn,
    PreviewOut,
    StudioCatalogOut,
    StudioClientDetailOut,
    StudioClientOut,
    StudioCreatedOut,
)
from app.services import studio
from synthetic.spec import ClientSpec

Sources = Annotated[SourcesClient, Depends(get_sources)]
ERRORS = {404: {"model": ErrorOut}, 409: {"model": ErrorOut}, 422: {"model": ErrorOut}, 503: {"model": ErrorOut}}

router = APIRouter(prefix="/demo/studio", tags=["studio"])


@router.get("/catalog", response_model=StudioCatalogOut, summary="Справочники студии и профили клиентов")
async def get_catalog(session: SessionDep):
    return await studio.catalog_out(session)


@router.get("/presets/{code}", response_model=ClientSpec, responses=ERRORS, summary="Заготовка клиента по профилю")
async def get_preset(code: str, seed: Annotated[int | None, Query(ge=0, le=2**31)] = None):
    return studio.preset(code, seed)


@router.get("/personas", response_model=list[PersonaOut], summary="Встроенные персоны как основа для нового клиента")
async def get_personas():
    return studio.personas()


@router.post(
    "/preview",
    response_model=PreviewOut,
    responses=ERRORS,
    summary="Предпросмотр: как система оценит клиента и что решит по заявке (ничего не сохраняет)",
)
async def preview(body: PreviewIn, session: SessionDep):
    return await studio.preview(session, body)


@router.get("/clients", response_model=list[StudioClientOut], summary="Клиенты, созданные в студии")
async def list_clients(session: SessionDep):
    return await studio.list_clients(session)


@router.post(
    "/clients",
    response_model=StudioCreatedOut,
    status_code=status.HTTP_201_CREATED,
    responses=ERRORS,
    summary="Создать клиента: компания, пользователь кабинета и данные во внешних системах",
)
async def create_client(spec: ClientSpec, session: SessionDep, sources: Sources):
    return await studio.create(session, sources, spec)


@router.get("/clients/{client_id}", response_model=StudioClientDetailOut, responses=ERRORS, summary="Клиент студии")
async def get_client(client_id: uuid.UUID, session: SessionDep):
    return await studio.get_client(session, client_id)


@router.put("/clients/{client_id}", response_model=StudioCreatedOut, responses=ERRORS, summary="Изменить клиента")
async def update_client(client_id: uuid.UUID, spec: ClientSpec, session: SessionDep, sources: Sources):
    return await studio.update(session, sources, client_id, spec)


@router.delete(
    "/clients/{client_id}", status_code=status.HTTP_204_NO_CONTENT, responses=ERRORS, summary="Удалить клиента"
)
async def delete_client(client_id: uuid.UUID, session: SessionDep, sources: Sources) -> None:
    await studio.remove(session, sources, client_id)


@router.get(
    "/clients/{client_id}/export",
    responses={200: {"content": {"application/x-yaml": {}}}, **ERRORS},
    summary="Скачать файл сценария клиента (YAML)",
)
async def export_client(client_id: uuid.UUID, session: SessionDep) -> Response:
    name, text = await studio.export(session, client_id)
    return Response(
        content=text,
        media_type="application/x-yaml; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )


@router.post(
    "/import",
    response_model=list[StudioCreatedOut],
    status_code=status.HTTP_201_CREATED,
    responses=ERRORS,
    summary="Импорт файла сценария (YAML или JSON, 1–20 клиентов)",
)
async def import_file(body: ImportIn, session: SessionDep, sources: Sources):
    return await studio.import_file(session, sources, body.content)
