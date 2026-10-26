import uuid
from typing import Annotated

from fastapi import APIRouter, Depends

from app.api.deps import OptionalUser, SessionDep
from app.core.errors import ApiError
from app.integrations.client import IntegrationError, SourcesClient, get_sources
from app.repositories.products import ProductRepository
from app.schemas.catalog import ProductOut, RecommendationOut, RecommendRequest
from app.schemas.common import ErrorOut
from app.services import catalog
from app.services import companies as company_service

router = APIRouter(prefix="/products", tags=["products"])


@router.get("", response_model=list[ProductOut], summary="Каталог кредитных продуктов (публичный)")
async def list_products(session: SessionDep) -> list[ProductOut]:
    return [ProductOut.model_validate(p) for p in await ProductRepository(session).list_active()]


@router.post(
    "/recommend",
    response_model=RecommendationOut,
    summary="Подбор продукта под задачу",
    description=(
        "Без входа — по цели, сумме и сроку. С входом и companyId — дополнительно учитывает предодобренный лимит."
    ),
    responses={404: {"model": ErrorOut}, 422: {"model": ErrorOut}},
)
async def recommend(
    body: RecommendRequest,
    session: SessionDep,
    user: OptionalUser,
    sources: Annotated[SourcesClient, Depends(get_sources)],
) -> RecommendationOut:
    products = await ProductRepository(session).list_active()
    pre_approved: int | None = None
    if body.company_id and user is not None:
        try:
            cid = uuid.UUID(body.company_id)
        except ValueError:
            raise company_service.NOT_FOUND from None
        try:
            ov = await company_service.overview(session, sources, user, cid)
            pre_approved = ov.pre_approved.amount if ov.pre_approved else None
        except ApiError as e:
            if e.status != 503:  # чужая компания — ошибка; недоступный источник — подбираем без лимита
                raise
        except IntegrationError:
            pass
    return catalog.recommend(body, products, pre_approved)
