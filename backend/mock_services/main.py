"""Имитатор внешних систем: ЕГРЮЛ/ЕГРИП, бюро кредитных историй, ФНС «Прозрачный бизнес»,
автоматизированная банковская система (остаток и обороты по счёту).

Это отдельный сервис, чтобы интеграция сохраняла смысл: сеть, таймауты, отказы.
/_control позволяет сымитировать сбой (например, БКИ недоступно) для демонстрации отказоустойчивости.
"""

import asyncio
import json
import os
import random
import re
from pathlib import Path

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from mock_services.data import build, generated_egrul

app = FastAPI(title="Имитатор внешних систем", version="0.2.0")

# Клиенты, созданные в студии данных, хранятся в файле (том Docker) — переживают перезапуск.
STORE_PATH = Path(os.environ.get("SIM_STORE_PATH", "./data/sim/studio.json"))


def _load_store() -> dict[str, dict]:
    try:
        return json.loads(STORE_PATH.read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        return {}


def _save_store() -> None:
    STORE_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = STORE_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps(STUDIO, ensure_ascii=False), encoding="utf-8")
    tmp.replace(STORE_PATH)  # атомарная запись


STUDIO: dict[str, dict] = _load_store()
DATA: dict[str, dict] = {**build(), **STUDIO}


class Control(BaseModel):
    bki_down: bool = False
    failure_rate: float = 0.0  # доля случайных 503 на все запросы
    latency_ms: int = 0


control = Control()


async def _chaos(system: str) -> None:
    if control.latency_ms:
        await asyncio.sleep(control.latency_ms / 1000)
    if system == "bki" and control.bki_down:
        raise HTTPException(503, "БКИ временно недоступно")
    if control.failure_rate and random.random() < control.failure_rate:  # noqa: S311
        raise HTTPException(503, f"{system}: временная ошибка")


def _valid_inn(inn: str) -> None:
    if not re.fullmatch(r"\d{10}|\d{12}", inn):
        raise HTTPException(400, "Некорректный ИНН")


@app.get("/health")
async def health() -> dict:
    return {"status": "ok"}


@app.get("/egrul/{inn}")
async def egrul(inn: str) -> dict:
    _valid_inn(inn)
    await _chaos("egrul")
    return DATA[inn]["egrul"] if inn in DATA else generated_egrul(inn)


@app.get("/bki/{inn}")
async def bki(inn: str) -> dict:
    _valid_inn(inn)
    await _chaos("bki")
    return DATA[inn]["bki"] if inn in DATA else {"score": 0, "inquiries_90d": 0, "max_overdue_days": 0, "loans": []}


@app.get("/fns/transparent/{inn}")
async def transparent(inn: str) -> dict:
    _valid_inn(inn)
    await _chaos("fns")
    return (
        DATA[inn]["fns"]
        if inn in DATA
        else {"mass_address": False, "tax_arrears": 0, "employees": 0, "disqualified_director": False}
    )


@app.get("/core-banking/accounts/{inn}")
async def core_banking(inn: str) -> dict:
    _valid_inn(inn)
    await _chaos("core")
    if inn not in DATA or DATA[inn].get("core") is None:
        raise HTTPException(404, "Клиент не обслуживается в банке")
    return DATA[inn]["core"]


def _fmt(n: float) -> str:
    return f"{round(n):,}".replace(",", "\u00a0") + "\u00a0₽"


class OcrRequest(BaseModel):
    inn: str
    code: str
    file_name: str


