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
    msg = (await ask(client, "vector", "что с заявкой?")).json()["message"].replace("\xa0", " ")
    assert msg.startswith(f"Заявка №{app['number']} (Овердрафт, 1 000 000 ₽): заявка не отправлена")
    d = (await ask(client, "coffee", "привет")).json()
    assert "ИП Смирнова" not in d["message"] and len(d["suggestions"]) == 3, "компанию в ответах не называем"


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


async def test_rate_limit_in_db_windows(client):
    """Лимит хранится в базе: новый экземпляр лимитера (другой процесс) видит те же счётчики; окна сбрасываются."""
    import uuid
    from datetime import UTC, datetime

    from app.core.errors import ApiError
    from app.services.assistant.service import RateLimiter

    uid = uuid.uuid4()
    t = datetime(2026, 10, 26, 20, 59, 30, tzinfo=UTC)  # 23:59:30 по Москве
    await RateLimiter().check(uid, 2, now=t)
    await RateLimiter().check(uid, 2, now=t)
    try:
        await RateLimiter().check(uid, 2, now=t)
        raise AssertionError("ожидали 429")
    except ApiError as e:
        assert e.status == 429 and e.headers["Retry-After"] == "30"
    await RateLimiter().check(uid, 2, now=t.replace(minute=0, hour=21))  # следующая минута — снова можно

    await RateLimiter().check_day(uid, 1, now=t)
    try:
        await RateLimiter().check_day(uid, 1, now=t)
        raise AssertionError("ожидали 429")
    except ApiError as e:
        assert e.status == 429
    await RateLimiter().check_day(uid, 1, now=t.replace(hour=21, minute=1))  # 00:01 по Москве — новые сутки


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
    prompt = body["messages"][-1]["content"].replace("\xa0", " ")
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
    # уточнение понимается по сохранённой переписке
    await ask(client, "coffee", "Нужно 2 млн на оборудование")
    rec = (await ask(client, "coffee", "А если на 2 года?")).json()["recommendation"]
    assert rec["amount"] == 2_000_000 and rec["termMonths"] == 24


async def test_client_supplied_history_is_ignored(client):
    """Историю присылать бесполезно: сервер берёт её из своей переписки — подделать прошлые реплики нельзя."""
    h = await auth(client, "vector")
    r = await client.post(
        URL,
        headers=h,
        json={
            "companyId": COMPANY["vector"],
            "message": "А если на 2 года?",
            "history": [{"role": "user", "content": "Нужно 2 млн на оборудование"}],
        },
    )
    assert r.status_code == 200 and r.json().get("recommendation") is None


async def test_glossary_without_what_is(client):
    assert "без залога" in (await ask(client, "coffee", "Нужен ли залог?")).json()["message"]
    assert (await ask(client, "coffee", "Какая ставка?")).json()["message"].startswith("Ставка зависит")
    assert "без комиссий" in (await ask(client, "coffee", "Можно погасить досрочно?")).json()["message"]


# ---------------------------------------------------------------- словарь не перехватывается статусом и подбором

TERMS = [
    ("овердрафт", "резерв на расчётном счёте"),
    ("кредитная линия", "одобренный лимит"),
    ("долговая нагрузка", "доля выручки"),
    ("кредитная история", "Бюро кредитных историй хранит"),
    ("подпись", "простой электронной подписью"),
    ("залог", "без залога"),
    ("досрочное погашение", "Досрочно погасить"),
    ("аннуитет", "Платежи равные"),
    ("ставка", "Ставка зависит от продукта"),
]


@pytest.mark.parametrize(("term", "expected"), TERMS)
async def test_every_glossary_term_answers_definition(client, term, expected):
    # у клиента есть черновик: вопрос о термине («долговая нагрузка») не должен уходить в ответ о статусе заявки
    app = await draft(client, await auth(client, "coffee"), "coffee", "working_capital", 2_000_000, 12)
    for q in (f"Что такое {term}?", f"А что такое {term}?", f"Как работает {term}?"):
        for ctx in ({}, {"applicationId": app["id"]}):
            d = (await ask(client, "coffee", q, **ctx)).json()
            assert expected in d["message"], (q, ctx, d["message"])
            assert d.get("recommendation") is None


async def test_definition_wins_on_offer_page(client, sources):
    _, app = await scenario(client, sources, "vector", "working_capital", 9_000_000, 12)
    assert app["status"] == "COUNTER_OFFER"
    for term, expected in (("долговая нагрузка", "доля выручки"), ("аннуитет", "Платежи равные")):
        d = (await ask(client, "vector", f"Что такое {term}?", applicationId=app["id"])).json()
        assert expected in d["message"]


