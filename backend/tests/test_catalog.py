from tests.conftest import token_for

URL = "/api/v1/products"
PRODUCT_KEYS = {
    "code",
    "title",
    "tagline",
    "badge",
    "minAmount",
    "maxAmount",
    "minTermMonths",
    "maxTermMonths",
    "rateFrom",
    "requiresPledge",
    "autoDecisionLimit",
    "decisionTime",
    "features",
    "recommendedFor",
    "purposes",
}


async def test_products_are_public_and_match_contract(client):
    r = await client.get(URL)
    assert r.status_code == 200
    items = r.json()
    assert [p["code"] for p in items] == ["working_capital", "overdraft", "credit_line", "investment"]
    assert set(items[0]) == PRODUCT_KEYS
    assert items[0]["rateFrom"] == 18.5 and items[3]["requiresPledge"] is True
    # условия рыночные: минимальная ставка каждого продукта выше ключевой ставки ЦБ (14%)
    assert all(p["rateFrom"] > 14 for p in items)


async def test_recommend_by_purpose(client):
    async def rec(**body):
        return (await client.post(f"{URL}/recommend", json=body)).json()

    assert (await rec(purpose="cash_gap"))["productCode"] == "overdraft"
    assert (await rec(purpose="contracts"))["productCode"] == "credit_line"
    assert (await rec(purpose="equipment", amount=25_000_000))["productCode"] == "investment"
    assert (await rec(purpose="equipment", amount=1_000_000))["productCode"] == "working_capital"
    r = await rec(purpose="stock", amount=1_500_000, termMonths=12)
    assert r["productCode"] == "working_capital" and r["monthlyPayment"] == 137_877  # то же значение считает фронт
    assert set(r) == {
        "productCode",
        "productTitle",
        "amount",
        "termMonths",
        "rate",
        "monthlyPayment",
        "why",
        "alternatives",
    }


async def test_recommend_clamps_amount_and_explains(client):
    r = (await client.post(f"{URL}/recommend", json={"purpose": "cash_gap", "amount": 50_000_000})).json()
    assert r["amount"] == 10_000_000
    assert any("границам продукта" in w for w in r["why"])


async def test_recommend_uses_pre_approved_limit_when_logged_in(client):
    h = await token_for(client, "coffee@demo.ru")
    company = (await client.get("/api/v1/auth/me", headers=h)).json()["companies"][0]["id"]
    r = await client.post(
        f"{URL}/recommend", headers=h, json={"purpose": "stock", "amount": 1_000_000, "companyId": company}
    )
    assert r.status_code == 200
    assert any("предварительно доступный лимит" in w for w in r.json()["why"])


async def test_recommend_for_foreign_company_is_not_found(client):
    h = await token_for(client, "coffee@demo.ru")
    vector_company = "4ea66ea6-8c0a-5673-8d67-fa7a61e6652f"
    r = await client.post(f"{URL}/recommend", headers=h, json={"purpose": "stock", "companyId": vector_company})
    assert r.status_code == 404


async def test_recommend_validation(client):
    r = await client.post(f"{URL}/recommend", json={"purpose": "casino", "amount": -1})
    assert r.status_code == 422 and r.json()["code"] == "validation_error"
