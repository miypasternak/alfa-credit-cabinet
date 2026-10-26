"""Прогноз денег на счёте на 3 месяца — чтобы заранее увидеть кассовый разрыв и подобрать размер овердрафта.

Модель намеренно простая и объяснимая (каждую цифру можно пересчитать руками):
* ожидаемые поступления и списания — средние за последние 3 месяца по расчётному счёту;
* осторожный сценарий — поступления падают так же, как в худший месяц истории (недобор к среднему
  трёх предыдущих месяцев, не меньше 5%), а списания остаются прежними: расходы бизнеса гибче не становятся;
* резерв — две недели расходов (половина месячных списаний): столько денег стоит держать на счёте,
  чтобы задержка оплаты от клиентов не сорвала зарплату и платежи поставщикам;
* разрыв — остаток в осторожном сценарии уходит в минус; «тонкий запас» — ниже резерва.
Рекомендованный овердрафт закрывает нехватку до резерва: округление вверх до 50 тыс. ₽, в границах продукта.
"""

import math
from dataclasses import dataclass, field
from datetime import date
from typing import Literal

from app.domain.scoring import TurnoverPoint

HORIZON_MONTHS = 3
MIN_SHORTFALL = 0.05  # меньше 5% недобора не закладываем — шум
RESERVE_SHARE = 0.5  # две недели расходов
ROUND_TO = 50_000

Status = Literal["ok", "thin", "gap", "unknown"]


@dataclass(frozen=True)
class ForecastMonth:
    month: str  # YYYY-MM-01
    inflow: int  # ожидаемые поступления (осторожный сценарий)
    outflow: int
    balance_expected: int  # остаток на конец месяца, если всё как обычно
    balance_low: int  # остаток в осторожном сценарии


@dataclass(frozen=True)
class CashForecast:
    status: Status
    balance: int
    reserve: int
    months: list[ForecastMonth] = field(default_factory=list)
    shortfall_pct: float = 0.0  # заложенный недобор поступлений, %
    worst_month: str | None = None  # месяц с худшим остатком в осторожном сценарии
    worst_balance: int | None = None
    need: int = 0  # сколько не хватает до резерва (0 — хватает)
    recommended_overdraft: int = 0
    explanation: list[str] = field(default_factory=list)


def _next_month(ym: date, k: int) -> date:
    y, m = divmod(ym.month - 1 + k, 12)
    return date(ym.year + y, m + 1, 1)


def _fmt(n: float) -> str:
    return f"{round(n):,}".replace(",", "\u00a0") + "\u00a0₽"  # неразрывные пробелы: сумма не рвётся на две строки


def forecast_cash(
    turnover: list[TurnoverPoint],
    balance: int,
    *,
    overdraft_min: int = 100_000,
    overdraft_max: int = 10_000_000,
    horizon: int = HORIZON_MONTHS,
) -> CashForecast:
    """Прогноз по помесячным оборотам и текущему остатку. Меньше 3 месяцев истории — прогноз не строим."""
    if len(turnover) < 3:
        return CashForecast(
            status="unknown",
            balance=balance,
            reserve=0,
            explanation=["Для прогноза нужны обороты по счёту хотя бы за 3 месяца."],
        )
    last = turnover[-3:]
    exp_in = sum(t.inflow for t in last) / 3
    exp_out = sum(t.outflow for t in last) / 3
    inflows = [t.inflow for t in turnover]
    shortfalls = [
        1 - inflows[i] / (sum(inflows[i - 3 : i]) / 3) for i in range(3, len(inflows)) if sum(inflows[i - 3 : i])
    ]
    shortfall = max([MIN_SHORTFALL, *shortfalls])
    low_in = exp_in * (1 - shortfall)
    reserve = round(exp_out * RESERVE_SHARE / 1000) * 1000

    start = date.fromisoformat(turnover[-1].month[:10]).replace(day=1)
    months: list[ForecastMonth] = []
    b_exp = b_low = float(balance)
    for k in range(1, horizon + 1):
        b_exp += exp_in - exp_out
        b_low += low_in - exp_out
        months.append(
            ForecastMonth(
                month=_next_month(start, k).isoformat(),
                inflow=round(low_in / 1000) * 1000,
                outflow=round(exp_out / 1000) * 1000,
                balance_expected=round(b_exp / 1000) * 1000,
                balance_low=round(b_low / 1000) * 1000,
            )
        )
    # худшая точка — сейчас или в одном из месяцев прогноза
    points = [(start.isoformat(), float(balance))] + [(m.month, float(m.balance_low)) for m in months]
    worst_month, worst = min(points, key=lambda p: p[1])
    need = max(0, math.ceil((reserve - worst) / 1000) * 1000)
    status: Status = "gap" if worst < 0 else "thin" if need > 0 else "ok"
    overdraft = 0
    if need:
        overdraft = min(overdraft_max, max(overdraft_min, math.ceil(need / ROUND_TO) * ROUND_TO))

    explanation = [
        f"Средние поступления за 3 месяца — {_fmt(exp_in)}, списания — {_fmt(exp_out)} в месяц.",
        f"Осторожный сценарий: поступления на {shortfall * 100:.0f}% ниже среднего — как в худший месяц истории.",
        f"Резерв — две недели расходов: {_fmt(reserve)}.",
    ]
    if status == "ok":
        explanation.append(f"Даже в осторожном сценарии на счёте не меньше {_fmt(worst)} — запаса хватает.")
    elif status == "thin":
        explanation.append(
            f"Остаток может опуститься до {_fmt(worst)} — меньше резерва на {_fmt(need)}. "
            "Задержка оплаты от клиентов ударит по зарплате и платежам поставщикам."
        )
    else:
        explanation.append(f"В осторожном сценарии денег не хватит: остаток уйдёт в {_fmt(worst)}.")
    return CashForecast(
        status=status,
        balance=balance,
        reserve=reserve,
        months=months,
        shortfall_pct=round(shortfall * 100, 1),
        worst_month=worst_month,
        worst_balance=round(worst / 1000) * 1000,
        need=need,
        recommended_overdraft=overdraft,
        explanation=explanation,
    )
