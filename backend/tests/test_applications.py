import uuid

from tests.helpers import COMPANY, auth, draft, drain, fill_and_submit, get_app, scenario

APPS = "/api/v1/applications"


# ---------------------------------------------------------------- черновик


async def test_draft_is_prefilled_from_sources(client):
    h = await auth(client, "coffee")
    app = await draft(client, h, "coffee", "working_capital", 1_500_000, 12)
    assert app["status"] == "DRAFT" and app["number"] == "1041"
    assert app["company"]["inn"] == "771345678963" and app["company"]["source"] == "egrul"
    assert app["financials"]["monthlyRevenueSource"] == "bank" and app["financials"]["monthlyRevenue"] > 900_000
    assert app["financials"]["currentDebtPayment"] == 74_200  # свой кредит в Альфа-Банке подставлен
    assert app["contact"] == {"fullName": "Анна Смирнова", "position": "Индивидуальный предприниматель"}
    assert app["allowedActions"] == ["edit", "submit", "cancel"]


async def test_draft_amount_is_clamped_to_product(client):
    h = await auth(client, "coffee")
    app = await draft(client, h, "coffee", "overdraft", 99_000_000, 120)
    assert app["amount"] == 10_000_000 and app["termMonths"] == 12


async def test_patch_autosave_and_product_change(client):
    h = await auth(client, "coffee")
    app = await draft(client, h, "coffee", "working_capital", 1_500_000, 12)
    r = await client.patch(
        f"{APPS}/{app['id']}",
        headers=h,
        json={"productCode": "credit_line", "draftStep": 3, "purposeText": "контракты"},
    )
    body = r.json()
    assert (
        body["productTitle"] == "Кредитная линия" and body["draftStep"] == 3 and body["version"] == app["version"] + 1
    )


async def test_list_for_company(client):
    h = await auth(client, "coffee")
    await draft(client, h, "coffee", "working_capital", 1_500_000, 12)
    r = await client.get(APPS, headers=h, params={"companyId": COMPANY["coffee"]})
    assert r.status_code == 200 and len(r.json()) == 1


# ---------------------------------------------------------------- отправка


async def test_submit_requires_idempotency_key_and_valid_data(client):
    h = await auth(client, "coffee")
    app = await draft(client, h, "coffee", "working_capital", 1_500_000, 12)
    r = await client.post(f"{APPS}/{app['id']}/submit", headers=h)
    assert r.status_code == 400 and r.json()["code"] == "idempotency_key_required"
    r = await client.post(f"{APPS}/{app['id']}/submit", headers={**h, "Idempotency-Key": "k1"})
    assert r.status_code == 422
    assert set(r.json()["details"]) == {"companyConfirmed", "consentBki", "consentPersonalData"}


async def test_submit_is_idempotent(client):
    h = await auth(client, "coffee")
    app = await draft(client, h, "coffee", "working_capital", 1_500_000, 12)
    first = await fill_and_submit(client, h, app, key="same-key")
    again = await client.post(f"{APPS}/{app['id']}/submit", headers={**h, "Idempotency-Key": "same-key"})
    assert again.status_code == 200 and again.json()["version"] == first["version"]  # повтор ничего не изменил
    other = await draft(client, h, "coffee", "working_capital", 1_000_000, 12)
    await client.patch(
        f"{APPS}/{other['id']}",
        headers=h,
        json={"companyConfirmed": True, "consentBki": True, "consentPersonalData": True},
    )
    r = await client.post(f"{APPS}/{other['id']}/submit", headers={**h, "Idempotency-Key": "same-key"})
    assert r.status_code == 409


async def test_submitted_application_cannot_be_edited(client):
    h = await auth(client, "coffee")
    app = await draft(client, h, "coffee", "working_capital", 1_500_000, 12)
    await fill_and_submit(client, h, app)
    r = await client.patch(f"{APPS}/{app['id']}", headers=h, json={"amount": 2_000_000})
    assert r.status_code == 409 and r.json()["code"] == "invalid_transition"


