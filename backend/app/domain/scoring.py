"""Скоринговая карта scorecard-v1.2 (порт frontend/src/mocks/engine/scoring.ts).

Скоринг оценивает риск, но НЕ принимает решение — это делает кредитная политика (decision.py).
"""

from dataclasses import dataclass, field
from typing import Literal

MODEL_VERSION = "scorecard-v1.2"
BASE_SCORE = 600

Grade = Literal["A", "B", "C", "D"]
Source = Literal["ЕГРЮЛ", "БКИ", "Прозрачный бизнес", "Обороты", "Анкета", "Документы"]


@dataclass(frozen=True)
class TurnoverPoint:
    month: str
    inflow: int
    outflow: int


@dataclass(frozen=True)
class Factor:
    code: str
    label: str
    value: str
    points: int
    source: Source


@dataclass(frozen=True)
class ScoringInput:
    age_months: int
    liquidating: bool
    max_overdue_days: int
    has_credit_history: bool
    has_microloans: bool
    inquiries_90d: int
    bki_monthly_payments: float
    mass_address: bool
    tax_arrears: float
    disqualified_director: bool
    turnover: list[TurnoverPoint]
    declared_revenue: float
    amount: float
    document_revenue: float | None = None


@dataclass
class ScoringOutput:
    score: int
    grade: Grade
    factors: list[Factor]
    stop_factors: list[str]
    revenue: float
    revenue_source: Literal["Документы", "Обороты", "Анкета"]
    dti: float
    trend_pct: float
    model_version: str = field(default=MODEL_VERSION)


def _avg(xs: list[float]) -> float:
    return sum(xs) / len(xs) if xs else 0.0


def avg_inflow(turnover: list[TurnoverPoint], months: int = 6) -> float:
    return _avg([t.inflow for t in turnover[-months:]])


def trend_pct(turnover: list[TurnoverPoint]) -> float:
    """Средние поступления за последние 3 месяца к предыдущим 3, %."""
    last = [t.inflow for t in turnover[-3:]]
    prev = [t.inflow for t in turnover[-6:-3]]
    if not last or not prev:
        return 0.0
    return (_avg(last) - _avg(prev)) / _avg(prev) * 100


def grade_of(score: int) -> Grade:
    return "A" if score >= 720 else "B" if score >= 640 else "C" if score >= 560 else "D"


def _fmt_m(n: float) -> str:
    v = f"{n / 1_000_000:.2f}".rstrip("0").rstrip(".").replace(".", ",")
    return f"{v}\u00a0млн\u00a0₽"


def score(inp: ScoringInput) -> ScoringOutput:
    factors: list[Factor] = []
    stops: list[str] = []

    # 1. Возраст бизнеса
    age = inp.age_months
    age_label = f"{age // 12} г. {age % 12} мес." if age >= 12 else f"{age} мес."
    pts = -80 if age < 6 else -30 if age < 12 else 30 if age < 36 else 60
    factors.append(Factor("business_age", "Возраст бизнеса", age_label, pts, "ЕГРЮЛ"))
    if age < 3:
        stops.append("Бизнес зарегистрирован менее 3 месяцев назад")
    if inp.liquidating:
        stops.append("Компания в процессе ликвидации")

    # 2. Платёжная дисциплина
    od = inp.max_overdue_days
    if not inp.has_credit_history:
        factors.append(Factor("overdue", "Кредитная история", "нет кредитов", 0, "БКИ"))
    else:
        pts = -200 if od >= 90 else -120 if od >= 30 else -40 if od > 0 else 50
        factors.append(Factor("overdue", "Максимальная просрочка", f"{od} дн." if od else "нет", pts, "БКИ"))
    if od >= 90:
        stops.append(f"Просроченная задолженность {od} дней")
    if inp.has_microloans:
        factors.append(Factor("microloans", "Микрозаймы", "есть", -40, "БКИ"))
    if inp.inquiries_90d >= 4:
        factors.append(Factor("inquiries", "Запросы в БКИ за 90 дней", str(inp.inquiries_90d), -20, "БКИ"))

    # 3. Выручка: документы > обороты в банке > анкета
    bank_revenue = avg_inflow(inp.turnover)
    if inp.document_revenue:
        revenue, revenue_source = inp.document_revenue, "Документы"
    elif bank_revenue:
        revenue, revenue_source = bank_revenue, "Обороты"
    else:
        revenue, revenue_source = inp.declared_revenue, "Анкета"

    # 4. Долговая нагрузка
    dti = inp.bki_monthly_payments / revenue if revenue > 0 else 1.0
    pts = -120 if dti > 0.5 else -50 if dti > 0.3 else 0 if dti > 0.2 else 40
    factors.append(Factor("dti", "Долговая нагрузка (платежи / выручка)", f"{round(dti * 100)}%", pts, "БКИ"))

    # 5. Динамика оборотов
    tr = trend_pct(inp.turnover)
    pts = -60 if tr < -5 else 40 if tr > 5 else 0
    factors.append(
        Factor("trend", "Динамика оборотов (3 мес. к 3 мес.)", f"{'+' if tr > 0 else ''}{tr:.1f}%", pts, "Обороты")
    )

    # 6. Риск-признаки
    if inp.mass_address:
        factors.append(Factor("mass_address", "Адрес массовой регистрации", "да", -40, "Прозрачный бизнес"))
    if inp.tax_arrears > 0:
        arrears = f"{round(inp.tax_arrears):,}".replace(",", "\u00a0")
        factors.append(Factor("tax_arrears", "Задолженность по налогам", f"{arrears} ₽", -60, "Прозрачный бизнес"))
    if inp.disqualified_director:
        stops.append("Руководитель дисквалифицирован")

    # 7. Сумма относительно годовой выручки
    ratio = inp.amount / (revenue * 12) if revenue > 0 else 9.0
    pts = -70 if ratio > 0.5 else 0 if ratio > 0.2 else 20
    factors.append(Factor("amount_ratio", "Сумма / годовая выручка", f"{ratio:.2f}", pts, "Анкета"))

    # 8. Расхождение заявленной выручки с оборотами
    if bank_revenue > 0 and inp.declared_revenue > 0:
        delta = (inp.declared_revenue - bank_revenue) / bank_revenue
        if abs(delta) > 0.15:
            value = f"{_fmt_m(inp.declared_revenue)} vs {_fmt_m(bank_revenue)}"
            factors.append(Factor("revenue_mismatch", "Заявленная выручка vs обороты", value, -30, "Анкета"))

    total = BASE_SCORE + sum(f.points for f in factors)
    return ScoringOutput(total, grade_of(total), factors, stops, revenue, revenue_source, dti, tr)
