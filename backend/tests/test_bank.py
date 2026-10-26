from app.db.session import get_sessionmaker
from app.seed.applications import seed_demo_applications
from tests.helpers import auth, draft, drain, get_app, scenario

BANK = "/api/v1/bank"


async def test_factory_manual_review_and_analyst_counter(client, sources):
    h, app = await scenario(
        client, sources, "factory", "investment", 25_000_000, 60, purpose="equipment", revenue=12_000_000
    )
    assert app["status"] == "MANUAL_REVIEW"
    a = await auth(client, "analyst")

    queue = (await client.get(f"{BANK}/queue", headers=a)).json()
    item = next(q for q in queue if q["id"] == app["id"])
    assert "Расхождение данных" in item["flags"] and "Выше лимита автомата" in item["flags"] and item["grade"] in "AB"

    view = (await client.get(f"{BANK}/applications/{app['id']}", headers=a)).json()
    assert view["scoring"]["modelVersion"] == "scorecard-v1.2"
    disc = {d["field"]: d for d in view["discrepancies"]}
    assert 25 <= disc["monthlyRevenue"]["deltaPct"] <= 40
    assert view["sources"]["egrul"]["inn"] == "6623014563" and len(view["sources"]["turnover"]) == 12
    assert any(x.startswith("⚠ Выручка") for x in view["aiSummary"])

    base = {"action": "counter", "amount": 20_000_000, "termMonths": 60, "comment": "Сумма снижена с учётом оборотов"}
    stale = await client.post(
        f"{BANK}/applications/{app['id']}/decision",
        headers=a,
        json={**base, "version": view["application"]["version"] - 1},
    )
    assert stale.status_code == 409 and stale.json()["code"] == "version_conflict"
    no_comment = await client.post(
        f"{BANK}/applications/{app['id']}/decision",
        headers=a,
        json={**base, "comment": " ", "version": view["application"]["version"]},
    )
    assert no_comment.status_code == 422
    r = await client.post(
        f"{BANK}/applications/{app['id']}/decision", headers=a, json={**base, "version": view["application"]["version"]}
    )
    assert r.status_code == 200 and r.json()["application"]["status"] == "COUNTER_OFFER"

    mine = await get_app(client, h, app["id"])
    assert mine["status"] == "COUNTER_OFFER" and mine["offer"]["amount"] == 20_000_000
    assert (
        mine["decision"]["decidedBy"] == "analyst"
        and mine["decision"]["analystComment"] == "Сумма снижена с учётом оборотов"
    )

    accepted = (await client.post(f"/api/v1/applications/{app['id']}/offer/accept", headers=h, json={})).json()
    assert (accepted["amount"], accepted["termMonths"]) == (20_000_000, 60)
    assert accepted["offer"]["requestedAmount"] == 25_000_000
    view = (await client.get(f"{BANK}/applications/{app['id']}", headers=a)).json()
    assert view["application"]["amount"] == 20_000_000

    notes = (await client.get("/api/v1/notifications", headers=h)).json()
    assert any("специалист предложил" in n["title"] for n in notes)
    analyst_notes = (await client.get("/api/v1/notifications", headers=a)).json()
    assert any("передана кредитному специалисту" in n["title"] for n in analyst_notes)


async def test_analyst_approve_keeps_requested_terms(client, sources):
    h, app = await scenario(client, sources, "factory", "investment", 25_000_000, 60, purpose="equipment")
    a = await auth(client, "analyst")
    url = f"{BANK}/applications/{app['id']}/decision"
    version = (await client.get(f"{BANK}/applications/{app['id']}", headers=a)).json()["application"]["version"]
    base = {"action": "approve", "comment": "Показатели подтверждены", "version": version}

    for extra, field in (({"amount": 20_000_000}, "amount"), ({"termMonths": 48}, "termMonths")):
        r = await client.post(url, headers=a, json={**base, **extra})
        assert r.status_code == 422 and r.json()["code"] == "approve_terms_fixed" and field in r.json()["details"]

    # те же значения, что в заявке, не ошибка; без суммы и срока — тоже
    same = await client.post(url, headers=a, json={**base, "amount": 25_000_000, "termMonths": 60})
    assert same.status_code == 200
    mine = await get_app(client, h, app["id"])
    assert mine["status"] == "APPROVED" and (mine["offer"]["amount"], mine["offer"]["termMonths"]) == (25_000_000, 60)