# ---------------------------------------------------------------- ветки конвейера


async def test_coffee_full_path_to_money(client, sources):
    h, app = await scenario(client, sources, "coffee", "working_capital", 1_500_000, 12)
    assert app["status"] == "APPROVED"
    assert [c["state"] for c in app["checks"]] == ["done"] * 6
    assert app["offer"]["amount"] == 1_500_000 and app["decision"]["decidedBy"] == "auto"
    assert app["allowedActions"] == ["accept_offer", "decline_offer"]

    r = await client.post(f"{APPS}/{app['id']}/offer/accept", headers=h, json={})
    assert r.json()["status"] == "SIGNING"
    r = await client.post(f"{APPS}/{app['id']}/sign", headers=h, json={"agree": True, "password": "wrong"})
    assert r.status_code == 422 and r.json()["code"] == "invalid_password"
    r = await client.post(f"{APPS}/{app['id']}/sign", headers=h, json={"agree": False, "password": "demo"})
    assert r.status_code == 422 and r.json()["code"] == "agreement_required"
    r = await client.post(f"{APPS}/{app['id']}/sign", headers=h, json={"agree": True, "password": "demo"})
    assert r.json()["status"] == "DISBURSING"

    await drain(sources)
    app = await get_app(client, h, app["id"])
    assert app["status"] == "ISSUED" and app["loanId"]
    loan = (await client.get(f"/api/v1/loans/{app['loanId']}", headers=h)).json()
    assert loan["amount"] == 1_500_000 and len(loan["schedule"]) == 12 and loan["schedule"][-1]["balance"] == 0
    assert loan["documentHash"].startswith("sha256:") and loan["signatureId"].startswith("PEP-")
    # деньги действительно зачислены в банковской системе
    ov = (await client.get(f"/api/v1/companies/{COMPANY['coffee']}/overview", headers=h)).json()
    assert ov["accountBalance"] == 386_400 + 1_500_000

    titles = [e["title"] for e in (await client.get(f"{APPS}/{app['id']}/events", headers=h)).json()]
    assert titles[0] == "Создан черновик заявки" and titles[-1] == "Деньги зачислены на расчётный счёт"
    assert "Кредитная история получена" in titles


async def test_vector_counter_offer_term_choice(client, sources):
    h, app = await scenario(client, sources, "vector", "working_capital", 8_000_000, 12)
    assert app["status"] == "COUNTER_OFFER"
    o = app["offer"]
    assert o["kind"] == "counter" and o["amount"] < 8_000_000 and o["maxTermMonths"] > o["minTermMonths"]
    r = await client.post(f"{APPS}/{app['id']}/offer/accept", headers=h, json={"termMonths": o["minTermMonths"]})
    accepted = r.json()["offer"]
    assert (
        accepted["termMonths"] == o["minTermMonths"] and accepted["amount"] < o["amount"]
    )  # короче срок — меньше сумма


async def test_romashka_rejected_with_reasons(client, sources):
    _, app = await scenario(client, sources, "romashka", "working_capital", 2_000_000, 12)
    assert app["status"] == "REJECTED" and app["offer"] is None
    assert app["decision"]["advice"] and any(r["kind"] == "negative" for r in app["decision"]["reasons"])


