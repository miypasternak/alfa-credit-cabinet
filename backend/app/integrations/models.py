"""Доменные модели данных из внешних систем (наш формат, не зависящий от формата поставщика)."""

from dataclasses import dataclass, field
from datetime import date
from typing import Literal

from app.domain.scoring import TurnoverPoint


@dataclass(frozen=True)
class Registry:
    inn: str
    ogrn: str
    name: str
    full_name: str
    legal_form: Literal["ООО", "ИП", "АО"]
    director: str
    okved: str
    okved_name: str
    address: str
    registered_at: date
    status: Literal["active", "liquidating"]


@dataclass(frozen=True)
class BkiLoan:
    creditor: str
    type: str
    amount: int
    outstanding: int
    monthly_payment: int
    max_overdue_days: int
    opened_at: date


@dataclass(frozen=True)
class BkiReport:
    score: int
    inquiries_90d: int
    max_overdue_days: int
    loans: list[BkiLoan] = field(default_factory=list)

    @property
    def monthly_payments(self) -> int:
        return sum(x.monthly_payment for x in self.loans)

    @property
    def has_microloans(self) -> bool:
        return any(x.type == "Микрозайм" for x in self.loans)


@dataclass(frozen=True)
class TransparentBusiness:
    mass_address: bool
    tax_arrears: int
    employees: int
    disqualified_director: bool


@dataclass(frozen=True)
class Account:
    balance: int
    turnover: list[TurnoverPoint]
