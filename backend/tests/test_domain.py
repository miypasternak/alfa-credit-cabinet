"""Доменная логика: те же ожидаемые исходы, что в frontend/src/mocks/engine/engine.test.ts."""

from datetime import UTC, datetime

import pytest

from app.domain.decision import ProductSpec, decide
from app.domain.finance import max_amount_for_payment, monthly_payment
from app.domain.inn import is_valid_inn
from app.domain.scoring import score
from app.services.sources import age_months, fetch_all, scoring_input
from tests.conftest import PRODUCTS

SPECS = {
    p["code"]: ProductSpec(
        code=p["code"],
        title=p["title"],
        min_amount=p["min_amount"],
        max_amount=p["max_amount"],
        min_term_months=p["min_term_months"],
        max_term_months=p["max_term_months"],
        rate_from=p["rate_from"],
        requires_pledge=p["requires_pledge"],
        auto_decision_limit=p["auto_decision_limit"],
    )
    for p in PRODUCTS
}
INN = {
    "coffee": "771345678963",
    "vector": "7705123452",
    "start": "5007112231",
    "romashka": "5048129876",
    "factory": "6623014563",
}


def test_annuity_matches_frontend():
    assert monthly_payment(1_000_000, 12, 12) == 88_849  # то же число в finance.test.ts
    assert monthly_payment(1_200_000, 12, 0) == 100_000
    assert abs(max_amount_for_payment(88_849, 12, 12) - 1_000_000) < 20


@pytest.mark.parametrize(
    ("inn", "ok"),
    [("7705123452", True), ("771345678963", True), ("7705123453", False), ("123", False), ("77051234ab", False)],
)
def test_inn_checksum(inn, ok):
    assert is_valid_inn(inn) is ok


async def run(sources, who, product, amount, term, *, declared=0, docs=None):
    src = await fetch_all(sources, INN[who])
    s = score(scoring_input(src, amount=amount, declared_revenue=declared, document_revenue=docs))
    d = decide(
        s,
        SPECS[product],
        amount=amount,
        term_months=term,
        age_months=age_months(src.registry.registered_at),
        bki_monthly_payments=src.bki.monthly_payments,
        now=datetime.now(UTC),
    )
    return s, d


async def test_coffee_approved(sources):
    s, d = await run(sources, "coffee", "working_capital", 1_500_000, 12)
    assert s.grade == "A" and d.status == "APPROVED" and d.offer.amount == 1_500_000


async def test_vector_counter_offer_with_term_choice(sources):
    _, d = await run(sources, "vector", "working_capital", 8_000_000, 12)
    assert d.status == "COUNTER_OFFER"
    assert d.offer.amount < 8_000_000
    assert d.offer.max_term_months > d.offer.min_term_months


async def test_start_manual_review_after_documents(sources):
    _, d = await run(sources, "start", "credit_line", 3_000_000, 12, docs=1_300_000)
    assert d.status == "MANUAL_REVIEW"


async def test_romashka_rejected_with_advice(sources):
    s, d = await run(sources, "romashka", "working_capital", 2_000_000, 12)
    assert s.stop_factors and d.status == "REJECTED" and d.decision.advice


async def test_factory_manual_review_and_revenue_mismatch(sources):
    s, d = await run(sources, "factory", "investment", 25_000_000, 60, declared=12_000_000)
    assert d.status == "MANUAL_REVIEW"
    assert any(f.code == "revenue_mismatch" for f in s.factors)


async def test_scoring_and_policy_are_separate(sources):
    a_s, a = await run(sources, "coffee", "working_capital", 1_500_000, 12)
    b_s, b = await run(sources, "coffee", "overdraft", 1_500_000, 12)
    assert a_s.score == b_s.score and a.rate != b.rate
