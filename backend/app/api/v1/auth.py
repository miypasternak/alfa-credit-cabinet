from typing import Annotated

from fastapi import APIRouter, Depends, Request, status
from fastapi.security import HTTPAuthorizationCredentials

from app.api.deps import CurrentUser, SessionDep, _bearer, client_info, get_current_claims
from app.core.security import TokenClaims
from app.schemas.auth import LoginRequest, SessionOut
from app.schemas.common import ErrorOut
from app.services import auth as auth_service

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post(
    "/login",
    response_model=SessionOut,
    summary="Вход по email и паролю",
    responses={401: {"model": ErrorOut}, 422: {"model": ErrorOut}, 429: {"model": ErrorOut}},
)
async def login(body: LoginRequest, request: Request, session: SessionDep) -> SessionOut:
    return await auth_service.login(session, body.email, body.password, client_info(request))


@router.get("/me", response_model=SessionOut, summary="Текущая сессия", responses={401: {"model": ErrorOut}})
async def me(
    user: CurrentUser,
    claims: Annotated[TokenClaims, Depends(get_current_claims)],
    creds: Annotated[HTTPAuthorizationCredentials, Depends(_bearer)],
) -> SessionOut:
    # возвращаем тот же токен — фронт не меняет его при обновлении страницы
    return auth_service.build_session(user, creds.credentials, claims.expires_at)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT, summary="Выйти на всех устройствах (отзыв токенов)")
async def logout(user: CurrentUser, request: Request, session: SessionDep) -> None:
    await auth_service.logout_everywhere(session, user, client_info(request))
