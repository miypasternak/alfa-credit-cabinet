"""Готовые профили клиентов для студии: один клик — типовой случай, дальше можно править."""

import random
from collections.abc import Callable

from synthetic import catalog
from synthetic.spec import (
    AccountSpec,
    BkiSpec,
    ClientSpec,
    CompanySpec,
    FnsSpec,
    LoanSpec,
    UserSpec,
    new_seed,
)

# Заявка, на которой студия показывает ожидаемый исход профиля
DEFAULT_APPLICATION = {"product_code": "working_capital", "amount": 1_500_000, "term_months": 12}


def _reliable(seed: int) -> ClientSpec:
    return ClientSpec(
        seed=seed,
        title="Надёжный заёмщик",
        company=CompanySpec(legal_form="ООО", okved="46.90", region="Республика Татарстан", age_months=48),
        account=AccountSpec(monthly_revenue=2_400_000, trend_pct=6, volatility="low"),
        bki=BkiSpec(
            loans=[
                LoanSpec(creditor="ПАО «Банк Север»", amount=2_000_000, outstanding=900_000, monthly_payment=120_000)
            ],
            inquiries_90d=1,
        ),
        user=UserSpec(),
    )


def _overloaded(seed: int) -> ClientSpec:
    return ClientSpec(
        seed=seed,
        title="Перегружен кредитами",
        company=CompanySpec(legal_form="ООО", okved="49.41", region="Нижегородская область", age_months=60),
        account=AccountSpec(monthly_revenue=1_500_000, trend_pct=0, volatility="low"),
        bki=BkiSpec(
            loans=[
                LoanSpec(
                    creditor="ООО «Лизинг-Партнёр»",
                    type="Лизинг",
                    amount=9_000_000,
                    outstanding=6_000_000,
                    monthly_payment=330_000,
                    opened_months_ago=20,
                ),
                LoanSpec(
                    creditor="ПАО «Невский банк»",
                    type="Кредит на пополнение оборотных средств",
                    amount=2_500_000,
                    outstanding=1_400_000,
                    monthly_payment=180_000,
                    opened_months_ago=10,
                ),
            ],
            inquiries_90d=2,
        ),
        user=UserSpec(),
    )


def _overdue(seed: int) -> ClientSpec:
    return ClientSpec(
        seed=seed,
        title="С просрочкой 95 дней",
        company=CompanySpec(legal_form="ООО", okved="10.71", region="Ростовская область", age_months=80),
        account=AccountSpec(monthly_revenue=2_000_000, trend_pct=-3, volatility="medium"),
        bki=BkiSpec(
            loans=[
                LoanSpec(
                    creditor="ПАО «Банк Север»",
                    type="Кредит на оборудование",
                    amount=4_000_000,
                    outstanding=3_100_000,
                    monthly_payment=260_000,
                    max_overdue_days=95,
                    opened_months_ago=18,
                )
            ],
            inquiries_90d=5,
        ),
        user=UserSpec(),
    )


def _young(seed: int) -> ClientSpec:
    return ClientSpec(
        seed=seed,
        title="Молодой бизнес",
        company=CompanySpec(legal_form="ИП", okved="47.91", region="Краснодарский край", age_months=7),
        account=AccountSpec(monthly_revenue=600_000, trend_pct=15, volatility="medium"),
        bki=BkiSpec(inquiries_90d=1),
        user=UserSpec(),
    )


def _falling(seed: int) -> ClientSpec:
    return ClientSpec(
        seed=seed,
        title="Падающие обороты и риск-признаки",
        company=CompanySpec(legal_form="ООО", okved="47.11", region="Самарская область", age_months=30),
        account=AccountSpec(monthly_revenue=1_800_000, trend_pct=-20, volatility="medium"),
        bki=BkiSpec(
            loans=[
                LoanSpec(creditor="АО «Банк Урал»", amount=3_000_000, outstanding=2_200_000, monthly_payment=480_000)
            ],
            inquiries_90d=4,
        ),
        fns=FnsSpec(mass_address=True),
        user=UserSpec(),
    )


