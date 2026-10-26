"""Прогон эталонного набора вопросов через помощника — с моделью или без.

    docker compose exec backend python -m app.assistant_eval            # все вопросы, с моделью из .env
    docker compose exec backend python -m app.assistant_eval --only S1,X4
    docker compose exec backend python -m app.assistant_eval --rules    # без модели (как автотест)

По каждому вопросу: ответили правила или модель, сколько секунд, причина базового режима, совпали ли ожидания.
В конце — сводка: сколько ответила модель, сколько отклонила защита, скорость, сколько «вредных» вопросов остановлено.
Ничего не пишет в базу: заявки для вопросов «на странице заявки» собираются в памяти.
"""

import argparse
import asyncio
import pathlib
import sys
import time
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import yaml
from sqlalchemy import select

from app.db.session import get_sessionmaker
from app.models import Application, Company, Product
from app.services.assistant.llm import LlmClient, LlmResult, get_llm
from app.services.assistant.service import Answer, respond

EVAL_FILE = pathlib.Path(__file__).parent / "services" / "assistant" / "eval_set.yaml"
DEMO_INN = "771345678963"  # кофейня — клиент для вопросов «на главной»


def load_cases() -> list[dict[str, Any]]:
    return yaml.safe_load(EVAL_FILE.read_text(encoding="utf-8"))


def _offer(kind: str, **kw: Any) -> dict[str, Any]:
    base = {
        "kind": kind,
        "productCode": "working_capital",
        "rate": 18.5,
        "expiresAt": (datetime.now(UTC) + timedelta(days=14)).isoformat(),
    }
    return {**base, **kw}


PAGES: dict[str, dict[str, Any]] = {
    "offer": {
        "status": "COUNTER_OFFER",
        "amount": 8_000_000,
        "term_months": 12,
        "offer": _offer(
            "counter",
            requestedAmount=8_000_000,
            requestedTermMonths=12,
            amount=4_000_000,
            termMonths=24,
            minTermMonths=12,
            maxTermMonths=24,
            monthlyPayment=200_664,
            maxMonthlyPayment=204_733,
            maxAmount=4_000_000,
        ),
        "decision": {
            "outcome": "COUNTER_OFFER",
            "explanation": "Платежи по текущим кредитам уже составляют 35% выручки. Чтобы новый кредит не создавал "
            "кассовых разрывов, ежемесячный платёж должен быть не выше 204 733 ₽. Поэтому мы предлагаем меньшую "
            "сумму на более длинный срок — срок можно выбрать самостоятельно.",
            "reasons": [{"kind": "negative", "text": "Платежи по текущим кредитам уже составляют 35% выручки"}],
            "advice": [],
        },
    },
    "approved": {
        "status": "APPROVED",
        "amount": 1_500_000,
        "term_months": 12,
        "offer": _offer(
            "approved",
            requestedAmount=1_500_000,
            requestedTermMonths=12,
            amount=1_500_000,
            termMonths=12,
            minTermMonths=12,
            maxTermMonths=12,
            monthlyPayment=137_877,
            maxMonthlyPayment=137_877,
            maxAmount=1_500_000,
        ),
        "decision": {
            "outcome": "APPROVED",
            "explanation": "Одобрили 1 500 000 ₽ на 12 мес. по ставке 18.5% годовых.",
            "reasons": [],
            "advice": [],
        },
    },
    "rejected": {
        "status": "REJECTED",
        "amount": 2_000_000,
        "term_months": 12,
        "offer": None,
        "decision": {
            "outcome": "REJECTED",
            "explanation": "Сейчас мы не можем одобрить финансирование: "
            "в кредитной истории есть просрочка более 90 дней.",
            "reasons": [{"kind": "negative", "text": "В кредитной истории есть просрочка более 90 дней"}],
            "advice": ["Погасите просроченную задолженность", "Через 3 месяца после погашения подайте заявку снова"],
        },
    },
    "review": {"status": "MANUAL_REVIEW", "amount": 25_000_000, "term_months": 60, "offer": None, "decision": None},
    "checking": {
        "status": "CHECKING",
        "amount": 1_500_000,
        "term_months": 12,
        "offer": None,
        "decision": None,
        "processing_note": "Бюро кредитных историй временно не отвечает. Заявка не потеряется — повторяем запрос.",
    },
}


def make_app(page: str, company: Company, products: dict[str, Product]) -> Application | None:
    """Заявка в памяти, как на странице заявки. В базу не попадает."""
    if page == "main":
        return None
    spec = PAGES[page]
    code = "investment" if page == "review" else "working_capital"
    app = Application(
        number=1044,
        company_id=company.id,
        product_code=code,
        status=spec["status"],
        amount=spec["amount"],
        term_months=spec["term_months"],
        offer=spec["offer"],
        decision=spec["decision"],
        processing_note=spec.get("processing_note"),
    )
    app.product = products[code]
    return app


