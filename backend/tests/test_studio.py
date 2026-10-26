"""Студия синтетических данных: генератор, профили, предпросмотр, клиенты, импорт/экспорт, сброс."""

import json
import uuid

import httpx
import pytest

import mock_services.main as mock_external
from app.domain.inn import is_valid_inn
from app.domain.scoring import TurnoverPoint, avg_inflow, trend_pct
from app.integrations.client import SourcesClient
from synthetic.generate import generate
from synthetic.ids import valid_ogrn
from synthetic.loader import load_files
from synthetic.presets import PRESETS, make_preset
from synthetic.spec import AccountSpec, ClientSpec, CompanySpec, LoanSpec, UserSpec
from tests.helpers import drain

API = "/api/v1/demo/studio"


# ------------------------------------------------------------------ генератор


def test_generator_is_deterministic_and_valid():
    spec = make_preset("reliable", seed=42)
    a, b = generate(spec), generate(spec)
    assert (a.inn, a.ogrn, a.name, a.world["core"]["turnover"]) == (b.inn, b.ogrn, b.name, b.world["core"]["turnover"])
    assert is_valid_inn(a.inn) and len(a.inn) == 10 and valid_ogrn(a.ogrn)
    ip = generate(ClientSpec(seed=7, company=CompanySpec(legal_form="ИП")))
    assert len(ip.inn) == 12 and is_valid_inn(ip.inn) and len(ip.ogrn) == 15 and ip.name.startswith("ИП ")
    # пользователь-ИП — «Имя Фамилия» из ФИО предпринимателя: кабинет обращается по имени, а не по фамилии
    last, first, _ = ip.director.split()
    assert ip.user["full_name"] == f"{first} {last}"


@pytest.mark.parametrize("trend", [-20, 0, 12])
def test_turnover_matches_requested_revenue_and_trend(trend):
    spec = ClientSpec(seed=3, account=AccountSpec(monthly_revenue=2_000_000, trend_pct=trend, volatility="low"))
    turnover = [TurnoverPoint(**t) for t in generate(spec).world["core"]["turnover"]]
    assert abs(avg_inflow(turnover) - 2_000_000) / 2_000_000 < 0.04
    assert abs(trend_pct(turnover) - trend) < 6


def test_no_account_and_unique_inn():
    g = generate(ClientSpec(seed=1, account=AccountSpec(has_account=False)))
    assert g.world["core"] is None
    other = generate(ClientSpec(seed=1), taken_inns={g.inn})
    assert other.inn != g.inn


def test_personas_from_files_match_database_seed():
    from app.seed.data import COMPANIES

    clients, staff = load_files()
    assert {c.company.inn for c in clients} == {c["inn"] for c in COMPANIES}
    assert [s["email"] for s in staff] == ["analyst@demo.ru"]


# ------------------------------------------------------------------ профили и предпросмотр


EXPECTED = {
    "reliable": ("APPROVED", False),
    "overloaded": ("COUNTER_OFFER", False),
    "overdue": ("REJECTED", False),
    "young": ("MANUAL_REVIEW", True),
    "falling": ("MANUAL_REVIEW", False),
    "no_account": ("APPROVED", False),
}


@pytest.mark.parametrize("code", list(EXPECTED))
@pytest.mark.parametrize("seed", [1, 2024, 777777])
async def test_presets_give_promised_outcome(client, code, seed):
    spec = (await client.get(f"{API}/presets/{code}?seed={seed}")).json()
    r = await client.post(f"{API}/preview", json={"spec": spec})
    assert r.status_code == 200, r.text
    p = r.json()
    assert (p["outcome"]["status"], p["outcome"]["needsDocuments"]) == EXPECTED[code], (code, seed, p["score"])
    assert p["factors"] and p["company"]["inn"]


async def test_catalog_lists_presets_and_products(client):
    c = (await client.get(f"{API}/catalog")).json()
    assert {p["code"] for p in c["presets"]} == set(PRESETS)
    assert len(c["okved"]) >= 15 and "Москва" in c["regions"] and len(c["products"]) == 4


async def test_preview_explains_no_account_and_overdue(client):
    spec = make_preset("no_account", 5).model_dump(mode="json", by_alias=True)
    p = (await client.post(f"{API}/preview", json={"spec": spec})).json()
    assert p["hasAccount"] is False and p["preApproved"] is None
    assert "нет расчётного счёта" in p["preApprovedUnavailableReason"]
    assert any("откроется автоматически" in n for n in p["outcome"]["notes"])
    spec["bki"]["loans"][0]["maxOverdueDays"] = 120
    p = (await client.post(f"{API}/preview", json={"spec": spec})).json()
    assert p["outcome"]["status"] == "REJECTED" and p["stopFactors"]


