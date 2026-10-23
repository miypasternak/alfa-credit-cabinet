"""Кредитная политика (порт frontend/src/mocks/engine/decision.ts).

Превращает оценку риска в решение и условия. Один и тот же скор даёт разные условия
для разных продуктов: лимиты, порог автоматического решения и ставка зависят от продукта.
"""

from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Literal

from app.domain.finance import floor_to, max_amount_for_payment, monthly_payment
from app.domain.scoring import Grade, ScoringOutput

MAX_DEBT_SHARE = 0.4  # доля выручки, которую бизнес может безопасно отдавать на все кредитные платежи
COUNTER_MAX_TERM = 24  # максимальный срок контрпредложения для продуктов без залога
RATE_PREMIUM: dict[str, float] = {"A": 0, "B": 1.5, "C": 3, "D": 5}
MIN_AGE_FOR_AUTO = 12
OFFER_VALID_DAYS = 14


@dataclass(frozen=True)
class ProductSpec:
    code: str
    title: str
    min_amount: int
    max_amount: int
    min_term_months: int
    max_term_months: int
    rate_from: float
    requires_pledge: bool
    auto_decision_limit: int


@dataclass(frozen=True)
class Reason:
    kind: Literal["positive", "negative", "neutral"]
    text: str


@dataclass
class Offer:
    product_code: str
    product_title: str
    kind: Literal["approved", "counter"]
    requested_amount: int
    requested_term_months: int
    amount: int
    term_months: int
    min_term_months: int
    max_term_months: int
    max_monthly_payment: int
    max_amount: int
    rate: float
    monthly_payment: int
    expires_at: datetime


@dataclass
class Decision:
    outcome: Literal["APPROVED", "COUNTER_OFFER", "MANUAL_REVIEW", "REJECTED"]
    explanation: str
    reasons: list[Reason]
    advice: list[str] = field(default_factory=list)
    alternative_product: str | None = None


@dataclass
class DecisionOutput:
    status: Literal["APPROVED", "COUNTER_OFFER", "MANUAL_REVIEW", "REJECTED"]
    decision: Decision
    offer: Offer | None
    max_monthly_payment: float
    limit: int
    rate: float


def _m(n: float) -> str:
    return f"{round(n):,}".replace(",", " ") + " ₽"


def rate_for(product: ProductSpec, grade: Grade) -> float:
    return round(product.rate_from + RATE_PREMIUM[grade], 1)


def limit_at(product: ProductSpec, max_pay: float, term: int, rate: float) -> int:
    return min(product.max_amount, floor_to(max_amount_for_payment(max_pay, term, rate)))


def make_offer(
    product: ProductSpec,
    kind: Literal["approved", "counter"],
    *,
    requested_amount: int,
    requested_term: int,
    amount: int,
    term: int,
    min_term: int,
    max_term: int,
    max_pay: float,
    max_amount: int,
    rate: float,
    now: datetime,
) -> Offer:
    return Offer(
        product_code=product.code,
        product_title=product.title,
        kind=kind,
        requested_amount=requested_amount,
        requested_term_months=requested_term,
        amount=amount,
        term_months=term,
        min_term_months=min_term,
        max_term_months=max_term,
        max_monthly_payment=round(max_pay),
        max_amount=max_amount,
        rate=rate,
        monthly_payment=monthly_payment(amount, term, rate),
        expires_at=now + timedelta(days=OFFER_VALID_DAYS),
    )


def client_reasons(s: ScoringOutput) -> list[Reason]:
    """Причины решения простым языком — для клиента, без внутренних баллов."""
    r: list[Reason] = []
    for f in s.factors:
        match f.code:
            case "business_age":
                if f.points > 0:
                    r.append(Reason("positive", f"Бизнес работает {f.value} — это стабильная история"))
                else:
                    r.append(Reason("negative", f"Бизнесу {f.value} — по молодым компаниям мы смотрим больше данных"))
            case "overdue":
                if f.points > 0:
                    r.append(Reason("positive", "Кредиты оплачиваются без просрочек"))
                elif f.points < 0:
                    r.append(Reason("negative", f"В кредитной истории есть просрочка {f.value}"))
                else:
                    r.append(Reason("neutral", "Кредитной истории пока нет — опираемся на обороты и документы"))
            case "dti":
                if f.points > 0:
                    r.append(
                        Reason("positive", f"Невысокая долговая нагрузка: платежи по кредитам — {f.value} выручки")
                    )
                elif f.points < 0:
                    r.append(Reason("negative", f"Платежи по текущим кредитам уже составляют {f.value} выручки"))
            case "trend":
                if f.points > 0:
                    r.append(Reason("positive", f"Обороты по счёту растут ({f.value} за квартал)"))
                elif f.points < 0:
                    r.append(Reason("negative", f"Обороты по счёту снизились ({f.value} за квартал)"))
                else:
                    r.append(Reason("neutral", "Обороты по счёту стабильны"))
            case "tax_arrears":
                r.append(Reason("negative", "Есть задолженность по налогам"))
            case "mass_address":
                r.append(Reason("negative", "Компания зарегистрирована по адресу массовой регистрации"))
            case "amount_ratio" if f.points < 0:
                r.append(Reason("negative", "Запрошенная сумма велика относительно годовой выручки"))
            case "microloans":
                r.append(Reason("negative", "Есть действующие микрозаймы"))
    return sorted(r, key=lambda x: 0 if x.kind == "negative" else 1)  # стабильная сортировка: негатив первым


