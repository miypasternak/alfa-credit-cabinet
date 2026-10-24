import uuid
from datetime import UTC, datetime, timedelta

from app.core.config import get_settings
from app.db.session import get_sessionmaker
from app.services.pipeline import run_due
from tests.conftest import token_for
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


async def test_counter_offer_terms_become_application_terms(client, sources):
    """После принятия контрпредложения сумма и срок заявки — принятые; кредит выдан на них же; запрос сохранён."""
    h, app = await scenario(client, sources, "vector", "working_capital", 8_000_000, 12)
    o = app["offer"]
    assert app["status"] == "COUNTER_OFFER" and (app["amount"], app["termMonths"]) == (8_000_000, 12)  # до принятия
    r = await client.post(f"{APPS}/{app['id']}/offer/accept", headers=h, json={"termMonths": o["maxTermMonths"]})
    body = r.json()
    acc = body["offer"]
    assert (
        (body["amount"], body["termMonths"])
        == (acc["amount"], acc["termMonths"])
        == (acc["amount"], o["maxTermMonths"])
    )
    assert (acc["requestedAmount"], acc["requestedTermMonths"]) == (8_000_000, 12)
    assert body["version"] > app["version"]

    await client.post(f"{APPS}/{app['id']}/sign", headers=h, json={"agree": True, "password": "demo"})
    await drain(sources)
    app = await get_app(client, h, app["id"])
    loan = (await client.get(f"/api/v1/loans/{app['loanId']}", headers=h)).json()
    assert app["status"] == "ISSUED" and (loan["amount"], loan["termMonths"]) == (app["amount"], app["termMonths"])

    a = await auth(client, "analyst")
    row = next(q for q in (await client.get("/api/v1/bank/queue?filter=all", headers=a)).json() if q["id"] == app["id"])
    view = (await client.get(f"/api/v1/bank/applications/{app['id']}", headers=a)).json()["application"]
    assert (
        (row["amount"], row["termMonths"])
        == (view["amount"], view["termMonths"])
        == (loan["amount"], loan["termMonths"])
    )


async def test_declined_offer_keeps_requested_terms(client, sources):
    h, app = await scenario(client, sources, "vector", "working_capital", 8_000_000, 12)
    r = await client.post(f"{APPS}/{app['id']}/offer/decline", headers=h)
    assert r.json()["status"] == "CLOSED" and (r.json()["amount"], r.json()["termMonths"]) == (8_000_000, 12)


def test_retry_delay_grows_exponentially_with_cap():
    from app.services.pipeline import retry_delay_s

    scale = get_settings().pipeline_step_seconds / 1.5
    got = [round(retry_delay_s(n, 1) / scale, 6) for n in range(1, 8)]
    assert got == [3, 6, 12, 24, 30, 30, 30]
    assert retry_delay_s(4, 10) == retry_delay_s(4, 1) / 10  # ускорение демо делит паузу
    assert retry_delay_s(5, 1, jitter=1.2) == 30 * scale * 1.2  # разброс поверх потолка, не больше ±20%


async def _tick(sources, at):
    async with get_sessionmaker()() as session:
        await run_due(session, sources, now=at)


async def test_long_bki_outage_switches_to_reconnect_message(client, sources):
    await client.put("/api/v1/demo/settings", json={"bkiDown": True})
    h = await auth(client, "coffee")
    a = await auth(client, "analyst")
    app = await draft(client, h, "coffee", "working_capital", 1_500_000, 12)
    await fill_and_submit(client, h, app)
    url = f"{APPS}/{app['id']}"
    at = datetime.now(UTC)
    attempts = 0
    while attempts < 12:  # шаги конвейера до БКИ, затем 12 неудачных попыток
        at += timedelta(minutes=5)
        await _tick(sources, at)
        attempts = (await client.get(f"/api/v1/bank/applications/{app['id']}", headers=a)).json()["sourceAttempts"]
        cur = await get_app(client, h, app["id"])
        bki = next(c for c in cur["checks"] if c["code"] == "bki")
        if 0 < attempts <= 10:
            assert f"попытка {attempts}" in bki["note"] and cur["etaNote"] is None
        elif attempts > 10:
            assert "попытка" not in bki["note"] and "восстановить соединение с бюро" in bki["note"]
            assert "дольше обычного" in cur["processingNote"] and cur["etaNote"] == "зависит от бюро"
    events = (await client.get(f"{url}/events", headers=h)).json()
    titles = [e["title"] for e in events]
    assert [t for t in titles if t.startswith("БКИ не отвечает — повторная попытка")] == [
        f"БКИ не отвечает — повторная попытка {i}" for i in (1, 2, 3)
    ]
    assert titles.count("Бюро не отвечает дольше обычного — продолжаем попытки") == 1
    assert any("Следующая попытка через" in (e.get("description") or "") for e in events)

    await client.put("/api/v1/demo/settings", json={"bkiDown": False})
    for _ in range(10):
        at += timedelta(minutes=5)
        await _tick(sources, at)
    cur = await get_app(client, h, app["id"])
    assert cur["status"] == "APPROVED" and cur["etaNote"] is None
    assert "БКИ снова доступно — кредитная история получена" in [
        e["title"] for e in (await client.get(f"{url}/events", headers=h)).json()
    ]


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
    assert r.status_code == 422 and r.json()["code"] == "file_type_not_allowed" and "a.exe" in r.json()["message"]
    big = b"%PDF" + b"0" * (15 * 1024 * 1024)  # чуть больше 15 МБ
    r = await client.post(
        f"{url}/documents",
        headers=h,
        data={"code": "bank_statement"},
        files={"file": ("scan.pdf", big, "application/pdf")},
    )
    body = r.json()
    assert r.status_code == 422 and body["code"] == "file_too_large"
    assert "больше 15 МБ" in body["message"] and "scan.pdf" in body["message"] and body["details"]["maxMb"] == 15
    near = b"%PDF" + b"0" * (14 * 1024 * 1024)  # 14 МБ — проходит
    r = await client.post(
        f"{url}/documents",
        headers=h,
        data={"code": "bank_statement"},
        files={"file": ("big-ok.pdf", near, "application/pdf")},
    )
    assert r.status_code == 200, r.text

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


