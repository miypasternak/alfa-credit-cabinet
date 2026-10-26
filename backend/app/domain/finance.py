"""Финансовые расчёты. Формулы совпадают с frontend/src/shared/lib/finance.ts — цифры на фронте и бэке одинаковые."""

import math


def js_round(x: float) -> int:
    """Округление как Math.round в JS (половина — вверх), а не банковское round() в Python."""
    return math.floor(x + 0.5)


def monthly_payment(amount: float, term_months: int, rate_yearly: float) -> int:
    """Аннуитетный ежемесячный платёж."""
    if amount <= 0 or term_months <= 0:
        return 0
    r = rate_yearly / 12 / 100
    if r == 0:
        return js_round(amount / term_months)
    return js_round(amount * r / (1 - (1 + r) ** -term_months))


def max_amount_for_payment(payment: float, term_months: int, rate_yearly: float) -> float:
    """Максимальная сумма кредита, при которой платёж не превышает `payment`."""
    if payment <= 0 or term_months <= 0:
        return 0.0
    r = rate_yearly / 12 / 100
    if r == 0:
        return payment * term_months
    return payment * (1 - (1 + r) ** -term_months) / r


def floor_to(value: float, step: int = 100_000) -> int:
    return math.floor(value / step) * step


def clamp(value: float, lo: float, hi: float) -> float:
    return min(max(value, lo), hi)


def add_months(dt, months: int):
    """Как Date.setMonth(getMonth() + n) в JS — с переносом дня (31 января + 1 мес. → 3 марта)."""
    from datetime import timedelta

    y, m = divmod(dt.month - 1 + months, 12)
    return dt.replace(year=dt.year + y, month=m + 1, day=1) + timedelta(days=dt.day - 1)


def build_schedule(amount: int, term_months: int, rate_yearly: float, issued_at) -> list[dict]:
    """График аннуитетных платежей (порт buildSchedule из frontend/src/shared/lib/finance.ts)."""
    monthly = monthly_payment(amount, term_months, rate_yearly)
    r = rate_yearly / 12 / 100
    rows: list[dict] = []
    balance = amount
    for n in range(1, term_months + 1):
        interest = js_round(balance * r)
        principal = balance if n == term_months else monthly - interest
        balance = max(0, balance - principal)
        rows.append(
            {
                "n": n,
                "date": add_months(issued_at, n).isoformat(),
                "payment": principal + interest,
                "principal": principal,
                "interest": interest,
                "balance": balance,
            }
        )
    return rows
