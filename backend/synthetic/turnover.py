"""Генератор оборотов по счёту — тот же LCG, что во фронтенд-моке: одинаковые ряды при одинаковом зерне."""

import math
from collections.abc import Callable
from datetime import datetime, timedelta


def seeded(seed: int) -> Callable[[], float]:
    """Линейный конгруэнтный генератор как в TS: одинаковые последовательности на фронте и бэке."""
    s = seed & 0xFFFFFFFF

    def nxt() -> float:
        nonlocal s
        s = (s * 1664525 + 1013904223) & 0xFFFFFFFF
        return s / 2**32

    return nxt


def months_ago(n: int, frm: datetime | None = None) -> datetime:
    """Как Date.setMonth(getMonth() - n) в JS — включая перенос дня (31 → следующий месяц)."""
    frm = frm or datetime.now()
    y, m = divmod(frm.month - 1 - n, 12)
    return frm.replace(year=frm.year + y, month=m + 1, day=1) + timedelta(days=frm.day - 1)


def date_months_ago(n: int) -> str:
    return months_ago(n).strftime("%Y-%m-%d")


def _round(x: float) -> int:
    return math.floor(x + 0.5)


def gen_turnover(base: float, growth: float, months: int, seed: int, noise: float = 0.06) -> list[dict]:
    """Помесячные поступления и списания: тренд base·(1+growth)^k, шум ±noise, списания 82–92% поступлений."""
    rnd = seeded(seed)
    now = datetime.now()
    out = []
    for i in range(months - 1, -1, -1):
        d = months_ago(i, now)
        month = d.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        k = months - 1 - i
        trend = base * (1 + growth) ** k
        nz = 1 + (rnd() - 0.5) * 2 * noise
        inflow = _round(trend * nz / 1000) * 1000
        outflow = _round(inflow * (0.82 + rnd() * 0.1) / 1000) * 1000
        out.append({"month": month.strftime("%Y-%m-%dT00:00:00"), "inflow": inflow, "outflow": outflow})
    return out


def params_for(revenue: float, trend_pct: float, months: int) -> tuple[float, float]:
    """Параметры ряда по понятным величинам: средние поступления за последние 6 мес. и динамика «3 мес. к 3 мес.».

    Возвращает (base, growth) для gen_turnover: тренд в среднем даёт ровно эти значения (шум — сверху).
    """
    growth = (1 + trend_pct / 100) ** (1 / 3) - 1
    last = range(max(0, months - 6), months)
    mean_factor = sum((1 + growth) ** k for k in last) / max(1, len(last))
    return revenue / mean_factor, growth
