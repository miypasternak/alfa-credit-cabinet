"""Генератор: ClientSpec → согласованные данные компании, пользователя и «внешних систем».

Детерминирован: одинаковая спецификация (вместе с зерном) даёт одинаковые реквизиты, имена и обороты —
поэтому предпросмотр в студии совпадает с тем, что будет создано.
"""

import random
from dataclasses import dataclass, field
from datetime import datetime

from synthetic import catalog
from synthetic.ids import inn_legal, inn_person, ogrn
from synthetic.spec import ClientSpec, slug_email
from synthetic.turnover import date_months_ago, gen_turnover, params_for

NOISE = {"low": 0.04, "medium": 0.08, "high": 0.14}
DEFAULT_PASSWORD = "demo"  # noqa: S105 — пароль демо-аккаунтов, как у встроенных персон


@dataclass
class Generated:
    inn: str
    ogrn: str
    name: str
    full_name: str
    legal_form: str
    okved: str
    okved_name: str
    segment: str
    region: str
    director: str
    address: str
    employees: int
    world: dict  # данные во внешних системах: egrul, bki, fns, core (None — нет счёта), document_revenue
    user: dict | None = None  # id, email, full_name, position, password
    company_id: str | None = None
    warnings: list[str] = field(default_factory=list)

    def company_row(self) -> dict:
        return {
            "inn": self.inn,
            "ogrn": self.ogrn,
            "name": self.name,
            "legal_form": self.legal_form,
            "okved": self.okved,
            "okved_name": self.okved_name,
            "segment": self.segment,
            "region": self.region,
        }


def _person(rnd: random.Random) -> tuple[str, str, str]:
    """(Фамилия, Имя, Отчество)."""
    if rnd.random() < 0.5:
        return rnd.choice(catalog.LAST_M), rnd.choice(catalog.FIRST_M), rnd.choice(catalog.MIDDLE_M)
    return rnd.choice(catalog.LAST_F), rnd.choice(catalog.FIRST_F), rnd.choice(catalog.MIDDLE_F)


def _first_last(fio: str) -> str:
    """«Смирнова Анна Сергеевна» → «Анна Смирнова»; строку из одного-двух слов оставляем как есть."""
    parts = fio.split()
    return f"{parts[1]} {parts[0]}" if len(parts) >= 3 else fio


def _segment(employees: int, monthly_revenue: float) -> str:
    """Критерии МСП: микро — до 15 человек и 120 млн ₽ в год, малый — до 100 человек и 800 млн ₽."""
    annual = monthly_revenue * 12
    if employees <= 15 and annual <= 120_000_000:
        return "micro"
    if employees <= 100 and annual <= 800_000_000:
        return "small"
    return "medium"


def _bki_score(spec: ClientSpec, max_overdue: int) -> int:
    if not spec.bki.loans:
        return 0
    micro = any("микрозайм" in loan.type.lower() for loan in spec.bki.loans)
    score = 820 - min(max_overdue, 120) * 3 - spec.bki.inquiries_90d * 15 - (60 if micro else 0)
    return max(300, min(900, score))