@app.post("/ocr/recognize")
async def ocr(req: OcrRequest) -> dict:
    """Сервис распознавания документов: ключевые поля + выручка (если документ её содержит)."""
    _valid_inn(req.inn)
    await _chaos("ocr")
    d = DATA.get(req.inn)
    turnover = d["core"]["turnover"] if d and d.get("core") else []
    avg = sum(t["inflow"] for t in turnover[-6:]) / max(1, len(turnover[-6:])) if turnover else 0
    doc_rev = d.get("document_revenue") if d else None
    rev = doc_rev or avg
    match req.code:
        case "financial_statements":
            fields = {
                "Период": "с даты регистрации по последний квартал",
                "Выручка": _fmt(rev * 5),
                "Чистая прибыль": _fmt(rev * 5 * 0.09),
                "Кредиторская задолженность": _fmt(rev * 0.4),
            }
        case "bank_statement":
            fields = {
                "Банк": "ПАО «Пример Банк»",
                "Период": "6 месяцев",
                "Средние поступления в месяц": _fmt(rev - avg if rev - avg > 0 else rev * 0.3),
            }
        case "equipment_invoice":
            fields = {
                "Поставщик": "ООО «СтанкоИмпорт»",
                "Предмет": "Токарный обрабатывающий центр с ЧПУ",
                "Стоимость": _fmt(25_000_000),
            }
        case "lease_contract":
            fields = {"Арендодатель": "ООО «Бизнес-Парк»", "Срок аренды": "до 31.12.2028"}
        case _:
            raise HTTPException(400, "Неизвестный тип документа")
    revenue = doc_rev if req.code in ("financial_statements", "bank_statement") else None
    return {"fields": fields, "revenue_monthly": revenue, "confidence": 0.93}


class CreditRequest(BaseModel):
    amount: int
    reference: str  # идентификатор операции — повтор с тем же reference не зачисляет деньги второй раз


_credited: set[str] = set()


@app.post("/core-banking/accounts/{inn}/credit")
async def credit(inn: str, req: CreditRequest) -> dict:
    _valid_inn(inn)
    await _chaos("core")
    if inn not in DATA or DATA[inn].get("core") is None:
        raise HTTPException(404, "Клиент не обслуживается в банке")
    if req.reference not in _credited:
        _credited.add(req.reference)
        DATA[inn]["core"]["balance"] += req.amount
        if inn in STUDIO:
            _save_store()
    return {"balance": DATA[inn]["core"]["balance"], "reference": req.reference}


@app.post("/core-banking/accounts/{inn}", status_code=201)
async def open_account(inn: str) -> dict:
    """Открыть расчётный счёт (для зачисления кредита клиенту, у которого счёта в банке ещё нет). Идемпотентно."""
    _valid_inn(inn)
    await _chaos("core")
    if inn not in DATA:
        DATA[inn] = {
            "egrul": generated_egrul(inn),
            "bki": {"score": 0, "inquiries_90d": 0, "max_overdue_days": 0, "loans": []},
            "fns": {"mass_address": False, "tax_arrears": 0, "employees": 0, "disqualified_director": False},
            "core": None,
            "document_revenue": None,
        }
    if DATA[inn].get("core") is None:
        DATA[inn]["core"] = {"balance": 0, "turnover": []}
        if inn in STUDIO:
            _save_store()
    return DATA[inn]["core"]


@app.post("/_reset")
async def reset(studio: bool = False) -> dict:
    """Сброс демо-данных имитатора (остатки на счетах) и режима сбоев. studio=true — удалить и клиентов студии."""
    global DATA, control
    if studio:
        STUDIO.clear()
        _save_store()
    DATA = {**build(), **STUDIO}
    _credited.clear()
    control = Control()
    return {"status": "reset", "studio_clients": len(STUDIO)}


# ------------------------------------------------------------------ студия данных (только демо-стенд)


class WorldRecord(BaseModel):
    """Данные клиента во всех внешних системах — формат, который строит synthetic.generate."""

    egrul: dict
    bki: dict
    fns: dict
    core: dict | None = None
    document_revenue: int | None = None


@app.put("/_admin/clients/{inn}")
async def upsert_client(inn: str, rec: WorldRecord) -> dict:
    _valid_inn(inn)
    STUDIO[inn] = rec.model_dump()
    DATA[inn] = STUDIO[inn]
    _save_store()
    return {"inn": inn, "studio_clients": len(STUDIO)}


@app.delete("/_admin/clients/{inn}", status_code=204)
async def delete_client(inn: str) -> None:
    _valid_inn(inn)
    STUDIO.pop(inn, None)
    builtin = build()
    if inn in builtin:
        DATA[inn] = builtin[inn]
    else:
        DATA.pop(inn, None)
    _save_store()


@app.get("/_admin/clients")
async def list_clients() -> dict:
    return {"inns": sorted(STUDIO)}


@app.get("/_control")
async def get_control() -> Control:
    return control


@app.put("/_control")
async def set_control(c: Control) -> Control:
    global control
    control = c
    return control
