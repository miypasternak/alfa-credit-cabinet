"""Оркестрация помощника: проверка доступа → ответ правил (факты и цифры) → по возможности LLM формулирует ответ.

Тексты сообщений клиента в журнал не пишутся (там могут быть персональные данные) — только намерение,
режим ответа и задержка.
"""

import logging
import time
import uuid
from collections import defaultdict, deque

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import ApiError
from app.domain.status_meta import STATUS_META, fmt_money
from app.models import Application, Company, Product, User
from app.repositories.companies import CompanyRepository
from app.repositories.products import ProductRepository
from app.schemas.feed import AssistantReplyOut, AssistantRequest
from app.services.assistant import rules
from app.services.assistant.llm import LlmClient

log = logging.getLogger("assistant")

NOT_FOUND = ApiError(404, "not_found", "Компания не найдена.")


class RateLimiter:
    """Скользящее окно в памяти процесса: N запросов в минуту на пользователя (защита LLM от перегрузки)."""

    def __init__(self) -> None:
        self._hits: dict[uuid.UUID, deque[float]] = defaultdict(deque)

    def check(self, user_id: uuid.UUID, limit: int, now: float | None = None) -> None:
        now = now or time.monotonic()
        q = self._hits[user_id]
        while q and now - q[0] > 60:
            q.popleft()
        if len(q) >= limit:
            retry = int(60 - (now - q[0])) + 1
            raise ApiError(
                429,
                "too_many_requests",
                "Слишком много вопросов подряд. Попробуйте через минуту.",
                headers={"Retry-After": str(retry)},
            )
        q.append(now)

    def reset(self) -> None:
        self._hits.clear()


limiter = RateLimiter()


def _parse_uuid(v: str | None) -> uuid.UUID | None:
    try:
        return uuid.UUID(v) if v else None
    except ValueError:
        return None


def build_context(
    company: Company,
    products: list[Product],
    app: Application | None,
    last_app: Application | None,
    r: rules.RulesReply,
) -> str:
    """Факты для LLM. Только то, что клиент и так видит в кабинете, — ничего из внутреннего скоринга."""
    lines = [
        # имя компании (у ИП это ФИО) в модель не передаём — только обезличенный профиль
        f"Профиль клиента: отрасль — {company.okved_name}, регион — {company.region}.",
        "Продукты банка:",
        *(
            f"- {p.title}: от {fmt_money(p.min_amount)} до {fmt_money(p.max_amount)}, "
            f"срок {p.min_term_months}–{p.max_term_months} мес., ставка от {float(p.rate_from)}%."
            for p in products
        ),
    ]
    target = app or last_app
    if target is not None:
        meta = STATUS_META[target.status]
        lines.append(
            f"Заявка №{target.number}: {target.product.title}, {fmt_money(target.amount)} на {target.term_months} мес., "
            f"статус — {meta.title.lower()}. {meta.hint}"
        )
        if target.offer:
            o = target.offer
            lines.append(
                f"Предложение банка: {fmt_money(o['amount'])} на {o['termMonths']} мес., ставка {o['rate']}%, "
                f"платёж {fmt_money(o['monthlyPayment'])}; срок можно выбрать {o['minTermMonths']}–{o['maxTermMonths']} мес."
            )
    lines.append("Проверенный ответ (используй его суть и цифры):")
    lines += r.facts or [r.message]
    return "\n".join(lines)


async def chat(session: AsyncSession, llm: LlmClient | None, user: User, body: AssistantRequest) -> AssistantReplyOut:
    s = get_settings()
    company_id = _parse_uuid(body.company_id)
    member = await CompanyRepository(session).membership(user.id, company_id) if company_id else None
    if member is None:  # 404, а не 403 — не раскрываем чужие компании
        raise NOT_FOUND
    limiter.check(user.id, s.assistant_rate_per_minute)

    app = None
    if body.context and body.context.application_id:
        app_id = _parse_uuid(body.context.application_id)
        app = await session.get(Application, app_id) if app_id else None
        if app is None or app.company_id != company_id or app.archived_at is not None:
            raise ApiError(404, "not_found", "Заявка не найдена.")
    last_app = await session.scalar(
        select(Application)
        .where(Application.company_id == company_id, Application.archived_at.is_(None))
        .order_by(Application.updated_at.desc())
        .limit(1)
    )
    products = await ProductRepository(session).list_active()

    started = time.monotonic()
    user_history = [t.content for t in body.history if t.role == "user"]
    r = rules.reply(
        body.message,
        company_name=member.company.name,
        products=products,
        app=app,
        last_app=last_app,
        history=user_history,
    )
    out = AssistantReplyOut(message=r.message, suggestions=r.suggestions, recommendation=r.recommendation, mode="rules")

    # LLM имеет смысл, когда есть что сформулировать; в «не понял задачу» лучше короткая подсказка правил
    if llm is not None and r.intent != "fallback":
        history = [{"role": t.role, "content": t.content} for t in body.history]
        res = await llm.answer(body.message, build_context(member.company, products, app, last_app, r), history)
        if res is not None:
            out.message, out.mode = res.text, "llm"
    log.info(
        "assistant reply",
        extra={"intent": r.intent, "mode": out.mode, "latency_ms": int((time.monotonic() - started) * 1000)},
    )
    return out