def generate(spec: ClientSpec, taken_inns: set[str] | frozenset[str] = frozenset()) -> Generated:
    rnd = random.Random(spec.seed)  # noqa: S311 — синтетика
    c = spec.company
    city, region_code = catalog.REGIONS.get(c.region, (f"г. {c.region}", "77"))
    person = c.legal_form == "ИП"
    warnings: list[str] = []

    inn = c.inn
    if inn is None:
        for _ in range(50):
            inn = (inn_person if person else inn_legal)(rnd, region_code)
            if inn not in taken_inns:
                break
    assert inn is not None
    reg_year = datetime.now().year - c.age_months // 12
    ogrn_value = c.ogrn or ogrn(rnd, region_code, reg_year, person=person)

    last, first, middle = _person(rnd)
    director = c.director or f"{last} {first} {middle}"
    if person:
        d_last, d_first, d_middle = director.split()[:3] if len(director.split()) >= 3 else (last, first, middle)
        name = c.name or f"ИП {d_last} {d_first[0]}. {d_middle[0]}."
        full_name = c.full_name or f"Индивидуальный предприниматель {director}"
    else:
        word = rnd.choice(catalog.COMPANY_WORDS)
        name = c.name or f"{c.legal_form} «{word}»"
        long_form = "Общество с ограниченной ответственностью" if c.legal_form == "ООО" else "Акционерное общество"
        full_name = c.full_name or (
            f"{long_form} «{word}»" if not c.name else f"{long_form} {name[len(c.legal_form) :].strip()}"
        )
    okved_name = c.okved_name or catalog.OKVED.get(c.okved, ("Иная деятельность", 150_000))[0]
    per_employee = catalog.OKVED.get(c.okved, ("", 150_000))[1]
    address = c.address or f"{city}, {rnd.choice(catalog.STREETS)}, д. {rnd.randrange(1, 120)}"

    a = spec.account
    revenue = a.monthly_revenue
    employees = c.employees if c.employees is not None else max(1, round(revenue / per_employee))
    segment = c.segment or _segment(employees, revenue)

    # --- внешние системы
    core = None
    if a.has_account:
        if a.exact:
            turnover = gen_turnover(a.exact.base, a.exact.growth, a.exact.months, a.exact.seed, a.exact.noise)
        else:
            months = min(12, max(1, c.age_months))
            base, growth = params_for(revenue, a.trend_pct, months)
            turnover = gen_turnover(base, growth, months, spec.seed % 100_000, NOISE[a.volatility])
            if months < 6:
                warnings.append("Бизнесу меньше полугода — обороты есть только за отработанные месяцы")
        balance = a.balance if a.balance is not None else round(revenue * 0.35 / 1000) * 1000
        core = {"balance": balance, "turnover": turnover}

    loans = [
        {
            "creditor": loan.creditor,
            "type": loan.type,
            "amount": loan.amount,
            "outstanding": loan.outstanding,
            "monthly_payment": loan.monthly_payment,
            "max_overdue_days": loan.max_overdue_days,
            "opened_at": date_months_ago(loan.opened_months_ago),
        }
        for loan in spec.bki.loans
    ]
    max_overdue = max((loan.max_overdue_days for loan in spec.bki.loans), default=0)
    world = {
        "egrul": {
            "inn": inn,
            "ogrn": ogrn_value,
            "name_short": name,
            "name_full": full_name,
            "status": "В СТАДИИ ЛИКВИДАЦИИ" if c.liquidating else "ДЕЙСТВУЮЩЕЕ",
            "reg_date": date_months_ago(c.age_months),
            "okved": {"code": c.okved, "name": okved_name},
            "director": {"fio": director},
            "address": address,
        },
        "bki": {
            "score": spec.bki.score if spec.bki.score is not None else _bki_score(spec, max_overdue),
            "inquiries_90d": spec.bki.inquiries_90d,
            "max_overdue_days": max_overdue,
            "loans": loans,
        },
        "fns": {
            "mass_address": spec.fns.mass_address,
            "tax_arrears": spec.fns.tax_arrears,
            "employees": employees,
            "disqualified_director": spec.fns.disqualified_director,
        },
        "core": core,
        "document_revenue": spec.document_revenue,
    }

    user = None
    if spec.user is not None:
        u = spec.user
        user = {
            "id": u.id,
            "email": (u.email or slug_email(inn)).lower(),
            # как в кабинете банка: «Имя Фамилия» — приветствие по имени (у ИП — из ФИО предпринимателя)
            "full_name": u.full_name or (_first_last(director) if person else " ".join(_person(rnd)[1::-1])),
            "position": u.position or ("Индивидуальный предприниматель" if person else "Генеральный директор"),
            "password": u.password or DEFAULT_PASSWORD,
        }

    return Generated(
        inn=inn,
        ogrn=ogrn_value,
        name=name,
        full_name=full_name,
        legal_form=c.legal_form,
        okved=c.okved,
        okved_name=okved_name,
        segment=segment,
        region=c.region,
        director=director,
        address=address,
        employees=employees,
        world=world,
        user=user,
        company_id=spec.id,
        warnings=warnings,
    )
