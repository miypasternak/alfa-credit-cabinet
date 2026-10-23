"""Помощники для сценарных тестов заявок."""

import uuid
from datetime import UTC, datetime, timedelta

from app.db.session import get_sessionmaker
from app.services.pipeline import run_due

COMPANY = {
    "coffee": "d38625fb-37ac-5bda-891e-27fba669438b",
    "vector": "4ea66ea6-8c0a-5673-8d67-fa7a61e6652f",
    "start": "2a97b351-3e2f-571b-8714-57be523c0d62",
    "romashka": "58f8451b-0bad-562a-b789-0085b868de3f",
    "factory": "58eb5fc7-3f1c-5e80-9b1f-825afc405d4a",
}


async def auth(client, who: str) -> dict[str, str]:
    r = await client.post("/api/v1/auth/login", json={"email": f"{who}@demo.ru", "password": "demo"})
    return {"Authorization": f"Bearer {r.json()['token']}"}


async def drain(sources, *, minutes: int = 60) -> None:
    """Прокручивает конвейер «вперёд во времени», пока все готовые шаги не выполнятся."""
    for _ in range(10):
        async with get_sessionmaker()() as session:
            done = await run_due(session, sources, now=datetime.now(UTC) + timedelta(minutes=minutes))
        if not done:
            return


async def draft(client, h, who: str, product: str, amount: int, term: int, purpose: str = "stock") -> dict:
    r = await client.post(
        "/api/v1/applications",
        headers=h,
        json={
            "companyId": COMPANY[who],
            "productCode": product,
            "amount": amount,
            "termMonths": term,
            "purpose": purpose,
        },
    )
    assert r.status_code == 201, r.text
    return r.json()


async def fill_and_submit(client, h, app: dict, *, revenue: int | None = None, key: str | None = None) -> dict:
    patch = {"companyConfirmed": True, "consentBki": True, "consentPersonalData": True}
    if revenue is not None:
        patch["financials"] = {**app["financials"], "monthlyRevenue": revenue, "monthlyRevenueSource": "client"}
    r = await client.patch(f"/api/v1/applications/{app['id']}", headers=h, json=patch)
    assert r.status_code == 200, r.text
    r = await client.post(
        f"/api/v1/applications/{app['id']}/submit", headers={**h, "Idempotency-Key": key or uuid.uuid4().hex}
    )
    assert r.status_code == 200, r.text
    return r.json()


async def get_app(client, h, app_id: str) -> dict:
    return (await client.get(f"/api/v1/applications/{app_id}", headers=h)).json()


async def scenario(client, sources, who: str, product: str, amount: int, term: int, **kw) -> tuple[dict, dict]:
    h = await auth(client, who)
    app = await draft(client, h, who, product, amount, term, kw.pop("purpose", "stock"))
    await fill_and_submit(client, h, app, **kw)
    await drain(sources)
    return h, await get_app(client, h, app["id"])
