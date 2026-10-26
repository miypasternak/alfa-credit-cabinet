"""Синтетические данные внешних систем по ИНН. Источник — файлы сценариев synthetic/clients/*.yaml\n(те же персоны, что во фронтенд-моке). Клиенты, созданные в студии, хранятся отдельно — см. main.py."""

import random

from synthetic.loader import generated_files
from synthetic.turnover import date_months_ago as _date_months_ago
from synthetic.turnover import gen_turnover, months_ago, seeded  # noqa: F401 — реэкспорт для совместимости


def build() -> dict[str, dict]:
    """ИНН → данные во всех внешних системах для клиентов из файлов сценариев (synthetic/clients)."""
    return {g.inn: g.world for g in generated_files()}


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
