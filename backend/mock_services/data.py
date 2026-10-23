"""Синтетические данные внешних систем по ИНН — те же персоны, что во фронтенде
(frontend/src/mocks/data/personas.ts). Генератор оборотов — тот же LCG с тем же зерном."""

import math
import random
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


def _round(x: float) -> int:
    return math.floor(x + 0.5)


def gen_turnover(base: float, growth: float, months: int, seed: int, noise: float = 0.06) -> list[dict]:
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


def _date_months_ago(n: int) -> str:
    return months_ago(n).strftime("%Y-%m-%d")


def _loan(creditor, kind, amount, outstanding, payment, overdue, months_old):
    return {
        "creditor": creditor,
        "type": kind,
        "amount": amount,
        "outstanding": outstanding,
        "monthly_payment": payment,
        "max_overdue_days": overdue,
        "opened_at": _date_months_ago(months_old),
    }


def build() -> dict[str, dict]:
    """ИНН → данные во всех внешних системах."""
    companies = [
        dict(
            inn="771345678963",
            ogrn="321774600123456",
            short="ИП Смирнова А. С.",
            full="Индивидуальный предприниматель Смирнова Анна Сергеевна",
            director="Смирнова Анна Сергеевна",
            okved=("56.10", "Деятельность ресторанов и кафе"),
            address="г. Москва, ул. Покровка, д. 17",
            months_old=64,
            balance=386_400,
            turnover=(980_000, 0.014, 12, 11, 0.06),
            bki=dict(
                score=812,
                inquiries=0,
                overdue=0,
                loans=[_loan("АО «Альфа-Банк»", "Оборотный кредит", 800_000, 431_000, 74_200, 0, 5)],
            ),
            fns=dict(mass=False, arrears=0, employees=7, disq=False),
        ),
        dict(
            inn="7705123452",
            ogrn="1197746123450",
            short="ООО «Вектор Логистик»",
            full="Общество с ограниченной ответственностью «Вектор Логистик»",
            director="Ковалёв Дмитрий Андреевич",
            okved=("49.41", "Деятельность автомобильного грузового транспорта"),
            address="г. Москва, Варшавское ш., д. 125, стр. 1",
            months_old=86,
            balance=2_140_000,
            turnover=(4_500_000, 0, 12, 23, 0.08),
            bki=dict(
                score=701,
                inquiries=3,
                overdue=0,
                loans=[
                    _loan("ООО «Лизинг-Партнёр»", "Лизинг грузовиков", 24_000_000, 15_600_000, 910_000, 0, 22),
                    _loan(
                        "ПАО «Банк Север»",
                        "Кредит на пополнение оборотных средств",
                        9_000_000,
                        5_100_000,
                        640_000,
                        0,
                        14,
                    ),
                ],
            ),
            fns=dict(mass=False, arrears=0, employees=38, disq=False),
        ),
        dict(
            inn="5007112231",
            ogrn="1265000012345",
            short="ООО «Старт Маркет»",
            full="Общество с ограниченной ответственностью «Старт Маркет»",
            director="Белова Мария Игоревна",
            okved=("47.91", "Торговля розничная через интернет"),
            address="Московская обл., г. Дмитров, ул. Загорская, д. 5",
            months_old=5,
            balance=214_000,
            turnover=(560_000, 0.17, 5, 37, 0.06),
            bki=dict(score=0, inquiries=1, overdue=0, loans=[]),
            fns=dict(mass=False, arrears=0, employees=4, disq=False),
        ),
        dict(
            inn="5048129876",
            ogrn="1175048001234",
            short="ООО «Ромашка»",
            full="Общество с ограниченной ответственностью «Ромашка»",
            director="Петров Олег Викторович",
            okved=("10.71", "Производство хлеба и хлебобулочных изделий"),
            address="Московская обл., г. Чехов, ул. Полиграфистов, д. 1",
            months_old=101,
            balance=48_300,
            turnover=(2_150_000, -0.028, 12, 41, 0.06),
            bki=dict(
                score=402,
                inquiries=6,
                overdue=95,
                loans=[_loan("ПАО «Банк Север»", "Кредит на оборудование", 5_000_000, 3_900_000, 298_000, 95, 19)],
            ),
            fns=dict(mass=True, arrears=184_000, employees=12, disq=False),
        ),
        dict(
            inn="6623014563",
            ogrn="1166623001234",
            short="ООО «СтанкоПром»",
            full="Общество с ограниченной ответственностью «СтанкоПром»",
            director="Иванов Иван Петрович",
            okved=("25.62", "Обработка металлических изделий механическая"),
            address="Свердловская обл., г. Нижний Тагил, ул. Индустриальная, д. 30",
            months_old=122,
            balance=11_870_000,
            turnover=(8_900_000, 0.004, 12, 53, 0.07),
            bki=dict(
                score=768,
                inquiries=1,
                overdue=0,
                loans=[_loan("АО «Банк Урал»", "Инвестиционный кредит", 40_000_000, 21_300_000, 1_360_000, 0, 31)],
            ),
            fns=dict(mass=False, arrears=0, employees=96, disq=False),
        ),
        dict(
            inn="6623987650",
            ogrn="1206600012345",
            short="ООО «СтанкоПром Сервис»",
            full="Общество с ограниченной ответственностью «СтанкоПром Сервис»",
            director="Иванов Иван Петрович",
            okved=("33.12", "Ремонт машин и оборудования"),
            address="Свердловская обл., г. Нижний Тагил, ул. Индустриальная, д. 30, оф. 4",
            months_old=70,
            balance=1_204_000,
            turnover=(2_400_000, 0.012, 12, 59, 0.06),
            bki=dict(score=745, inquiries=0, overdue=0, loans=[]),
            fns=dict(mass=False, arrears=0, employees=14, disq=False),
        ),
        dict(
            inn="7812345675",
            ogrn="1157847012345",
            short="ООО «ГрадСтрой»",
            full="Общество с ограниченной ответственностью «ГрадСтрой»",
            director="Морозов Сергей Николаевич",
            okved=("41.20", "Строительство жилых и нежилых зданий"),
            address="г. Санкт-Петербург, Лиговский пр., д. 50",
            months_old=130,
            balance=6_420_000,
            turnover=(7_200_000, 0.01, 12, 61, 0.15),
            bki=dict(
                score=724,
                inquiries=2,
                overdue=12,
                loans=[_loan("ПАО «Невский банк»", "Кредитная линия", 15_000_000, 9_800_000, 820_000, 12, 26)],
            ),
            fns=dict(mass=False, arrears=0, employees=54, disq=False),
        ),
        dict(
            inn="502412345682",
            ogrn="318502400012345",
            short="ИП Кузнецов Р. А.",
            full="Индивидуальный предприниматель Кузнецов Роман Алексеевич",
            director="Кузнецов Роман Алексеевич",
            okved=("45.20", "Техническое обслуживание и ремонт автотранспортных средств"),
            address="Московская обл., г. Красногорск, ул. Ленина, д. 3",
            months_old=44,
            balance=92_000,
            turnover=(1_350_000, -0.01, 12, 67, 0.12),
            bki=dict(
                score=611,
                inquiries=4,
                overdue=24,
                loans=[_loan("АО «Быстрые деньги МФК»", "Микрозайм", 900_000, 610_000, 168_000, 24, 9)],
            ),
            fns=dict(mass=False, arrears=0, employees=5, disq=False),
        ),
    ]
    out = {}
    for c in companies:
        base, growth, months, seed, noise = c["turnover"]
        out[c["inn"]] = {
            "egrul": {
                "inn": c["inn"],
                "ogrn": c["ogrn"],
                "name_short": c["short"],
                "name_full": c["full"],
                "status": "ДЕЙСТВУЮЩЕЕ",
                "reg_date": _date_months_ago(c["months_old"]),
                "okved": {"code": c["okved"][0], "name": c["okved"][1]},
                "director": {"fio": c["director"]},
                "address": c["address"],
            },
            "bki": {
                "score": c["bki"]["score"],
                "inquiries_90d": c["bki"]["inquiries"],
                "max_overdue_days": c["bki"]["overdue"],
                "loans": c["bki"]["loans"],
            },
            "fns": {
                "mass_address": c["fns"]["mass"],
                "tax_arrears": c["fns"]["arrears"],
                "employees": c["fns"]["employees"],
                "disqualified_director": c["fns"]["disq"],
            },
            "core": {"balance": c["balance"], "turnover": gen_turnover(base, growth, months, seed, noise)},
            # выручка, которую «распознаёт» OCR из отчётности (только для молодого бизнеса — как во фронтенд-моке)
            "document_revenue": c.get("document_revenue"),
        }
    return out