async def test_start_needs_documents_then_manual_review(client, sources):
    h, app = await scenario(client, sources, "start", "credit_line", 3_000_000, 12, purpose="contracts")
    assert app["status"] == "NEEDS_INFO" and len(app["requiredDocuments"]) == 2
    url = f"{APPS}/{app['id']}"
    assert (await client.post(f"{url}/provide-info", headers=h)).status_code == 422

    r = await client.post(
        f"{url}/documents",
        headers=h,
        data={"code": "lease_contract"},
        files={"file": ("a.pdf", b"%PDF-1.4", "application/pdf")},
    )
    assert r.status_code == 422 and r.json()["code"] == "unexpected_document"
    r = await client.post(
        f"{url}/documents",
        headers=h,
        data={"code": "bank_statement"},
        files={"file": ("a.exe", b"MZ", "application/octet-stream")},
    )
    assert r.status_code == 422 and r.json()["code"] == "file_type_not_allowed"

    for code in ("financial_statements", "bank_statement"):
        r = await client.post(
            f"{url}/documents",
            headers=h,
            data={"code": code},
            files={"file": (f"{code}.pdf", b"%PDF-1.4 demo", "application/pdf")},
        )
        assert r.status_code == 200, r.text
    app = r.json()
    assert len(app["documents"]) == 2 and app["documents"][0]["extracted"]
    assert "provide_info" in app["allowedActions"]

    r = await client.post(f"{url}/provide-info", headers=h)
    assert r.json()["status"] == "SUBMITTED"
    await drain(sources)
    app = await get_app(client, h, app["id"])
    assert app["status"] == "MANUAL_REVIEW"
    titles = [e["title"] for e in (await client.get(f"{url}/events", headers=h)).json()]
    assert "Проверка продолжена" in titles  # источники повторно не запрашивались


async def test_bki_outage_retries_and_recovers(client, sources):
    await client.put("/api/v1/demo/settings", json={"bkiDown": True})
    h = await auth(client, "coffee")
    app = await draft(client, h, "coffee", "working_capital", 1_500_000, 12)
    await fill_and_submit(client, h, app)
    await drain(sources)
    app = await get_app(client, h, app["id"])
    assert app["status"] == "CHECKING"
    bki = next(c for c in app["checks"] if c["code"] == "bki")
    assert bki["state"] == "retrying" and "попытка" in bki["note"]
    assert "временно не отвечает" in app["processingNote"]

    await client.put("/api/v1/demo/settings", json={"bkiDown": False})
    await drain(sources)
    app = await get_app(client, h, app["id"])
    assert app["status"] == "APPROVED"
    titles = [e["title"] for e in (await client.get(f"{APPS}/{app['id']}/events", headers=h)).json()]
    assert (
        "БКИ не отвечает — повторная попытка 1" in titles
        and "БКИ снова доступно — кредитная история получена" in titles
    )


# ---------------------------------------------------------------- отмена, доступ


async def test_cancel_rules(client, sources):
    h = await auth(client, "coffee")
    app = await draft(client, h, "coffee", "working_capital", 1_500_000, 12)
    assert (await client.post(f"{APPS}/{app['id']}/cancel", headers=h)).json()["status"] == "CANCELLED"
    _, approved = await scenario(client, sources, "coffee", "working_capital", 1_500_000, 12)
    assert (
        await client.post(f"{APPS}/{approved['id']}/cancel", headers=await auth(client, "coffee"))
    ).status_code == 409


async def test_foreign_application_is_hidden(client):
    h = await auth(client, "coffee")
    app = await draft(client, h, "coffee", "working_capital", 1_500_000, 12)
    other = await auth(client, "vector")
    assert (await client.get(f"{APPS}/{app['id']}", headers=other)).status_code == 404
    assert (await client.post(f"{APPS}/{app['id']}/cancel", headers=other)).status_code == 404
    assert (await client.get(APPS, headers=other, params={"companyId": COMPANY["coffee"]})).status_code == 404
    assert (await client.get(f"{APPS}/{uuid.uuid4()}", headers=h)).status_code == 404


async def test_roles_are_enforced(client):
    analyst = await auth(client, "analyst")
    assert (await client.get(APPS, headers=analyst, params={"companyId": COMPANY["coffee"]})).status_code == 403
    clientside = await auth(client, "coffee")
    assert (await client.get("/api/v1/bank/queue", headers=clientside)).status_code == 403
