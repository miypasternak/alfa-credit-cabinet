"""Бизнес-логика входа: проверка пароля, блокировка после N ошибок, аудит, выдача токена."""

import logging
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import ApiError
from app.core.security import create_access_token, verify_password
from app.models import User
from app.repositories.users import UserRepository
from app.schemas.auth import CompanyShortOut, SessionOut, UserOut

log = logging.getLogger(__name__)

INVALID = ApiError(401, "invalid_credentials", "Неверный email или пароль.")


@dataclass
class ClientInfo:
    ip: str | None
    user_agent: str | None


def build_session(user: User, token: str, expires_at: datetime) -> SessionOut:
    companies = sorted(user.memberships, key=lambda m: m.company.name.replace("«", "").replace("»", ""))
    return SessionOut(
        token=token,
        expires_at=expires_at,
        user=UserOut.model_validate(user),
        companies=[
            CompanyShortOut(
                id=m.company.id,
                name=m.company.name,
                inn=m.company.inn,
                legal_form=m.company.legal_form,
                okved=m.company.okved,
                okved_name=m.company.okved_name,
                segment=m.company.segment,
                region=m.company.region,
                position=m.position,
            )
            for m in companies
        ],
    )


def _aware(dt: datetime | None) -> datetime | None:
    # SQLite возвращает naive datetime — приводим к UTC для единообразия
    return dt.replace(tzinfo=UTC) if dt is not None and dt.tzinfo is None else dt


async def login(session: AsyncSession, email: str, password: str, client: ClientInfo) -> SessionOut:
    s = get_settings()
    repo = UserRepository(session)
    user = await repo.get_by_email(email)
    now = datetime.now(UTC)

    def audit(event: str, uid=None) -> None:
        repo.add_auth_event(email=email, event=event, user_id=uid, ip=client.ip, user_agent=client.user_agent)

    if user is None:
        verify_password(password, None)  # выравниваем время ответа
        audit("login_failed")
        await session.commit()
        raise INVALID

    locked_until = _aware(user.locked_until)
    if locked_until and locked_until > now:
        audit("login_locked", user.id)
        await session.commit()
        retry = int((locked_until - now).total_seconds()) + 1
        raise ApiError(
            429,
            "too_many_attempts",
            f"Слишком много неудачных попыток. Попробуйте через {max(1, retry // 60)} мин.",
            headers={"Retry-After": str(retry)},
        )

    ok, new_hash = verify_password(password, user.password_hash)
    if not ok or not user.is_active:
        user.failed_login_attempts += 1
        if user.failed_login_attempts >= s.max_failed_logins:
            user.locked_until = now + timedelta(minutes=s.lockout_minutes)
            user.failed_login_attempts = 0
            log.warning("account_locked", extra={"user_id": str(user.id), "event": "account_locked"})
        audit("login_failed", user.id)
        await session.commit()
        raise INVALID  # одинаковый ответ для неверного пароля и неактивной учётки

    if new_hash:  # параметры argon2 обновились — тихо перехэшируем
        user.password_hash = new_hash
    user.failed_login_attempts = 0
    user.locked_until = None
    user.last_login_at = now
    audit("login_success", user.id)
    await session.commit()
    await session.refresh(user, ["memberships"])

    token, exp = create_access_token(user.id, user.role, user.token_version)
    log.info("login_success", extra={"user_id": str(user.id), "event": "login_success"})
    return build_session(user, token, exp)


async def logout_everywhere(session: AsyncSession, user: User, client: ClientInfo) -> None:
    """Отзывает все токены пользователя (увеличивает token_version)."""
    user.token_version += 1
    UserRepository(session).add_auth_event(
        email=user.email, event="logout", user_id=user.id, ip=client.ip, user_agent=client.user_agent
    )
    await session.commit()