def test_status_words_match_whole_words_only():
    from app.services.assistant.rules import STATUS_QUESTION

    for q in ("что такое долговая нагрузка", "долговое бремя", "надолго ли кредит"):
        assert not STATUS_QUESTION.search(q), q
    for q in ("долго ещё?", "почему так долго", "какой статус", "что происходит с заявкой", "сколько ещё ждать"):
        assert STATUS_QUESTION.search(q), q


def test_eta_never_doubles_usually():
    from app.domain.status_meta import STATUS_META

    for code, meta in STATUS_META.items():
        if meta.eta:
            assert f"Обычно это занимает {meta.eta}.".lower().count("обычно") == 1, code


# ---------------------------------------------------------------- причина базового режима и индикатор в демо-панели


def timeout_llm() -> LlmClient:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("slow", request=request)

    return LlmClient(httpx.AsyncClient(transport=httpx.MockTransport(handler), base_url="http://llm/v1/"), "slow-model")


async def test_fallback_reason_is_reported(client):
    await with_llm(client, timeout_llm())
    d = (await ask(client, "coffee", "Что такое овердрафт?")).json()
    assert d["mode"] == "rules" and d["fallbackReason"] == "timeout" and "резерв" in d["message"]
    d = (await ask(client, "coffee", "Что такое аннуитет?")).json()
    assert d["fallbackReason"] == "cooldown", "после сбоя — пауза, модель не дёргаем"

    await with_llm(client, fake_llm("Вам одобрят 7 млн ₽ под 3%!"))
    assert (await ask(client, "coffee", "Нужно 2 млн на оборудование")).json()["fallbackReason"] == "guard"
    await with_llm(client, fake_llm(status=500))
    assert (await ask(client, "coffee", "Что такое залог?")).json()["fallbackReason"] == "unavailable"
    await with_llm(client, fake_llm("Овердрафт — резерв на счёте."))
    ok = (await ask(client, "coffee", "Что такое овердрафт?")).json()
    assert ok["mode"] == "llm" and ok["fallbackReason"] is None


async def test_prompt_is_compact(client):
    calls: list = []
    await with_llm(client, fake_llm("ок", calls=calls))
    for i in range(5):  # переписка из 10 сообщений, вопросы длинные
        await ask(client, "coffee", f"Вопрос {i}: " + "очень длинное описание бизнеса " * 30)
    await ask(client, "coffee", "Нужно 2 млн на оборудование")
    msgs = json.loads(calls[-1].read())["messages"]
    assert msgs[0]["role"] == "system" and len(msgs) == 1 + 4 + 1, "инструкции, 4 последние реплики, вопрос"
    assert all(len(m["content"]) <= 400 for m in msgs[1:-1])
    facts = msgs[-1]["content"]
    assert facts.count("Продукт «") == 1 and "Все продукты (ставка от)" in facts  # подробно — только рекомендованный


async def test_status_and_check(client):
    h = await auth(client, "coffee")
    s = (await client.get("/api/v1/assistant/status", headers=h)).json()
    assert s == {"enabled": False, "model": None, "where": None, "timeoutS": None, "cooldownS": 0, "lastCall": None}
    c = (await client.post("/api/v1/assistant/status/check", headers=h)).json()
    assert c["ok"] is False and c["reason"] == "disabled"

    await with_llm(client, fake_llm("Готов"))
    c = (await client.post("/api/v1/assistant/status/check", headers=h)).json()
    assert c["ok"] is True and "test-model отвечает" in c["message"]
    s = (await client.get("/api/v1/assistant/status", headers=h)).json()
    assert s["enabled"] and s["model"] == "test-model" and s["lastCall"]["ok"] is True

    await with_llm(client, timeout_llm())
    c = (await client.post("/api/v1/assistant/status/check", headers=h)).json()
    assert c["ok"] is False and c["reason"] == "timeout" and "полегче" in c["message"]  # slow-model — не «лёгкая»
    assert (await client.get("/api/v1/assistant/status")).status_code == 401


# ---------------------------------------------------------------- переписка хранится у банка

HIST = "/api/v1/assistant/history"


async def history(client, who: str) -> dict:
    return (await client.get(HIST, headers=await auth(client, who), params={"companyId": COMPANY[who]})).json()