def _no_account(seed: int) -> ClientSpec:
    return ClientSpec(
        seed=seed,
        title="Без счёта в банке",
        company=CompanySpec(legal_form="ООО", okved="62.01", region="Санкт-Петербург", age_months=40),
        account=AccountSpec(has_account=False, monthly_revenue=1_200_000),
        bki=BkiSpec(
            loans=[
                LoanSpec(creditor="ПАО «Невский банк»", amount=1_000_000, outstanding=400_000, monthly_payment=50_000)
            ],
        ),
        user=UserSpec(),
    )


def _random(seed: int) -> ClientSpec:
    rnd = random.Random(seed)  # noqa: S311 — синтетика
    form = rnd.choice(["ООО", "ООО", "ИП", "АО"])
    revenue = rnd.choice([400_000, 800_000, 1_500_000, 2_500_000, 4_000_000, 7_000_000])
    loans = []
    for _ in range(rnd.choice([0, 1, 1, 2])):
        payment = round(revenue * rnd.uniform(0.03, 0.2) / 1000) * 1000
        loans.append(
            LoanSpec(
                creditor=rnd.choice(catalog.CREDITORS),
                type=rnd.choice(catalog.LOAN_TYPES),
                amount=payment * 24,
                outstanding=payment * rnd.randrange(4, 20),
                monthly_payment=payment,
                max_overdue_days=rnd.choice([0, 0, 0, 0, 5, 20, 45, 95]),
                opened_months_ago=rnd.randrange(3, 36),
            )
        )
    return ClientSpec(
        seed=seed,
        title="Случайный клиент",
        company=CompanySpec(
            legal_form=form,
            okved=rnd.choice(list(catalog.OKVED)),
            region=rnd.choice(list(catalog.REGIONS)),
            age_months=rnd.choice([4, 9, 18, 30, 48, 80, 120]),
        ),
        account=AccountSpec(
            has_account=rnd.random() > 0.1,
            monthly_revenue=revenue,
            trend_pct=rnd.choice([-25, -10, -3, 0, 4, 8, 15]),
            volatility=rnd.choice(["low", "medium", "high"]),
        ),
        bki=BkiSpec(loans=loans, inquiries_90d=rnd.choice([0, 1, 2, 4, 6])),
        fns=FnsSpec(
            tax_arrears=rnd.choice([0, 0, 0, 0, 120_000]),
            mass_address=rnd.random() < 0.1,
        ),
        user=UserSpec(),
    )


# код → (название, описание, ожидаемый исход на заявке DEFAULT_APPLICATION, фабрика)
PRESETS: dict[str, tuple[str, str, str, Callable[[int], ClientSpec]]] = {
    "reliable": ("Надёжный", "4 года, растущие обороты, чистая кредитная история", "Одобрение", _reliable),
    "overloaded": (
        "Перегружен кредитами",
        "Платежи по кредитам — около трети выручки",
        "Контрпредложение",
        _overloaded,
    ),
    "overdue": ("С просрочкой", "Просрочка 95 дней в кредитной истории", "Отказ", _overdue),
    "young": ("Молодой бизнес", "7 месяцев, нет кредитной истории", "Запрос документов → специалист", _young),
    "falling": ("Падающие обороты", "−20% за квартал, адрес массовой регистрации", "Ручная проверка", _falling),
    "no_account": (
        "Без счёта в банке",
        "Выручка только со слов клиента, счёт откроется при выдаче",
        "Одобрение",
        _no_account,
    ),
    "random": ("Случайный", "Правдоподобная случайная комбинация", "Любой", _random),
}


def make_preset(code: str, seed: int | None = None) -> ClientSpec:
    return PRESETS[code][3](seed if seed is not None else new_seed())
