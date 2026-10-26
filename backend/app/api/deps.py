"""Зависимости FastAPI: текущий пользователь и проверка роли."""

from collections.abc import Callable
from typing import Annotated

import jwt
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.core.security import TokenClaims, decode_access_token
from app.db.session import get_session
from app.models import User
from app.repositories.users import UserRepository
from app.services.auth import ClientInfo

SessionDep = Annotated[AsyncSession, Depends(get_session)]
_bearer = HTTPBearer(auto_error=False)

UNAUTHORIZED = ApiError(401, "unauthorized", "Сессия истекла. Войдите снова.", headers={"WWW-Authenticate": "Bearer"})


async def get_current_claims(
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> TokenClaims:
    if creds is None or creds.scheme.lower() != "bearer":
        raise UNAUTHORIZED
    try:
        return decode_access_token(creds.credentials)
    except (jwt.InvalidTokenError, ValueError):
        raise UNAUTHORIZED from None


async def get_current_user(
    session: SessionDep,
    claims: Annotated[TokenClaims, Depends(get_current_claims)],
) -> User:
    user = await UserRepository(session).get_by_id(claims.user_id)
    # токен валиден, только пока пользователь активен и версия токенов не менялась
    if user is None or not user.is_active or user.token_version != claims.token_version:
        raise UNAUTHORIZED
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


async def get_optional_user(
    session: SessionDep,
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> User | None:
    """Для публичных методов, которые умеют больше, если клиент вошёл (например, подбор с учётом лимита)."""
    if creds is None:
        return None
    claims = await get_current_claims(creds)
    return await get_current_user(session, claims)


OptionalUser = Annotated[User | None, Depends(get_optional_user)]


def require_role(*roles: str) -> Callable[..., User]:
    async def _check(user: CurrentUser) -> User:
        if user.role not in roles:
            raise ApiError(403, "forbidden", "Недостаточно прав для этого действия.")
        return user

    return _check


def client_info(request: Request) -> ClientInfo:
    """Адрес и браузер для журнала входов — адрес тот же, что в журнале согласий (см. client_ip)."""
    return ClientInfo(ip=client_ip(request), user_agent=request.headers.get("User-Agent"))


def client_ip(request: Request) -> str | None:
    """Адрес клиента для журналов входов и согласий.

    За nginx — последний адрес в X-Forwarded-For: его дописал наш nginx, всё левее мог прислать сам клиент.
    Без прокси — адрес соединения. API открыт только на 127.0.0.1, поэтому снаружи заголовок не подделать.
    """
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        last = forwarded.split(",")[-1].strip()
        if last:
            return last[:45]
    return request.client.host if request.client else None