async def test_preview_validation(client):
    bad = {"spec": {"company": {"inn": "1234567890"}}}
    assert (await client.post(f"{API}/preview", json=bad)).status_code == 422
    bad = {"spec": {"account": {"monthlyRevenue": -5}}}
    assert (await client.post(f"{API}/preview", json=bad)).status_code == 422
    big = (await client.post(f"{API}/preview", json={"spec": {"account": {"monthlyRevenue": 200_000_001}}})).json()
    assert big["details"]["monthlyRevenue"] == "Слишком большое значение"
    for name in ("1_12312", "7", "12"):
        r = await client.post(f"{API}/preview", json={"spec": {"company": {"name": name}}})
        assert r.status_code == 422 and "хотя бы одна буква" in r.json()["details"]["name"], name
    ok = await client.post(f"{API}/preview", json={"spec": {"company": {"name": "ООО «Ромашка 2»"}}})
    assert ok.status_code == 200
    blank = await client.post(f"{API}/preview", json={"spec": {"company": {"name": "  "}}})
    assert blank.status_code == 200, "пустое название — придумаем сами"


# ------------------------------------------------------------------ клиенты


async def _create(client, code="reliable", seed=11, **kw) -> dict:
    spec = (await client.get(f"{API}/presets/{code}?seed={seed}")).json()
    spec.update(kw)
    r = await client.post(f"{API}/clients", json=spec)
    assert r.status_code == 201, r.text
    return r.json()


async def _login(client, email, password="demo") -> dict:
    r = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


async def _issue(client, sources, h, company_id, *, revenue=None) -> dict:
    """Пройти весь путь: черновик → отправка → решение → принятие → подпись → выдача."""
    r = await client.post(
        "/api/v1/applications",
        headers=h,
        json={
            "companyId": company_id,
            "productCode": "working_capital",
            "amount": 1_500_000,
            "termMonths": 12,
            "purpose": "stock",
        },
    )
    assert r.status_code == 201, r.text
    app = r.json()
    patch = {"companyConfirmed": True, "consentBki": True, "consentPersonalData": True}
    if revenue:
        patch["financials"] = {**app["financials"], "monthlyRevenue": revenue, "monthlyRevenueSource": "client"}
    assert (await client.patch(f"/api/v1/applications/{app['id']}", headers=h, json=patch)).status_code == 200
    r = await client.post(
        f"/api/v1/applications/{app['id']}/submit", headers={**h, "Idempotency-Key": uuid.uuid4().hex}
    )
    assert r.status_code == 200, r.text
    await drain(sources)
    app = (await client.get(f"/api/v1/applications/{app['id']}", headers=h)).json()
    assert app["status"] == "APPROVED", app["status"]
    await client.post(f"/api/v1/applications/{app['id']}/offer/accept", headers=h, json={})
    r = await client.post(f"/api/v1/applications/{app['id']}/sign", headers=h, json={"agree": True, "password": "demo"})
    assert r.status_code == 200, r.text
    await drain(sources)
    return (await client.get(f"/api/v1/applications/{app['id']}", headers=h)).json()


async def test_created_client_goes_full_path(client, sources):
    created = await _create(client)
    assert created["password"] == "demo" and created["email"].endswith("@demo.ru")
    h = await _login(client, created["email"])
    me = (await client.get("/api/v1/auth/me", headers=h)).json()
    assert [c["inn"] for c in me["companies"]] == [created["inn"]]
    ov = (await client.get(f"/api/v1/companies/{created['companyId']}/overview", headers=h)).json()
    assert ov["preApproved"]["amount"] > 0
    feed = (await client.get(f"/api/v1/feed?companyId={created['companyId']}", headers=h)).json()
    assert feed
    app = await _issue(client, sources, h, created["companyId"])
    assert app["status"] == "ISSUED"


async def test_client_without_account_gets_account_opened_on_issue(client, sources):
    created = await _create(client, "no_account", seed=5)
    h = await _login(client, created["email"])
    app = await _issue(client, sources, h, created["companyId"], revenue=1_200_000)
    assert app["status"] == "ISSUED"
    events = [e["title"] for e in (await client.get(f"/api/v1/applications/{app['id']}/events", headers=h)).json()]
    assert "Открыт расчётный счёт для зачисления кредита" in events
    ov = (await client.get(f"/api/v1/companies/{created['companyId']}/overview", headers=h)).json()
    assert ov["accountBalance"] == app["offer"]["amount"]


