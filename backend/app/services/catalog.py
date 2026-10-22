"""Подбор продукта под задачу (порт recommend из frontend/src/mocks/assistant.ts)."""

from app.domain.finance import clamp, monthly_payment
from app.models import Product
from app.schemas.catalog import RecommendationOut, RecommendRequest

PURPOSE_LABELS = {
    "stock": "Закупка товара или сырья",
    "cash_gap": "Кассовый разрыв",
    "payroll_taxes": "Зарплата и налоги",
    "equipment": "Оборудование или транспорт",
    "contracts": "Исполнение контрактов",
    "expansion": "Развитие и расширение",
    "other": "Другое",
}


def _fmt(n: float) -> str:
    return f"{round(n):,}".replace(",", " ") + " ₽"


def recommend(req: RecommendRequest, products: list[Product], pre_approved: int | None = None) -> RecommendationOut:
    by_code = {p.code: p for p in products}
    hint = req.amount or pre_approved or 1_500_000
    match req.purpose:
        case "equipment" | "expansion":
            code = "investment" if hint >= 2_500_000 else "working_capital"
        case "cash_gap" | "payroll_taxes":
            code = "overdraft"
        case "contracts":
            code = "credit_line"
        case _:
            code = "working_capital"
    p = by_code[code]
    amount = int(clamp(round(hint / 10_000) * 10_000, p.min_amount, p.max_amount))
    term = int(clamp(req.term_months or (60 if code == "investment" else 12), p.min_term_months, p.max_term_months))
    rate = float(p.rate_from)

    why: list[str] = []
    if req.purpose:
        why.append(f"Подходит для цели «{PURPOSE_LABELS[req.purpose]}»")
    why.append(
        {
            "overdraft": "Гасится автоматически из поступлений — платите только за дни пользования",
            "credit_line": "Можно брать деньги частями под каждый контракт и возвращать по мере оплаты",
            "investment": "Длинный срок до 7 лет делает платёж комфортным, обеспечение — само оборудование",
            "working_capital": "Вся сумма сразу на счёт, до 10 млн ₽ без залога",
        }[code]
    )
    if req.urgency == "today" and code == "investment":
        why.append(
            "Решение по инвестиционному кредиту — от 1 рабочего дня; "
            "если деньги нужны сегодня, рассмотрите оборотный кредит"
        )
    if req.amount and req.amount != amount:
        why.append(f"Сумма приведена к границам продукта: {_fmt(p.min_amount)} – {_fmt(p.max_amount)}")
    if pre_approved and amount <= pre_approved:
        why.append(f"Укладывается в предварительно доступный лимит {_fmt(pre_approved)}")

    alternatives = [x.code for x in products if x.code != code and req.purpose in x.purposes][:2]
    return RecommendationOut(
        product_code=code,
        product_title=p.title,
        amount=amount,
        term_months=term,
        rate=rate,
        monthly_payment=monthly_payment(amount, term, rate),
        why=why,
        alternatives=alternatives,
    )
