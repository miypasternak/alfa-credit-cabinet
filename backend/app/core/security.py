"""Пароли (argon2id) и JWT-токены доступа."""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import jwt
from pwdlib import PasswordHash

from app.core.config import get_settings

_hasher = PasswordHash.recommended()  # argon2id с рекомендуемыми параметрами

# Хэш-«пустышка»: проверяем его, когда пользователя нет, чтобы время ответа
# не выдавало, существует ли email (защита от перебора учёток по таймингу).
_DUMMY_HASH = _hasher.hash("dummy-password-for-timing")


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str | None) -> tuple[bool, str | None]:
    """Возвращает (совпал ли пароль, новый хэш — если параметры алгоритма устарели)."""
    if password_hash is None:
        _hasher.verify(password, _DUMMY_HASH)
        return False, None
    try:
        return _hasher.verify_and_update(password, password_hash)
    except Exception:  # повреждённый хэш — считаем неверным паролем
        return False, None


@dataclass(frozen=True)
class TokenClaims:
    user_id: uuid.UUID
    role: str
    token_version: int
    jti: str
    expires_at: datetime


def create_access_token(user_id: uuid.UUID, role: str, token_version: int) -> tuple[str, datetime]:
    s = get_settings()
    now = datetime.now(UTC)
    exp = now + timedelta(minutes=s.access_token_ttl_minutes)
    payload = {
        "sub": str(user_id),
        "role": role,
        "tv": token_version,
        "iss": s.jwt_issuer,
        "aud": s.jwt_audience,
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
        "jti": uuid.uuid4().hex,
    }
    token = jwt.encode(payload, s.jwt_secret.get_secret_value(), algorithm=s.jwt_algorithm)
    return token, exp


def decode_access_token(token: str) -> TokenClaims:
    """Бросает jwt.InvalidTokenError при неверной подписи, истёкшем сроке, чужом issuer/audience."""
    s = get_settings()
    data = jwt.decode(
        token,
        s.jwt_secret.get_secret_value(),
        algorithms=[s.jwt_algorithm],  # явный список — защита от подмены алгоритма (alg=none)
        issuer=s.jwt_issuer,
        audience=s.jwt_audience,
        options={"require": ["sub", "exp", "iat", "iss", "aud", "tv"]},
    )
    return TokenClaims(
        user_id=uuid.UUID(data["sub"]),
        role=data.get("role", "client"),
        token_version=int(data["tv"]),
        jti=data.get("jti", ""),
        expires_at=datetime.fromtimestamp(data["exp"], UTC),
    )