def generated_egrul(inn: str) -> dict:
    """Детерминированная запись реестра для любого корректного ИНН, которого нет в демо-наборе."""
    rnd = random.Random(int(inn[-6:]))  # noqa: S311 — не криптография, синтетика
    names = ["Альтаир", "Северный ветер", "Техносфера", "Гранит", "Меридиан", "Лотос"]
    okveds = [
        ("46.90", "Торговля оптовая неспециализированная"),
        ("62.01", "Разработка компьютерного программного обеспечения"),
        ("43.21", "Производство электромонтажных работ"),
    ]
    is_ip = len(inn) == 12
    name = "ИП Новиков А. В." if is_ip else f"ООО «{rnd.choice(names)}»"
    code, okved_name = rnd.choice(okveds)
    return {
        "inn": inn,
        "ogrn": ("3" if is_ip else "1") + str(rnd.randrange(10**11, 10**14)).zfill(14 if is_ip else 12),
        "name_short": name,
        "name_full": name,
        "status": "ДЕЙСТВУЮЩЕЕ",
        "reg_date": _date_months_ago(18 + rnd.randrange(80)),
        "okved": {"code": code, "name": okved_name},
        "director": {"fio": "Новиков Алексей Владимирович"},
        "address": "г. Москва, ул. Тверская, д. 7",
    }