# ------------------------------------------------------------------ удаление из списка и постраничный вывод


async def _cancelled(client, h, who: str = "coffee") -> dict:
    app = await draft(client, h, who, "working_capital", 1_000_000, 12)
    r = await client.post(f"/api/v1/applications/{app['id']}/cancel", headers=h)
    assert r.status_code == 200 and r.json()["status"] == "CANCELLED"
    assert r.json()["allowedActions"] == ["delete"]
    return app


async def test_delete_cancelled_from_client_list(client):
    h = await auth(client, "coffee")
    app = await _cancelled(client, h)
    ids = lambda rows: {a["id"] for a in rows}  # noqa: E731
    assert app["id"] in ids((await client.get(f"/api/v1/applications?companyId={COMPANY['coffee']}", headers=h)).json())

    assert (await client.delete(f"/api/v1/applications/{app['id']}", headers=h)).status_code == 204
    rows = (await client.get(f"/api/v1/applications?companyId={COMPANY['coffee']}", headers=h)).json()
    assert app["id"] not in ids(rows)
    assert (await client.get(f"/api/v1/applications/{app['id']}", headers=h)).status_code == 404
    # повторное удаление — заявки для клиента уже нет
    assert (await client.delete(f"/api/v1/applications/{app['id']}", headers=h)).status_code == 404


async def test_only_finished_by_client_can_be_deleted(client):
    h = await auth(client, "coffee")
    app = await draft(client, h, "coffee", "working_capital", 1_000_000, 12)
    r = await client.delete(f"/api/v1/applications/{app['id']}", headers=h)
    assert r.status_code == 409 and r.json()["code"] == "invalid_transition"
    other = await auth(client, "vector")
    cancelled = await _cancelled(client, h)
    assert (await client.delete(f"/api/v1/applications/{cancelled['id']}", headers=other)).status_code == 404


async def test_bank_keeps_deleted_application(client):
    h = await auth(client, "coffee")
    app = await _cancelled(client, h)
    await client.delete(f"/api/v1/applications/{app['id']}", headers=h)
    analyst = await token_for(client, "analyst@demo.ru")
    view = await client.get(f"/api/v1/bank/applications/{app['id']}", headers=analyst)
    assert view.status_code == 200
    events = [e["title"] for e in view.json()["events"]]
    assert "Клиент удалил заявку из своего списка" in events


async def test_page_and_bulk_delete(client):
    h = await auth(client, "coffee")
    for _ in range(3):
        await _cancelled(client, h)
    active = await draft(client, h, "coffee", "overdraft", 500_000, 6)
    url = f"/api/v1/applications/page?companyId={COMPANY['coffee']}"
    p = (await client.get(url + "&scope=finished&limit=2", headers=h)).json()
    assert p["total"] == 3 and len(p["items"]) == 2 and p["nextOffset"] == 2
    assert p["counts"] == {"active": 1, "finished": 3, "deletable": 3}
    p2 = (await client.get(url + "&scope=finished&limit=2&offset=2", headers=h)).json()
    assert len(p2["items"]) == 1 and p2["nextOffset"] is None
    assert [a["id"] for a in (await client.get(url + "&scope=active", headers=h)).json()["items"]] == [active["id"]]

    r = await client.post(f"/api/v1/applications/delete-finished?companyId={COMPANY['coffee']}", headers=h)
    assert r.json() == {"archived": 3}
    assert (await client.get(url + "&scope=finished", headers=h)).json()["counts"]["finished"] == 0


async def test_cancelled_autohide_after_days(client, session):
    from datetime import timedelta

    from app.models import Application
    from app.services.events import now_utc

    h = await auth(client, "coffee")
    app = await _cancelled(client, h)
    row = await session.get(Application, uuid.UUID(app["id"]))
    row.updated_at = now_utc() - timedelta(days=31)
    await session.commit()
    rows = (await client.get(f"/api/v1/applications?companyId={COMPANY['coffee']}", headers=h)).json()
    assert app["id"] not in {a["id"] for a in rows}
