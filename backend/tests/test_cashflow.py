"""Прогноз денег на счёте: осторожный сценарий, резерв, статус и рекомендованный овердрафт."""

from app.domain.cashflow import forecast_cash
from app.domain.scoring import TurnoverPoint
from tests.helpers import COMPANY, auth


def series(inflows: list[int], out_share: float = 0.85) -> list[TurnoverPoint]:
    return [
        TurnoverPoint(month=f"2026-{i + 1:02d}-01T00:00:00", inflow=v, outflow=round(v * out_share))
        for i, v in enumerate(inflows)
    ]


def test_ok_when_reserve_is_enough():
    f = forecast_cash(series([1_000_000] * 6), balance=2_000_000)
    assert f.status == "ok" and f.need == 0 and f.recommended_overdraft == 0
    assert f.reserve == 425_000  # две недели расходов: 850 000 / 2
    assert len(f.months) == 3 and f.months[0].month == "2026-07-01"
    # осторожный сценарий: поступления −5% (минимум), списания прежние → +100 000 в месяц
    assert [m.balance_low for m in f.months] == [2_100_000, 2_200_000, 2_300_000]


def test_thin_reserve_recommends_overdraft_rounded_to_50k():
    f = forecast_cash(series([1_000_000] * 6), balance=300_000)
    assert f.status == "thin"
    assert f.worst_balance == 300_000 and f.need == 125_000  # резерв 425 000 − остаток 300 000
    assert f.recommended_overdraft == 150_000
    assert "меньше резерва" in f.explanation[-1]


def test_gap_uses_worst_historical_shortfall():
    # провал поступлений на 40% в истории → осторожный сценарий закладывает такой же недобор
    f = forecast_cash(series([1_000_000, 1_000_000, 1_000_000, 600_000, 1_000_000, 1_000_000], 0.95), balance=100_000)
    assert f.shortfall_pct == 40.0
    assert f.status == "gap" and f.worst_balance is not None and f.worst_balance < 0
    assert f.recommended_overdraft >= f.need


def test_overdraft_within_product_limits_and_short_history():
    f = forecast_cash(series([100_000] * 4), balance=0, overdraft_min=100_000, overdraft_max=10_000_000)
    assert f.recommended_overdraft == 100_000  # нехватка меньше минимума продукта — предлагаем минимум
    assert forecast_cash(series([1_000_000] * 2), balance=0).status == "unknown"


async def test_overview_and_feed_show_forecast(client):
    h = await auth(client, "coffee")
    o = (await client.get(f"/api/v1/companies/{COMPANY['coffee']}/overview", headers=h)).json()
    cf = o["cashForecast"]
    assert cf["status"] in ("ok", "thin", "gap") and len(cf["months"]) == 3 and cf["explanation"]
    feed = (await client.get(f"/api/v1/feed?companyId={COMPANY['coffee']}", headers=h)).json()
    cash_tips = [x for x in feed if x["id"].startswith("tip-cash-")]
    assert bool(cash_tips) == (cf["status"] in ("thin", "gap"))
    if cash_tips:
        assert f"amount={cf['recommendedOverdraft']}" in cash_tips[0]["link"]["to"]
