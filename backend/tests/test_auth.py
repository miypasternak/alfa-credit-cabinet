from datetime import UTC, datetime, timedelta

import jwt
from sqlalchemy import func, select

from app.core.config import get_settings
from app.models import AuthEvent, User
from tests.conftest import login

ME = "/api/v1/auth/me"


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


# ----------------------------------------------------------- вход


async def test_login_returns_session_in_frontend_contract(client):
    r = await login(client, "factory@demo.ru")
    assert r.status_code == 200
    body = r.json()
    assert set(body) == {"token", "expiresAt", "user", "companies"}
    assert set(body["user"]) == {"id", "email", "fullName", "role", "title"}
    assert body["user"]["role"] == "client"
    # у одного человека — две компании, обе с должностью
    assert [c["name"] for c in body["companies"]] == ["ООО «СтанкоПром»", "ООО «СтанкоПром Сервис»"]
    assert set(body["companies"][0]) == {
        "id",
        "name",
        "inn",
        "legalForm",
        "okved",
        "okvedName",
        "segment",
        "region",
        "position",
    }


async def test_analyst_has_role_and_no_companies(client):
    body = (await login(client, "analyst@demo.ru")).json()
    assert body["user"]["role"] == "analyst"
    assert body["user"]["title"] == "Кредитный аналитик, МСБ"
    assert body["companies"] == []


async def test_email_is_case_insensitive(client):
    assert (await login(client, "  Coffee@DEMO.ru ")).status_code == 200


async def test_wrong_password_and_unknown_email_look_the_same(client):
    a = await login(client, "coffee@demo.ru", "wrong")
    b = await login(client, "nobody@demo.ru", "wrong")
    assert a.status_code == b.status_code == 401
    assert a.json() == b.json() == {"code": "invalid_credentials", "message": "Неверный email или пароль."}


async def test_validation_error_format(client):
    r = await client.post("/api/v1/auth/login", json={"email": "not-an-email", "password": ""})
    assert r.status_code == 422
    body = r.json()
    assert body["code"] == "validation_error"
    assert body["details"] == {"email": "Введите корректный email", "password": "Обязательное поле"}


async def test_password_is_stored_as_argon2(session):
    user = await session.scalar(select(User).where(User.email == "coffee@demo.ru"))
    assert user.password_hash.startswith("$argon2id$")
    assert "demo" not in user.password_hash


# ----------------------------------------------------------- токен


async def test_me_returns_same_session(client):
    token = (await login(client)).json()["token"]
    r = await client.get(ME, headers=bearer(token))
    assert r.status_code == 200
    assert r.json()["token"] == token
    assert r.json()["user"]["email"] == "coffee@demo.ru"


async def test_me_without_token(client):
    r = await client.get(ME)
    assert r.status_code == 401
    assert r.json()["code"] == "unauthorized"
    assert r.headers["WWW-Authenticate"] == "Bearer"


async def test_tampered_token_rejected(client):
    token = (await login(client)).json()["token"]
    head, payload, sig = token.split(".")
    assert (await client.get(ME, headers=bearer(f"{head}.{payload}.{sig[::-1]}"))).status_code == 401


def _forge(**overrides) -> str:
    s = get_settings()
    now = datetime.now(UTC)
    claims = {
        "sub": "c08113d1-2814-5a43-b051-582c920962cd",
        "role": "client",
        "tv": 0,
        "iss": s.jwt_issuer,
        "aud": s.jwt_audience,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=5)).timestamp()),
    }
    claims.update(overrides)
    return jwt.encode(claims, s.jwt_secret.get_secret_value(), algorithm="HS256")


async def test_valid_forged_token_with_right_secret_works(client):
    # контрольный тест: корректно подписанный токен принимается
    assert (await client.get(ME, headers=bearer(_forge()))).status_code == 200


async def test_expired_token_rejected(client):
    past = int((datetime.now(UTC) - timedelta(minutes=1)).timestamp())
    assert (await client.get(ME, headers=bearer(_forge(exp=past)))).status_code == 401


async def test_wrong_audience_or_issuer_rejected(client):
    assert (await client.get(ME, headers=bearer(_forge(aud="other")))).status_code == 401
    assert (await client.get(ME, headers=bearer(_forge(iss="evil")))).status_code == 401


async def test_alg_none_rejected(client):
    unsigned = jwt.encode({"sub": "c08113d1-2814-5a43-b051-582c920962cd", "tv": 0}, key=None, algorithm="none")
    assert (await client.get(ME, headers=bearer(unsigned))).status_code == 401