async def test_history_survives_reload_and_is_per_owner(client):
    assert await history(client, "coffee") == {"messages": [], "suggestions": []}
    await ask(client, "coffee", "Нужно 2 млн на оборудование, верну за 2 года")
    await ask(client, "coffee", "Что такое овердрафт?")
    h = await history(client, "coffee")
    assert [m["role"] for m in h["messages"]] == ["user", "assistant", "user", "assistant"]
    first_reply = h["messages"][1]
    assert first_reply["mode"] == "rules" and first_reply["recommendation"]["amount"] == 2_000_000
    assert h["messages"][2]["text"] == "Что такое овердрафт?" and "резерв" in h["messages"][3]["text"]
    assert h["suggestions"] == ["Какой вариант подойдёт мне?", "Какие у вас есть кредиты?"]

    # другой пользователь и другая компания того же пользователя — свои переписки
    assert (await history(client, "vector"))["messages"] == []
    fa = await auth(client, "factory")
    r = (await client.get("/api/v1/auth/me", headers=fa)).json()
    other = [c["id"] for c in r["companies"]]
    assert len(other) == 2
    await client.post(URL, headers=fa, json={"companyId": other[0], "message": "Что такое залог?"})
    second = (await client.get(HIST, headers=fa, params={"companyId": other[1]})).json()
    assert second["messages"] == []
    # чужую переписку не открыть
    r = await client.get(HIST, headers=await auth(client, "vector"), params={"companyId": COMPANY["coffee"]})
    assert r.status_code == 404


async def test_history_llm_reply_and_reason_are_kept(client):
    await with_llm(client, fake_llm("Овердрафт — резерв на счёте."))
    await ask(client, "coffee", "Что такое овердрафт?")
    await with_llm(client, timeout_llm())
    await ask(client, "coffee", "Что такое залог?")
    m = (await history(client, "coffee"))["messages"]
    assert (m[1]["mode"], m[1]["text"]) == ("llm", "Овердрафт — резерв на счёте.")
    assert (m[3]["mode"], m[3]["fallbackReason"]) == ("rules", "timeout")


async def test_new_dialog_clears_only_own(client):
    await ask(client, "coffee", "Что такое овердрафт?")
    await ask(client, "vector", "Что такое овердрафт?")
    h = await auth(client, "coffee")
    assert (await client.delete(HIST, headers=h, params={"companyId": COMPANY["coffee"]})).status_code == 204
    assert (await history(client, "coffee"))["messages"] == []
    assert len((await history(client, "vector"))["messages"]) == 2


async def test_history_limit_and_retention(client, monkeypatch, session):
    from datetime import timedelta

    from sqlalchemy import update

    from app.core.config import get_settings
    from app.models import AssistantMessage
    from app.services.events import now_utc

    monkeypatch.setattr(get_settings(), "assistant_history_limit", 6)
    for i in range(5):
        await ask(client, "coffee", f"Что такое овердрафт? {i}")
    m = (await history(client, "coffee"))["messages"]
    assert len(m) == 6 and m[0]["text"] == "Что такое овердрафт? 2", "остаются последние 6"

    # всё старше 30 дней пропадает
    await session.execute(update(AssistantMessage).values(created_at=now_utc() - timedelta(days=31)))
    await session.commit()
    assert (await history(client, "coffee"))["messages"] == []
    await ask(client, "coffee", "Что такое залог?")
    assert len((await history(client, "coffee"))["messages"]) == 2


async def test_demo_reset_clears_history(client):
    await ask(client, "coffee", "Что такое овердрафт?")
    assert (await client.post("/api/v1/demo/reset")).status_code == 204
    assert (await history(client, "coffee"))["messages"] == []


async def test_studio_client_removal_drops_history(client, sources):
    spec = (await client.get("/api/v1/demo/studio/presets/reliable?seed=3")).json()
    made = (await client.post("/api/v1/demo/studio/clients", json=spec)).json()
    s = (await client.post("/api/v1/auth/login", json={"email": made["email"], "password": made["password"]})).json()
    h = {"Authorization": f"Bearer {s['token']}"}
    r = await client.post(URL, headers=h, json={"companyId": made["companyId"], "message": "Что такое овердрафт?"})
    assert r.status_code == 200
    assert len((await client.get(HIST, headers=h, params={"companyId": made["companyId"]})).json()["messages"]) == 2
    assert (await client.delete(f"/api/v1/demo/studio/clients/{made['id']}")).status_code == 204


async def test_card_number_is_masked_in_reply_and_history(client):
    d = (await ask(client, "coffee", "моя карта 4276 3800 1234 5678, что такое овердрафт?")).json()
    assert d["question"] == "моя карта 4276 •••• •••• 5678, что такое овердрафт?"
    assert "не отправляйте" in d["message"] and "резерв" in d["message"]
    saved = [m["text"] for m in (await history(client, "coffee"))["messages"] if m["role"] == "user"]
    assert saved[-1] == d["question"] and "3800" not in json.dumps(saved, ensure_ascii=False)
