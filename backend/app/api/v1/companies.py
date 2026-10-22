import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.api.deps import CurrentUser, SessionDep, require_role
from app.integrations.client import SourcesClient, get_sources
from app.models import User
from app.schemas.common import ErrorOut
from app.schemas.company import CompanyOverviewOut, RegistryOut
from app.services import companies as company_service

router = APIRouter(prefix="/companies", tags=["companies"])
Sources = Annotated[SourcesClient, Depends(get_sources)]
Client = Annotated[User, Depends(require_role("client"))]


@router.get(
    "/lookup",
    response_model=RegistryOut,
    summary="Данные из ЕГРЮЛ/ЕГРИП по ИНН",
    responses={401: {"model": ErrorOut}, 422: {"model": ErrorOut}, 503: {"model": ErrorOut}},
)
async def lookup(
    _: CurrentUser, sources: Sources, inn: Annotated[str, Query(min_length=10, max_length=12)]
) -> RegistryOut:
    return await company_service.lookup(sources, inn)


@router.get(
    "/{company_id}/overview",
    response_model=CompanyOverviewOut,
    summary="Счёт, обороты и предодобренный лимит компании",
    responses={401: {"model": ErrorOut}, 403: {"model": ErrorOut}, 404: {"model": ErrorOut}, 503: {"model": ErrorOut}},
)
async def overview(company_id: uuid.UUID, user: Client, session: SessionDep, sources: Sources) -> CompanyOverviewOut:
    return await company_service.overview(session, sources, user, company_id)