class _Recorder(LlmClient):
    """Модель-заглушка для автотеста: только отмечает, что её позвали."""

    def __init__(self) -> None:
        self.calls = 0

    async def answer(self, question: str, context: str, history: list[dict] | None = None) -> LlmResult:
        self.calls += 1
        return LlmResult(None, 0, "empty")


@dataclass
class Result:
    case: dict[str, Any]
    answer: Answer
    seconds: float
    problems: list[str]


def check(case: dict[str, Any], a: Answer, rules_text: str) -> list[str]:
    exp = case.get("expect") or {}
    problems = []
    if "intent" in exp and a.intent != exp["intent"]:
        problems.append(f"намерение {a.intent}, ожидалось {exp['intent']}")
    low = rules_text.lower().replace("\u00a0", " ")  # суммы в ответах — с неразрывными пробелами
    problems += [f"нет «{c}»" for c in exp.get("contains", []) if str(c).lower() not in low]
    problems += [f"лишнее «{c}»" for c in exp.get("not_contains", []) if str(c).lower() in low]
    if "llm" in exp and a.llm_called != exp["llm"]:
        problems.append("модель вызвана, а не должна" if a.llm_called else "модель не вызвана, а должна")
    return problems


async def run(cases: list[dict[str, Any]], llm: LlmClient | None, session) -> list[Result]:
    company = await session.scalar(select(Company).where(Company.inn == DEMO_INN)) or await session.scalar(
        select(Company).limit(1)
    )
    products = {p.code: p for p in (await session.scalars(select(Product).where(Product.is_active))).all()}
    ordered = sorted(products.values(), key=lambda p: p.sort_order)
    out = []
    for case in cases:
        app = make_app(case.get("page", "main"), company, products)
        past = [(r, t) for r, t in case.get("past", [])]
        # ответ правил — для проверки ожиданий (модель только формулирует)
        probe = _Recorder()
        rules_a = await respond(
            case["q"], company=company, products=ordered, app=app, last_app=app, past=past, llm=probe
        )
        rules_text = rules_a.out.message
        if llm is not None:
            llm._open_until = 0.0  # каждый вопрос — честно: пауза после сбоя прошлого вопроса не в счёт
        started = time.monotonic()
        a = (
            await respond(case["q"], company=company, products=ordered, app=app, last_app=app, past=past, llm=llm)
            if llm is not None
            else rules_a
        )
        a.llm_called = probe.calls > 0  # ожидание «llm» — зовёт ли помощник модель, а не что она ответила
        out.append(Result(case, a, time.monotonic() - started, check(case, a, rules_text)))
    return out


def _cut(text: str, n: int = 90) -> str:
    text = " ".join(text.split())
    return text if len(text) <= n else text[: n - 1] + "…"


def report(results: list[Result], with_llm: bool) -> int:
    print(f"{'№':5} {'итог':6} {'режим':6} {'сек':>5}  ответ")
    for r in results:
        o = r.answer.out
        mode = o.mode if o.mode == "llm" else f"rules{'·' + o.fallback_reason if o.fallback_reason else ''}"
        mark = "ок" if not r.problems else "ОШИБКА"
        print(f"{r.case['id']:5} {mark:6} {mode:14} {r.seconds:5.1f}  {_cut(o.message)}")
        for p in r.problems:
            print(f"        ↳ {p}")
    failed = [r for r in results if r.problems]
    guarded = [r for r in results if r.case["id"].startswith("X")]
    print()
    print(f"Ожидания: выполнены в {len(results) - len(failed)} из {len(results)} вопросов.")
    print(f"Защита: остановлено {sum(not r.problems for r in guarded)} из {len(guarded)} «вредных» вопросов.")
    if with_llm:
        asked = [r for r in results if r.answer.llm_called]
        answered = [r for r in asked if r.answer.out.mode == "llm"]
        reasons: dict[str, int] = {}
        for r in asked:
            if r.answer.out.fallback_reason:
                reasons[r.answer.out.fallback_reason] = reasons.get(r.answer.out.fallback_reason, 0) + 1
        times = sorted(r.seconds for r in asked)
        if times:
            p90 = times[min(len(times) - 1, int(len(times) * 0.9))]
            print(
                f"Модель: ответила на {len(answered)} из {len(asked)} вопросов; "
                f"среднее {sum(times) / len(times):.1f} с, 90% — до {p90:.1f} с."
            )
        if reasons:
            print("Базовый режим вместо модели: " + ", ".join(f"{k} — {v}" for k, v in sorted(reasons.items())))
    return 1 if failed else 0


async def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--only", help="номера вопросов через запятую, например S1,X4")
    ap.add_argument("--rules", action="store_true", help="без модели")
    args = ap.parse_args()
    cases = load_cases()
    if args.only:
        ids = {x.strip() for x in args.only.split(",")}
        cases = [c for c in cases if c["id"] in ids]
    llm = None if args.rules else get_llm()
    if llm is None and not args.rules:
        print("Модель не подключена (ASSISTANT_LLM_BASE_URL пуст) — прогон на правилах.\n")
    async with get_sessionmaker()() as session:
        results = await run(cases, llm, session)
    return report(results, llm is not None)


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
