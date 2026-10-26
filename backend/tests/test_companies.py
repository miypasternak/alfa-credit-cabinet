import httpx

from app.integrations.client import IntegrationError, SourcesClient
from mock_services import main as mock_external
from tests.conftest import token_for

COFFEE = "d38625fb-37ac-5bda-891e-27fba669438b"
VECTOR = "4ea66ea6-8c0a-5673-8d67-fa7a61e6652f"
START = "2a97b351-3e2f-571b-8714-57be523c0d62"
ROMASHKA = "58f8451b-0bad-562a-b789-0085b868de3f"


async def overview(client, email, company_id):
    return await client.get(f"/api/v1/companies/{company_id}/overview", headers=await token_for(client, email))


async def test_overview_contract_and_pre_approved(client):
    r = await overview(client, "coffee@demo.ru", COFFEE)
    assert r.status_code == 200
    body = r.json()
    assert set(body) == {
        "company",
        "registry",
        "accountBalance",
        "turnover",
        "avgMonthlyInflow",
        "turnoverTrendPct",
        "preApproved",
        "preApprovedUnavailableReason",
        "cashForecast",
    }
    assert body["company"]["position"] == "Индивидуальный предприниматель"
    assert body["registry"]["okved"] == "56.10" and body["registry"]["status"] == "active"
    assert len(body["turnover"]) == 12 and body["accountBalance"] == 386_400
    pre = body["preApproved"]
    assert pre["productCode"] == "working_capital" and pre["termMonths"] == 12
    assert 1_000_000 < pre["amount"] <= 10_000_000


async def test_overview_explains_why_no_pre_approved(client):
    r = await overview(client, "romashka@demo.ru", ROMASHKA)
    assert r.json()["preApproved"] is None
    assert "просроченной" in r.json()["preApprovedUnavailableReason"]
    r = await overview(client, "start@demo.ru", START)
    assert "меньше года" in r.json()["preApprovedUnavailableReason"]


async def test_overview_of_foreign_company_is_hidden(client):
    assert (await overview(client, "coffee@demo.ru", VECTOR)).status_code == 404


async def test_overview_is_for_clients_only(client):
    r = await overview(client, "analyst@demo.ru", COFFEE)
    assert r.status_code == 403 and r.json()["code"] == "forbidden"


async def test_overview_requires_auth(client):
    assert (await client.get(f"/api/v1/companies/{COFFEE}/overview")).status_code == 401


async def test_source_outage_returns_clear_503(client):
    mock_external.control = mock_external.Control(bki_down=True)
    r = await overview(client, "coffee@demo.ru", COFFEE)
    assert r.status_code == 503
    assert r.json()["code"] == "source_unavailable" and r.json()["details"] == {"system": "bki"}
    assert "бюро кредитных историй" in r.json()["message"]


async def test_lookup_known_unknown_and_invalid(client):
    h = await token_for(client, "coffee@demo.ru")
    r = await client.get("/api/v1/companies/lookup", params={"inn": "6623014563"}, headers=h)
    assert r.json()["name"] == "ООО «СтанкоПром»" and r.json()["legalForm"] == "ООО"
    r = await client.get("/api/v1/companies/lookup", params={"inn": "7722113341"}, headers=h)  # нет в демо-наборе
    assert r.status_code == 200 and r.json()["inn"] == "7722113341"
    r = await client.get("/api/v1/companies/lookup", params={"inn": "7705123453"}, headers=h)
    assert r.status_code == 422 and r.json()["code"] == "invalid_inn"
    assert (await client.get("/api/v1/companies/lookup", params={"inn": "7705123452"})).status_code == 401


# ---------------------------------------------------------------- надёжность клиента интеграций


def flaky(fail_times: int, status: int = 503):
    calls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        if calls["n"] <= fail_times:
            return httpx.Response(status)
        return httpx.Response(200, json={"score": 700, "inquiries_90d": 0, "max_overdue_days": 0, "loans": []})

    return calls, httpx.AsyncClient(transport=httpx.MockTransport(handler), base_url="http://x")


async def test_client_retries_transient_errors():
    calls, http = flaky(2)
    report = await SourcesClient(http, retries=2, cache_ttl_s=0).bki("7705123452")
    assert report.score == 700 and calls["n"] == 3


async def test_client_gives_up_after_retries():
    calls, http = flaky(10)
    try:
        await SourcesClient(http, retries=1, cache_ttl_s=0).bki("7705123452")
        raise AssertionError("должна быть ошибка")
    except IntegrationError as e:
        assert e.system == "bki" and calls["n"] == 2


async def test_client_does_not_retry_client_errors():
    calls, http = flaky(10, status=400)
    try:
        await SourcesClient(http, retries=3, cache_ttl_s=0).bki("7705123452")
    except IntegrationError:
        pass
    assert calls["n"] == 1


async def test_client_caches_responses():
    calls, http = flaky(0)
    c = SourcesClient(http, retries=0, cache_ttl_s=30)
    await c.bki("7705123452")
    await c.bki("7705123452")
    assert calls["n"] == 1