async def test_list_get_update_delete(client, sources):
    created = await _create(client, title="Мой клиент")
    rows = (await client.get(f"{API}/clients")).json()
    assert [r["id"] for r in rows] == [created["id"]] and rows[0]["title"] == "Мой клиент"
    detail = (await client.get(f"{API}/clients/{created['id']}")).json()
    spec = detail["spec"]
    assert spec["company"]["inn"] == created["inn"] and (spec.get("user") or {}).get("password") is None

    # добавили просрочку → внешние данные изменились, ИНН и название те же
    spec["bki"]["loans"][0]["maxOverdueDays"] = 100
    spec["user"]["password"] = "newpass1"
    r = await client.put(f"{API}/clients/{created['id']}", json=spec)
    assert r.status_code == 200 and r.json()["inn"] == created["inn"] and r.json()["name"] == created["name"]
    bki = await mock_external.bki(created["inn"])
    assert bki["max_overdue_days"] == 100
    assert (
        await client.post("/api/v1/auth/login", json={"email": created["email"], "password": "demo"})
    ).status_code == 401
    await _login(client, created["email"], "newpass1")

    spec["company"]["legalForm"] = "ИП"
    assert (await client.put(f"{API}/clients/{created['id']}", json=spec)).status_code == 422

    assert (await client.delete(f"{API}/clients/{created['id']}")).status_code == 204
    assert (await client.get(f"{API}/clients")).json() == []
    assert (
        await client.post("/api/v1/auth/login", json={"email": created["email"], "password": "newpass1"})
    ).status_code == 401
    assert created["inn"] not in mock_external.STUDIO


async def test_conflicts(client):
    created = await _create(client)
    spec = make_preset("reliable", 99).model_dump(mode="json", by_alias=True)
    spec["company"]["inn"] = created["inn"]
    assert (await client.post(f"{API}/clients", json=spec)).json()["code"] == "inn_taken"
    spec = make_preset("reliable", 98).model_dump(mode="json", by_alias=True)
    spec["user"]["email"] = "coffee@demo.ru"
    assert (await client.post(f"{API}/clients", json=spec)).json()["code"] == "email_taken"


async def test_export_and_import_roundtrip(client):
    created = await _create(client)
    r = await client.get(f"{API}/clients/{created['id']}/export")
    assert r.status_code == 200 and "yaml" in r.headers["content-type"] and created["inn"] in r.text
    imported = (await client.post(f"{API}/import", json={"content": r.text})).json()
    assert len(imported) == 1 and imported[0]["inn"] != created["inn"]  # ИНН и email заняты — подставлены новые
    assert any("занят" in w for w in imported[0]["warnings"])
    # JSON и список клиентов тоже читаются
    two = [make_preset("overdue", 1).model_dump(mode="json"), make_preset("young", 2).model_dump(mode="json")]
    r = await client.post(f"{API}/import", json={"content": json.dumps({"clients": two}, ensure_ascii=False)})
    assert r.status_code == 201 and len(r.json()) == 2
    bad = await client.post(f"{API}/import", json={"content": "company:\n  inn: '123'\n"})
    assert bad.status_code == 422 and "company.inn" in bad.json()["message"]


async def test_demo_reset_removes_studio_clients_only(client):
    created = await _create(client)
    assert created["inn"] in mock_external.STUDIO
    assert (await client.post("/api/v1/demo/reset")).status_code == 204
    assert (await client.get(f"{API}/clients")).json() == []
    assert created["inn"] not in mock_external.STUDIO
    await _login(client, "coffee@demo.ru")  # персоны на месте


async def test_simulator_store_survives_restart(client):
    created = await _create(client)
    assert created["inn"] in mock_external._load_store()  # записано в файл — переживёт перезапуск


async def test_personas_as_base(client):
    rows = (await client.get(f"{API}/personas")).json()
    assert len(rows) == 8 and all(r["spec"]["company"].get("inn") is None for r in rows)


async def test_studio_disabled_in_prod(client, monkeypatch):
    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), "app_env", "prod")
    assert (await client.get(f"{API}/catalog")).status_code == 404
    assert (await client.post(f"{API}/clients", json={})).status_code == 404


async def test_per_system_route():
    """Отдельный адрес у системы: БКИ идёт в «реальный» источник, остальное — в имитатор."""
    calls = []

    def real_bki(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.path)
        return httpx.Response(200, json={"score": 700, "inquiries_90d": 0, "max_overdue_days": 0, "loans": []})

    base = httpx.AsyncClient(transport=httpx.ASGITransport(app=mock_external.app), base_url="http://sim")
    bki = httpx.AsyncClient(transport=httpx.MockTransport(real_bki), base_url="http://real-bki")
    s = SourcesClient(base, routes={"bki": bki}, cache_ttl_s=0)
    assert (await s.bki("5048129876")).score == 700 and calls == ["/bki/5048129876"]
    assert (await s.registry("5048129876")).name == "ООО «Ромашка»"


def test_spec_user_defaults():
    g = generate(ClientSpec(seed=5, company=CompanySpec(legal_form="ИП"), user=UserSpec()))
    assert g.user["position"] == "Индивидуальный предприниматель" and g.user["password"] == "demo"
    assert generate(ClientSpec(seed=5, user=None)).user is None
    assert LoanSpec().monthly_payment > 0
