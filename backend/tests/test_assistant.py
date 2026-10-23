"""Модуль 4: помощник — правила, LLM с защитой от выдуманных цифр, ограничения."""

import json

import httpx
import pytest

from app.services.assistant.llm import LlmClient, get_llm, grounded
from app.services.assistant.rules import parse_request
from tests.helpers import COMPANY, auth, draft, scenario

URL = "/api/v1/assistant/chat"


async def ask(client, who: str, message: str, **ctx) -> httpx.Response:
    body = {"companyId": COMPANY[who], "message": message}
    if ctx:
        body["context"] = ctx
    return await client.post(URL, headers=await auth(client, who), json=body)


@pytest.mark.parametrize(
    ("text", "amount", "term", "purpose"),
    [
        ("Нужно 2 млн на оборудование, верну за 2 года", 2_000_000, 24, "equipment"),
        ("Клиенты платят с задержкой, не хватает на зарплату", None, None, "payroll_taxes"),
        ("500 тыс на закупку товара на полгода", 500_000, 6, "stock"),
        ("1,5 млн на 18 месяцев под контракт", 1_500_000, 18, "contracts"),
        ("кредит 300000", 300_000, None, None),
        ("нужно 5 рублей", None, None, None),
    ],
)
def test_parse_request(text, amount, term, purpose):
    p = parse_request(text)
    assert (p.amount, p.term_months, p.purpose) == (amount, term, purpose)


async def test_recommendation(client):
    r = await ask(client, "coffee", "Нужно 2 млн на оборудование, верну за 2 года")
    d = r.json()
    assert r.status_code == 200 and d["mode"] == "rules"
    assert d["recommendation"]["productCode"] == "working_capital"
    assert d["recommendation"]["amount"] == 2_000_000 and d["recommendation"]["termMonths"] == 24
    assert d["message"].startswith("Понял задачу: цель — оборудование или транспорт")
    big = (await ask(client, "coffee", "10 млн на станки на 5 лет")).json()
    assert big["recommendation"]["productCode"] == "investment"
    gap = (await ask(client, "coffee", "кассовый разрыв, клиенты платят с задержкой")).json()
    assert gap["recommendation"]["productCode"] == "overdraft"


async def test_glossary_status_and_fallback(client):
    assert "резерв на расчётном счёте" in (await ask(client, "coffee", "Что такое овердрафт?")).json()["message"]
    assert "пока нет заявок" in (await ask(client, "vector", "какой статус?")).json()["message"]
    app = await draft(client, await auth(client, "vector"), "vector", "overdraft", 1_000_000, 12)
    msg = (await ask(client, "vector", "что с заявкой?")).json()["message"]
    assert msg.startswith(f"Заявка №{app['number']} (Овердрафт, 1 000 000 ₽): заявка не отправлена")
    d = (await ask(client, "coffee", "привет")).json()
    assert "ИП Смирнова" in d["message"] and len(d["suggestions"]) == 3


async def test_explains_decision_and_counter_term(client, sources):
    h, app = await scenario(client, sources, "vector", "working_capital", 9_000_000, 12)
    d = (await ask(client, "vector", "Почему сумма меньше?", applicationId=app["id"])).json()
    assert d["message"].startswith(app["decision"]["explanation"])
    assert "Что если взять на максимальный срок?" in d["suggestions"]
    d = (await ask(client, "vector", "А на максимальный срок?", applicationId=app["id"])).json()
    o = app["offer"]
    assert f"При сроке {o['maxTermMonths']} мес. доступно" in d["message"]


async def test_access_and_validation(client):
    h = await auth(client, "coffee")
    r = await client.post(URL, headers=h, json={"companyId": COMPANY["factory"], "message": "привет"})
    assert r.status_code == 404
    r = await client.post(URL, headers=h, json={"companyId": "not-a-uuid", "message": "привет"})
    assert r.status_code == 404
    r = await client.post(URL, headers=h, json={"companyId": COMPANY["coffee"], "message": "x" * 1001})
    assert r.status_code == 422
    r = await client.post(
        URL,
        headers=h,
        json={
            "companyId": COMPANY["coffee"],
            "message": "почему",
            "context": {"applicationId": "00000000-0000-0000-0000-000000000000"},
        },
    )
    assert r.status_code == 404


async def test_rate_limit(client, monkeypatch):
    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), "assistant_rate_per_minute", 3)
    codes = [(await ask(client, "coffee", "привет")).status_code for _ in range(4)]
    assert codes == [200, 200, 200, 429]


# ---------------------------------------------------------------- LLM


def fake_llm(answer: str | None = None, *, status: int = 200, calls: list | None = None) -> LlmClient:
    def handler(request: httpx.Request) -> httpx.Response:
        if calls is not None:
            calls.append(request)
        if status != 200:
            return httpx.Response(status)
        # формат OpenAI Chat Completions
        return httpx.Response(
            200, json={"choices": [{"index": 0, "message": {"role": "assistant", "content": answer}}]}
        )

    http = httpx.AsyncClient(transport=httpx.MockTransport(handler), base_url="http://llm/v1/")
    return LlmClient(http, "test-model", api_key="secret-key")