async def test_analyst_counter_must_change_terms(client, sources):
    _, app = await scenario(client, sources, "factory", "investment", 25_000_000, 60, purpose="equipment")
    a = await auth(client, "analyst")
    url = f"{BANK}/applications/{app['id']}/decision"
    version = (await client.get(f"{BANK}/applications/{app['id']}", headers=a)).json()["application"]["version"]
    base = {"action": "counter", "comment": "Другие условия", "version": version}
    for extra in ({}, {"amount": 25_000_000, "termMonths": 60}):
        r = await client.post(url, headers=a, json={**base, **extra})
        assert r.status_code == 422 and r.json()["code"] == "counter_same_as_request"
    r = await client.post(
        url, headers=a, json={**base, "termMonths": 72}
    )  # меняем только срок — это уже контрпредложение
    assert r.status_code == 200 and r.json()["application"]["status"] == "COUNTER_OFFER"
    assert (r.json()["application"]["offer"]["amount"], r.json()["application"]["offer"]["termMonths"]) == (
        25_000_000,
        72,
    )


async def test_analyst_counter_within_product_and_request(client, sources):
    _, app = await scenario(client, sources, "factory", "investment", 25_000_000, 60, purpose="equipment")
    a = await auth(client, "analyst")
    url = f"{BANK}/applications/{app['id']}/decision"
    version = (await client.get(f"{BANK}/applications/{app['id']}", headers=a)).json()["application"]["version"]
    base = {"action": "counter", "comment": "Другие условия", "version": version}
    # больше, чем просит клиент, ниже минимума продукта и срок вне границ — ошибка, а не молчаливая подрезка
    for extra, field, text in (
        ({"amount": 30_000_000}, "amount", "Не больше запрошенной суммы"),
        ({"amount": 1_000_000}, "amount", "Минимум для продукта"),
        ({"amount": 20_000_000, "termMonths": 100}, "termMonths", "Срок — от"),
    ):
        r = await client.post(url, headers=a, json={**base, **extra})
        assert r.status_code == 422 and r.json()["code"] == "counter_out_of_range", r.text
        assert text in r.json()["details"][field]
    r = await client.post(url, headers=a, json={**base, "amount": 20_000_000, "termMonths": 72})
    assert r.status_code == 200 and r.json()["application"]["offer"]["amount"] == 20_000_000


async def test_revenue_limit_200m(client):
    h = await auth(client, "coffee")
    app = await draft(client, h, "coffee", "working_capital", 1_500_000, 12)
    fin = {**app["financials"], "monthlyRevenueSource": "client"}
    url = f"/api/v1/applications/{app['id']}"
    r = await client.patch(url, headers=h, json={"financials": {**fin, "monthlyRevenue": 200_000_001}})
    assert r.status_code == 422 and r.json()["details"]["monthlyRevenue"] == "Слишком большое значение"
    r = await client.patch(url, headers=h, json={"financials": {**fin, "currentDebtPayment": 10**12}})
    assert r.status_code == 422 and "currentDebtPayment" in r.json()["details"]
    ok = await client.patch(url, headers=h, json={"financials": {**fin, "monthlyRevenue": 200_000_000}})
    assert ok.status_code == 200