async def test_token_signed_with_other_secret_rejected(client):
    s = get_settings()
    bad = jwt.encode(
        {
            "sub": "c08113d1-2814-5a43-b051-582c920962cd",
            "tv": 0,
            "iss": s.jwt_issuer,
            "aud": s.jwt_audience,
            "iat": 1,
            "exp": 4102444800,
        },
        "another-secret-another-secret-12345",
        algorithm="HS256",
    )
    assert (await client.get(ME, headers=bearer(bad))).status_code == 401


# ----------------------------------------------------------- блокировка, отзыв


async def test_lockout_after_max_failed_attempts(client, session):
    n = get_settings().max_failed_logins
    for _ in range(n):
        assert (await login(client, "vector@demo.ru", "bad")).status_code == 401
    # теперь заблокирован — даже с верным паролем
    r = await login(client, "vector@demo.ru", "demo")
    assert r.status_code == 429
    assert r.json()["code"] == "too_many_attempts"
    assert int(r.headers["Retry-After"]) > 0

    # блокировка истекла — вход снова работает, счётчик сброшен
    user = await session.scalar(select(User).where(User.email == "vector@demo.ru"))
    user.locked_until = datetime.now(UTC) - timedelta(seconds=1)
    await session.commit()
    assert (await login(client, "vector@demo.ru", "demo")).status_code == 200
    await session.refresh(user)
    assert user.failed_login_attempts == 0 and user.locked_until is None


async def test_successful_login_resets_failed_counter(client, session):
    await login(client, "start@demo.ru", "bad")
    await login(client, "start@demo.ru", "bad")
    assert (await login(client, "start@demo.ru", "demo")).status_code == 200
    user = await session.scalar(select(User).where(User.email == "start@demo.ru"))
    assert user.failed_login_attempts == 0
    assert user.last_login_at is not None


async def test_deactivated_user_cannot_login_and_token_stops_working(client, session):
    token = (await login(client, "romashka@demo.ru")).json()["token"]
    user = await session.scalar(select(User).where(User.email == "romashka@demo.ru"))
    user.is_active = False
    await session.commit()
    assert (await client.get(ME, headers=bearer(token))).status_code == 401
    assert (await login(client, "romashka@demo.ru")).status_code == 401


async def test_logout_revokes_all_tokens(client):
    t1 = (await login(client)).json()["token"]
    t2 = (await login(client)).json()["token"]
    assert (await client.post("/api/v1/auth/logout", headers=bearer(t1))).status_code == 204
    assert (await client.get(ME, headers=bearer(t1))).status_code == 401
    assert (await client.get(ME, headers=bearer(t2))).status_code == 401
    t3 = (await login(client)).json()["token"]
    assert (await client.get(ME, headers=bearer(t3))).status_code == 200


# ----------------------------------------------------------- аудит, сид, сервис


async def test_auth_events_are_recorded(client, session):
    await login(client, "coffee@demo.ru", "bad")
    await login(client, "coffee@demo.ru", "demo")
    await login(client, "ghost@demo.ru", "x")
    rows = (await session.execute(select(AuthEvent.email, AuthEvent.event).order_by(AuthEvent.id))).all()
    assert [tuple(r) for r in rows] == [
        ("coffee@demo.ru", "login_failed"),
        ("coffee@demo.ru", "login_success"),
        ("ghost@demo.ru", "login_failed"),
    ]


async def test_seed_is_idempotent(session):
    from app.seed.__main__ import seed

    result = await seed(session)
    assert result == {"companies": 0, "users": 0}
    assert await session.scalar(select(func.count()).select_from(User)) == 6


async def test_health_and_ready(client):
    assert (await client.get("/health")).json() == {"status": "ok"}
    assert (await client.get("/ready")).json() == {"status": "ready"}
    r = await client.get("/health", headers={"X-Request-ID": "abc123"})
    assert r.headers["X-Request-ID"] == "abc123"


async def test_openapi_documents_auth(client):
    spec = (await client.get("/openapi.json")).json()
    assert {"/api/v1/auth/login", "/api/v1/auth/me", "/api/v1/auth/logout"} <= set(spec["paths"])


async def test_login_audit_ip_not_spoofable(client, session):
    """В журнал входов пишется адрес, который дописал наш nginx (последний в X-Forwarded-For), а не присланный клиентом."""
    r = await client.post(
        "/api/v1/auth/login",
        json={"email": "coffee@demo.ru", "password": "demo"},
        headers={"X-Forwarded-For": "1.2.3.4, 172.18.0.5"},
    )
    assert r.status_code == 200
    ev = (await session.scalars(select(AuthEvent).order_by(AuthEvent.created_at.desc()))).first()
    assert ev.ip == "172.18.0.5"