def decide(
    s: ScoringOutput,
    product: ProductSpec,
    *,
    amount: int,
    term_months: int,
    age_months: int,
    bki_monthly_payments: float,
    now: datetime,
) -> DecisionOutput:
    term = term_months
    rate = rate_for(product, s.grade)
    max_pay = max(0.0, MAX_DEBT_SHARE * s.revenue - bki_monthly_payments)
    limit = limit_at(product, max_pay, term, rate)
    reasons = client_reasons(s)

    # 1. Стоп-факторы
    if s.stop_factors or s.grade == "D":
        overdue = next((x for x in s.stop_factors if x.startswith("Просроч")), None)
        if overdue:
            explanation = (
                "Сейчас мы не можем одобрить финансирование: в кредитной истории есть просрочка более 90 дней. "
                "Это решение не окончательное — после погашения можно подать заявку снова."
            )
            advice = [
                "Погасите просроченную задолженность — данные в бюро кредитных историй обновляются в течение 5 рабочих дней.",
                "Через 3 месяца после погашения подайте заявку снова: данные подставятся автоматически.",
                "Если есть задолженность по налогам — погасите её, это тоже учитывается.",
            ]
        else:
            explanation = "По совокупности показателей сейчас мы не можем одобрить финансирование."
            advice = [
                "Подайте заявку повторно, когда показатели изменятся.",
                "Напишите помощнику — подскажем, как подготовиться.",
            ]
        return DecisionOutput("REJECTED", Decision("REJECTED", explanation, reasons, advice), None, max_pay, 0, rate)

    # 2. Ручная проверка
    manual: list[str] = []
    if s.grade == "C":
        manual.append("нужна дополнительная оценка показателей")
    if amount > product.auto_decision_limit:
        manual.append(f"сумма выше {_m(product.auto_decision_limit)} — такие заявки смотрит специалист")
    if age_months < MIN_AGE_FOR_AUTO:
        manual.append("бизнесу меньше года — специалист оценит его индивидуально")
    if manual:
        d = Decision(
            "MANUAL_REVIEW",
            f"Заявку рассмотрит кредитный специалист: {'; '.join(manual)}.",
            reasons,
            ["Ничего делать не нужно — если понадобятся документы, мы попросим их здесь, в кабинете."],
        )
        return DecisionOutput("MANUAL_REVIEW", d, None, max_pay, limit, rate)

    # 3. Одобрение в запрошенных параметрах
    if amount <= limit:
        offer = make_offer(
            product,
            "approved",
            requested_amount=amount,
            requested_term=term,
            amount=amount,
            term=term,
            min_term=term,
            max_term=term,
            max_pay=max_pay,
            max_amount=amount,
            rate=rate,
            now=now,
        )
        text = (
            f"Одобрили {_m(amount)} на {term} мес. по ставке {rate}% годовых. "
            f"Платёж {_m(offer.monthly_payment)} в месяц комфортен для ваших оборотов."
        )
        return DecisionOutput("APPROVED", Decision("APPROVED", text, reasons), offer, max_pay, limit, rate)

    # 4. Контрпредложение: меньше сумма и/или дольше срок
    cap = product.max_term_months if product.requires_pledge else COUNTER_MAX_TERM
    max_term = max(term, min(product.max_term_months, cap))
    limit_max = limit_at(product, max_pay, max_term, rate)
    if limit_max >= product.min_amount:
        best = next((t for t in range(term, max_term + 1) if limit_at(product, max_pay, t, rate) >= amount), max_term)
        offer_amount = min(amount, limit_at(product, max_pay, best, rate))
        dti = next((f.value for f in s.factors if f.code == "dti"), "")
        offer = make_offer(
            product,
            "counter",
            requested_amount=amount,
            requested_term=term,
            amount=offer_amount,
            term=best,
            min_term=term,
            max_term=max_term,
            max_pay=max_pay,
            max_amount=min(amount, limit_max),
            rate=rate,
            now=now,
        )
        text = (
            f"Платежи по текущим кредитам уже составляют {dti} выручки. Чтобы новый кредит не создавал кассовых "
            f"разрывов, ежемесячный платёж должен быть не выше {_m(max_pay)}. Поэтому мы предлагаем "
            f"{'меньшую сумму' if offer_amount < amount else 'тот же объём'}"
            f"{' на более длинный срок' if best > term else ''} — срок можно выбрать самостоятельно."
        )
        advice = [
            "Чем длиннее срок, тем больше доступная сумма при том же платеже.",
            "После погашения части текущих кредитов лимит вырастет.",
        ]
        return DecisionOutput(
            "COUNTER_OFFER", Decision("COUNTER_OFFER", text, reasons, advice), offer, max_pay, limit, rate
        )

    d = Decision(
        "REJECTED",
        "Текущая долговая нагрузка не позволяет добавить ещё один регулярный платёж без риска кассовых разрывов.",
        reasons,
        [
            "Овердрафт гасится из поступлений и не создаёт фиксированного платежа — он может подойти.",
            "Вернитесь к заявке после погашения части текущих кредитов.",
        ],
        alternative_product=None if product.code == "overdraft" else "overdraft",
    )
    return DecisionOutput("REJECTED", d, None, max_pay, 0, rate)


def counter_amount_at(
    offer_max_pay: float, offer_rate: float, requested: int, max_amount: int, product: ProductSpec, term: int
) -> int:
    """Сумма контрпредложения при выбранном клиентом сроке — та же формула, что на фронте."""
    return min(requested, max_amount, limit_at(product, offer_max_pay, term, offer_rate))
