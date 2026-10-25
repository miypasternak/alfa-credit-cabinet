"""Единый формат синтетического клиента.

Один и тот же формат используется в файлах сценариев (`synthetic/clients/*.yaml`, snake_case),
в API студии (camelCase) и при импорте/экспорте. Поля задаются понятными величинами
(«выручка 2,4 млн в месяц, рост 6%»), а помесячные обороты, реквизиты и имена строит генератор.
"""

import random
import re
from typing import Literal

from pydantic import EmailStr, Field, field_validator, model_validator

from app.domain.inn import is_valid_inn
from app.schemas.common import CamelModel


def new_seed() -> int:
    return random.randrange(1, 2**31)  # noqa: S311 — синтетика, не криптография


class LoanSpec(CamelModel):
    creditor: str = Field("ПАО «Банк Север»", min_length=2, max_length=120)
    type: str = Field("Кредит на пополнение оборотных средств", min_length=2, max_length=120)
    amount: int = Field(1_000_000, ge=0, le=10_000_000_000)
    outstanding: int = Field(600_000, ge=0, le=10_000_000_000)
    monthly_payment: int = Field(60_000, ge=0, le=200_000_000)
    max_overdue_days: int = Field(0, ge=0, le=3650, description="Максимальная просрочка по этому кредиту, дней")
    opened_months_ago: int = Field(12, ge=0, le=600)


class TurnoverExact(CamelModel):
    """Точные параметры ряда оборотов (используются встроенными персонами для воспроизводимости)."""

    base: float = Field(ge=0)
    growth: float = Field(ge=-0.5, le=0.5)
    months: int = Field(12, ge=1, le=36)
    seed: int = Field(ge=0)
    noise: float = Field(0.06, ge=0, le=0.5)


class AccountSpec(CamelModel):
    has_account: bool = Field(True, description="Есть ли расчётный счёт в банке (без счёта нет оборотов)")
    monthly_revenue: int = Field(
        1_500_000, ge=0, le=200_000_000, description="Средние поступления в месяц за последние полгода, ₽"
    )
    trend_pct: float = Field(0, ge=-80, le=200, description="Динамика поступлений: последние 3 мес. к предыдущим 3, %")
    volatility: Literal["low", "medium", "high"] = "low"
    balance: int | None = Field(None, ge=0, le=10_000_000_000)
    exact: TurnoverExact | None = None


class CompanySpec(CamelModel):
    legal_form: Literal["ООО", "ИП", "АО"] = "ООО"
    name: str | None = Field(
        None, max_length=200, description="Пусто — придумаем; иначе минимум 2 символа и хотя бы одна буква"
    )
    full_name: str | None = Field(None, max_length=300)
    okved: str = Field("56.10", pattern=r"^\d{2}\.\d{2}(\.\d{1,2})?$")
    okved_name: str | None = Field(None, max_length=300)
    region: str = Field("Москва", min_length=2, max_length=100)
    segment: Literal["micro", "small", "medium"] | None = None
    age_months: int = Field(36, ge=0, le=600, description="Сколько месяцев бизнесу (с даты регистрации)")
    employees: int | None = Field(None, ge=0, le=100_000)
    director: str | None = Field(None, max_length=200)
    address: str | None = Field(None, max_length=300)
    liquidating: bool = False
    inn: str | None = None
    ogrn: str | None = Field(None, pattern=r"^\d{13}$|^\d{15}$")

    @field_validator("name")
    @classmethod
    def _name(cls, v: str | None) -> str | None:
        v = (v or "").strip() or None
        if v is not None and (len(v) < 2 or not re.search(r"[A-Za-zА-Яа-яЁё]", v)):
            raise ValueError("Название: минимум 2 символа и хотя бы одна буква — или оставьте пустым")
        return v

    @field_validator("inn")
    @classmethod
    def _inn(cls, v: str | None) -> str | None:
        if v is not None and not is_valid_inn(v):
            raise ValueError("ИНН с неверной контрольной суммой")
        return v

    @model_validator(mode="after")
    def _inn_matches_form(self) -> "CompanySpec":
        if self.inn and (len(self.inn) == 12) != (self.legal_form == "ИП"):
            raise ValueError("ИНН ИП — 12 цифр, ИНН организации — 10")
        return self


class BkiSpec(CamelModel):
    loans: list[LoanSpec] = Field(default_factory=list, max_length=10)
    inquiries_90d: int = Field(
        0, ge=0, le=100, alias="inquiries90d", description="Запросов кредитной истории за 90 дней"
    )
    score: int | None = Field(None, ge=0, le=999, description="Скор бюро; пусто — рассчитаем")


class FnsSpec(CamelModel):
    tax_arrears: int = Field(0, ge=0, le=10_000_000_000)
    mass_address: bool = False
    disqualified_director: bool = False


class UserSpec(CamelModel):
    id: str | None = None
    email: EmailStr | None = None
    full_name: str | None = Field(None, max_length=200)
    position: str | None = Field(None, max_length=200)
    password: str | None = Field(None, min_length=4, max_length=64)


class ClientSpec(CamelModel):
    """Синтетический клиент: компания + её данные во «внешних системах» + пользователь кабинета."""

    id: str | None = Field(None, description="UUID компании (только у встроенных персон)")
    seed: int = Field(default_factory=new_seed, ge=0, le=2**31, description="Зерно: одинаковое — одинаковые данные")
    title: str | None = Field(None, max_length=200, description="Подпись сценария")
    company: CompanySpec = Field(default_factory=CompanySpec)
    account: AccountSpec = Field(default_factory=AccountSpec)
    bki: BkiSpec = Field(default_factory=BkiSpec)
    fns: FnsSpec = Field(default_factory=FnsSpec)
    document_revenue: int | None = Field(
        None, ge=0, le=10_000_000_000, description="Выручка, которую «распознает» OCR в документах"
    )
    user: UserSpec | None = Field(default_factory=UserSpec)


def slug_email(inn: str) -> str:
    return f"studio-{re.sub(r'\D', '', inn)[-6:]}@demo.ru"