async def with_llm(client, llm: LlmClient):
    client._transport.app.dependency_overrides[get_llm] = lambda: llm  # type: ignore[attr-defined]


async def test_llm_answer_used_when_grounded(client):
    calls: list = []
    llm = fake_llm(
        "Для покупки оборудования подойдёт оборотный кредит: 2 млн ₽ на 24 месяца. "
        "Точные условия будут в решении по заявке.",
        calls=calls,
    )
    await with_llm(client, llm)
    d = (await ask(client, "coffee", "Нужно 2 млн на оборудование, верну за 2 года")).json()
    assert d["mode"] == "llm" and d["message"].startswith("Для покупки оборудования")
    assert d["recommendation"]["productCode"] == "working_capital"  # цифры и подбор — от правил
    req = calls[0]
    assert req.url.path == "/v1/chat/completions"
    assert req.headers["Authorization"] == "Bearer secret-key"
    body = json.loads(req.read())
    assert body["model"] == "test-model" and body["messages"][0]["role"] == "system"
    prompt = body["messages"][-1]["content"]
    assert "ФАКТЫ" in prompt and "2 000 000" in prompt
    assert "Смирнова" not in prompt, "ФИО предпринимателя в модель не передаётся"


async def test_llm_hallucinated_number_falls_back_to_rules(client):
    await with_llm(client, fake_llm("Вам точно одобрят 7 млн ₽ под 3%!"))
    d = (await ask(client, "coffee", "Нужно 2 млн на оборудование")).json()
    assert d["mode"] == "rules" and d["message"].startswith("Понял задачу")


async def test_llm_outage_falls_back_and_opens_breaker(client):
    calls: list = []
    llm = fake_llm(status=500, calls=calls)
    await with_llm(client, llm)
    for _ in range(2):
        d = (await ask(client, "coffee", "Что такое овердрафт?")).json()
        assert d["mode"] == "rules"
    assert len(calls) == 1, "после сбоя модель временно не вызывается"


async def test_llm_not_called_for_fallback_intent(client):
    calls: list = []
    await with_llm(client, fake_llm("ok", calls=calls))
    assert (await ask(client, "coffee", "привет")).json()["mode"] == "rules"
    assert calls == []


def test_grounded_guard():
    ctx = "Оборотный кредит, 2 000 000 ₽ на 24 мес., ставка от 21.9%, платёж около 104 015 ₽."
    assert grounded("Это 2 млн ₽ на 24 месяца, платёж 104 015 ₽.", ctx)
    assert grounded("Подойдёт оборотный кредит, ответ в течение 1 дня.", ctx)
    assert not grounded("Одобрим 5 000 000 ₽.", ctx)
    assert not grounded("Ставка будет 15%.", ctx)
    assert not grounded("Для вас ставка 5%.", ctx), "проценты проверяются, даже маленькие"
    assert grounded("Ставка от 21,9%.", ctx)


async def test_chips_are_understood(client, sources):
    h, app = await scenario(client, sources, "vector", "working_capital", 9_000_000, 12)
    d = (await ask(client, "vector", "Чем рискую, если откажусь?", applicationId=app["id"])).json()
    assert d["message"].startswith(f"Если откажетесь, заявка №{app['number']} закроется")
    d = (await ask(client, "vector", "Как подготовиться к новой заявке?", applicationId=app["id"])).json()
    assert d["message"].startswith("Что поможет при следующей заявке:")
    draft_app = await draft(client, h, "vector", "overdraft", 1_000_000, 12)
    hh = await auth(client, "vector")
    await client.patch(
        f"/api/v1/applications/{draft_app['id']}",
        headers=hh,
        json={"companyConfirmed": True, "consentBki": True, "consentPersonalData": True},
    )
    await client.post(f"/api/v1/applications/{draft_app['id']}/submit", headers={**hh, "Idempotency-Key": "k-chips"})
    for q in ("Что сейчас происходит с заявкой?", "Сколько ещё ждать?"):
        d = (await ask(client, "vector", q, applicationId=draft_app["id"])).json()
        assert d["message"].startswith(f"Заявка №{draft_app['number']}") and "Обычно это занимает" in d["message"], q


async def test_dialog_memory_followup(client):
    h = await auth(client, "coffee")
    first = "Нужно 2 млн на оборудование"
    r = await client.post(
        URL,
        headers=h,
        json={
            "companyId": COMPANY["coffee"],
            "message": "А если на 2 года?",
            "history": [{"role": "user", "content": first}, {"role": "assistant", "content": "Понял задачу…"}],
        },
    )
    rec = r.json()["recommendation"]
    assert rec["amount"] == 2_000_000 and rec["termMonths"] == 24
    # без истории уточнение непонятно — общий ответ
    assert (await ask(client, "coffee", "А если на 2 года?")).json().get("recommendation") is None


async def test_glossary_without_what_is(client):
    assert "без залога" in (await ask(client, "coffee", "Нужен ли залог?")).json()["message"]
    assert (await ask(client, "coffee", "Какая ставка?")).json()["message"].startswith("Ставка зависит")
    assert "без комиссий" in (await ask(client, "coffee", "Можно погасить досрочно?")).json()["message"]
