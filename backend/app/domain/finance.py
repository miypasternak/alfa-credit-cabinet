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