async def test_analyst_requests_documents(client, sources):
    h, app = await scenario(client, sources, "factory", "investment", 25_000_000, 60, purpose="equipment")
    a = await auth(client, "analyst")
    version = (await client.get(f"{BANK}/applications/{app['id']}", headers=a)).json()["application"]["version"]
    r = await client.post(
        f"{BANK}/applications/{app['id']}/decision",
        headers=a,
        json={
            "action": "request_info",
            "documents": ["equipment_invoice"],
            "comment": "Нужен счёт",
            "version": version,
        },
    )
    assert r.json()["application"]["status"] == "NEEDS_INFO"
    mine = await get_app(client, h, app["id"])
    assert [d["code"] for d in mine["requiredDocuments"]] == ["equipment_invoice"]


async def test_decision_only_in_manual_review(client, sources):
    _, app = await scenario(client, sources, "coffee", "working_capital", 1_500_000, 12)
    a = await auth(client, "analyst")
    r = await client.post(
        f"{BANK}/applications/{app['id']}/decision",
        headers=a,
        json={"action": "reject", "comment": "x", "version": app["version"]},
    )
    assert r.status_code == 409


async def test_seeded_queue_and_loan(client, sources):
    async with get_sessionmaker()() as s:
        assert await seed_demo_applications(s) == 3
        assert await seed_demo_applications(s) == 0  # идемпотентно
    await drain(sources)
    a = await auth(client, "analyst")
    queue = {q["companyName"]: q for q in (await client.get(f"{BANK}/queue", headers=a)).json()}
    assert queue["ООО «ГрадСтрой»"]["status"] == "MANUAL_REVIEW"
    assert queue["ИП Кузнецов Р. А."]["status"] == "MANUAL_REVIEW"
    h = await auth(client, "coffee")
    loans = (
        await client.get("/api/v1/loans", headers=h, params={"companyId": "d38625fb-37ac-5bda-891e-27fba669438b"})
    ).json()
    assert len(loans) == 1 and loans[0]["contractNumber"] == "КД-2026-000817" and loans[0]["outstanding"] < 800_000


async def test_demo_reset(client, sources):
    await scenario(client, sources, "coffee", "working_capital", 1_500_000, 12)
    assert (await client.post("/api/v1/demo/reset")).status_code == 204
    h = await auth(client, "coffee")
    apps = (
        await client.get(
            "/api/v1/applications", headers=h, params={"companyId": "d38625fb-37ac-5bda-891e-27fba669438b"}
        )
    ).json()
    assert [x["number"] for x in apps] == ["1041"]  # осталась только демо-заявка с выданным кредитом
    assert (await client.get("/api/v1/demo/settings")).json() == {"bkiDown": False, "speed": 1}


async def test_consents_recorded_on_submit(client, sources):
    """152-ФЗ: при отправке фиксируются редакция текста, время и адрес; адрес — тот, что дописал наш nginx."""
    h = await auth(client, "coffee")
    app = await draft(client, h, "coffee", "working_capital", 500_000, 12)
    await client.patch(
        f"/api/v1/applications/{app['id']}",
        headers=h,
        json={"companyConfirmed": True, "consentBki": True, "consentPersonalData": True},
    )
    r = await client.post(
        f"/api/v1/applications/{app['id']}/submit",
        headers={**h, "Idempotency-Key": "consent-1", "X-Forwarded-For": "6.6.6.6, 10.0.0.7"},
    )
    assert r.status_code == 200, r.text
    view = (await client.get(f"{BANK}/applications/{app['id']}", headers=await auth(client, "analyst"))).json()
    c = view["consents"]
    assert c["given"] and c["recorded"] and c["version"] == "25.10.2026" and c["ip"] == "10.0.0.7"
    assert c["acceptedAt"].startswith(r.json()["submittedAt"][:16])


async def test_seeded_application_without_consent_journal(client, sources):
    async with get_sessionmaker()() as session:
        await seed_demo_applications(session)
    await drain(sources)
    a = await auth(client, "analyst")
    queue = (await client.get(f"{BANK}/queue", headers=a)).json()
    view = (await client.get(f"{BANK}/applications/{queue[0]['id']}", headers=a)).json()
    assert view["consents"]["given"] and not view["consents"]["recorded"]
