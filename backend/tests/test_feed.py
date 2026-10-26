"""Модуль 4: персональная лента и редакция ленты."""

import mock_services.main as mock_external
from tests.conftest import token_for
from tests.helpers import COMPANY, auth, drain, scenario

URL = "/api/v1/feed?companyId="


async def feed(client, who: str) -> list[dict]:
    r = await client.get(URL + COMPANY[who], headers=await auth(client, who))
    assert r.status_code == 200, r.text
    return r.json()


async def test_feed_is_personal_and_explained(client):
    coffee = await feed(client, "coffee")
    factory = await feed(client, "factory")
    ids_coffee = {i["id"] for i in coffee}
    ids_factory = {i["id"] for i in factory}
    # отраслевые материалы — только своей отрасли
    assert "n-cafe-season" in ids_coffee and "n-cafe-season" not in ids_factory
    assert "n-metal-subsidy" in ids_factory and "n-metal-subsidy" not in ids_coffee
    # региональные — только своему региону
    assert "n-moscow-grant" in ids_coffee and "n-ural-industry" in ids_factory
    assert "n-ural-industry" not in ids_coffee
    # у каждой карточки есть объяснение и формат контракта
    for i in coffee + factory:
        assert i["reason"] and i["kind"] in ("event", "tip", "news") and "publishedAt" in i
    cafe = next(i for i in coffee if i["id"] == "n-cafe-season")
    assert "ОКВЭД 56.10" in cafe["reason"]
    # отсортировано по релевантности
    scores = [i["score"] for i in coffee]
    assert scores == sorted(scores, reverse=True)


async def test_feed_tips_from_sources(client):
    coffee = await feed(client, "coffee")
    assert any(i["id"].startswith("tip-line-") and "Обороты выросли" in i["title"] for i in coffee)
    romashka = await feed(client, "romashka")
    tax = next(i for i in romashka if i["id"].startswith("tip-tax-"))
    assert "184\xa0000\xa0₽" in tax["body"] and tax["category"] == "Для вас"


async def test_feed_survives_source_outage(client):
    mock_external.control = mock_external.Control(failure_rate=1.0)
    items = await feed(client, "romashka")
    assert items, "лента открывается и без внешних систем"
    assert not any(i["id"].startswith("tip-") for i in items)


async def test_feed_shows_application_events_on_top(client, sources):
    h, app = await scenario(client, sources, "vector", "working_capital", 9_000_000, 12)
    assert app["status"] == "COUNTER_OFFER"
    items = await feed(client, "vector")
    top = items[0]
    assert top["kind"] == "event" and top["score"] == 100
    assert top["link"]["to"] == f"/app/applications/{app['id']}"
    assert "ждёт действия" in top["reason"]


async def test_feed_after_issue_has_payment_tip_and_product_interest(client, sources):
    h, app = await scenario(client, sources, "coffee", "working_capital", 1_000_000, 12)
    assert (await client.post(f"/api/v1/applications/{app['id']}/offer/accept", headers=h, json={})).status_code == 200
    r = await client.post(f"/api/v1/applications/{app['id']}/sign", headers=h, json={"agree": True, "password": "demo"})
    assert r.status_code == 200, r.text
    await drain(sources)
    items = await feed(client, "coffee")
    issued = next(i for i in items if i["id"] == f"ev-{app['id']}-issued")
    assert issued["link"]["to"].startswith("/app/loans/")
    assert any(i["id"].startswith("tip-pay-") and i["title"].startswith("Ближайший платёж — ") for i in items)
    cafe = next(i for i in items if i["id"] == "n-cafe-season")
    assert "вы интересовались продуктом «Оборотный кредит»" in cafe["reason"]


async def test_hide_card_is_per_user_and_idempotent(client):
    h = await auth(client, "coffee")
    for _ in range(2):
        r = await client.post("/api/v1/feed/n-key-rate/hide", headers=h)
        assert r.status_code == 204
    assert "n-key-rate" not in {i["id"] for i in await feed(client, "coffee")}
    assert "n-key-rate" in {i["id"] for i in await feed(client, "vector")}


async def test_feed_access_rules(client):
    h = await auth(client, "coffee")
    assert (await client.get(URL + COMPANY["factory"], headers=h)).status_code == 404
    assert (await client.get(URL + COMPANY["coffee"])).status_code == 401
    analyst = await token_for(client, "analyst@demo.ru")
    assert (await client.get(URL + COMPANY["coffee"], headers=analyst)).status_code == 403


async def test_news_editorial(client):
    analyst = await token_for(client, "analyst@demo.ru")
    body = {
        "id": "n-test-bakery",
        "category": "Отрасль",
        "title": "Пекарням: новая программа поддержки",
        "body": "Тестовый материал для пищевого производства.",
        "okved": ["10"],
        "okvedLabel": "пищевое производство",
        "link": {"label": "Подобрать", "to": "/app/financing"},
    }
    r = await client.post("/api/v1/bank/news", headers=analyst, json=body)
    assert r.status_code == 201, r.text
    assert (await client.post("/api/v1/bank/news", headers=analyst, json=body)).status_code == 409
    # внешний URL в ссылке запрещён
    bad = {**body, "id": "n-bad", "link": {"label": "x", "to": "https://evil.example"}}
    assert (await client.post("/api/v1/bank/news", headers=analyst, json=bad)).status_code == 422
    assert "n-test-bakery" in {i["id"] for i in await feed(client, "romashka")}
    assert "n-test-bakery" not in {i["id"] for i in await feed(client, "coffee")}
    r = await client.patch("/api/v1/bank/news/n-test-bakery", headers=analyst, json={"isActive": False})
    assert r.status_code == 200 and r.json()["isActive"] is False
    assert "n-test-bakery" not in {i["id"] for i in await feed(client, "romashka")}
    # клиенту редакция недоступна
    assert (await client.get("/api/v1/bank/news", headers=await auth(client, "coffee"))).status_code == 403


async def test_hidden_cards_can_be_restored(client):
    h = await auth(client, "coffee")
    hidden_url = f"/api/v1/feed/hidden?companyId={COMPANY['coffee']}"
    assert (await client.get(hidden_url, headers=h)).json() == []
    assert (await client.post("/api/v1/feed/n-key-rate/hide", headers=h)).status_code == 204
    hidden = (await client.get(hidden_url, headers=h)).json()
    assert [i["id"] for i in hidden] == ["n-key-rate"]
    for _ in range(2):  # идемпотентно
        assert (await client.delete("/api/v1/feed/n-key-rate/hide", headers=h)).status_code == 204
    assert "n-key-rate" in {i["id"] for i in await feed(client, "coffee")}
    assert (await client.get(hidden_url, headers=h)).json() == []


async def test_payment_reminder_and_events_cannot_be_hidden(client, session):
    from app.seed.applications import seed_demo_applications

    await seed_demo_applications(session)  # у кофейни появляется действующий кредит
    items = await feed(client, "coffee")
    pay = next(i for i in items if i["id"].startswith("tip-pay-"))
    assert pay["hideable"] is False
    assert next(i for i in items if i["kind"] == "news")["hideable"] is True
    h = await auth(client, "coffee")
    r = await client.post(f"/api/v1/feed/{pay['id']}/hide", headers=h)
    assert r.status_code == 422 and r.json()["code"] == "not_hideable"
    assert (await client.post("/api/v1/feed/ev-123-APPROVED/hide", headers=h)).status_code == 422
