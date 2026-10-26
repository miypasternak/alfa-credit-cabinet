"""Оркестрация помощника: проверка доступа → ответ правил (факты и цифры) → по возможности LLM формулирует ответ.

Тексты сообщений клиента в журнал не пишутся (там могут быть персональные данные) — только намерение,
режим ответа и задержка.
"""

import logging
import time
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta, timezone

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import ApiError
from app.db.session import get_sessionmaker
from app.domain.status_meta import STATUS_META, fmt_money
from app.models import Application, AssistantMessage, Company, Product, RateCounter, User
from app.repositories.companies import CompanyRepository
from app.repositories.products import ProductRepository
from app.schemas.feed import (
    AssistantCheckOut,
    AssistantHistoryOut,
    AssistantMessageOut,
    AssistantReplyOut,
    AssistantRequest,
    AssistantStatusOut,
)
from app.services.assistant import guard, rules
from app.services.assistant.llm import LlmClient
from app.services.events import aware, now_utc

log = logging.getLogger("assistant")

NOT_FOUND = ApiError(404, "not_found", "Компания не найдена.")


MSK = timezone(timedelta(hours=3))  # сутки лимита — по московскому времени, как у клиента в кабинете
TOO_FAST = "Слишком много вопросов подряд. Попробуйте через минуту."
TOO_MANY_TODAY = "На сегодня вопросов помощнику слишком много. Продолжим завтра — или напишите в чат банка."


class RateLimiter:
    """Лимиты помощника в базе: N вопросов в минуту и M в сутки на пользователя (защита модели от перегрузки).

    Окна фиксированные (календарная минута и сутки по Москве); счётчик увеличивается одной командой
    INSERT … ON CONFLICT DO UPDATE … RETURNING, поэтому лимит общий для всех процессов API и не теряется
    при перезапуске. Отдельная короткая транзакция — отказ по лимиту не зависит от судьбы запроса.
    """

    async def _hit(self, key: str, window: datetime) -> int:
        async with get_sessionmaker()() as session:
            dialect = session.bind.dialect.name
            insert = pg_insert if dialect == "postgresql" else sqlite_insert
            stmt = insert(RateCounter).values(key=key, window_start=window, count=1)
            stmt = stmt.on_conflict_do_update(
                index_elements=["key", "window_start"], set_={"count": RateCounter.count + 1}
            ).returning(RateCounter.count)
            n = (await session.execute(stmt)).scalar_one()
            if n == 1:  # новое окно — заодно убираем старые окна этого ключа
                await session.execute(
                    delete(RateCounter).where(RateCounter.key == key, RateCounter.window_start < window)
                )
            await session.commit()
            return n

    async def check(self, user_id: uuid.UUID, limit: int, now: datetime | None = None) -> None:
        now = now or datetime.now(UTC)
        window = now.replace(second=0, microsecond=0)
        if await self._hit(f"assistant:min:{user_id}", window) > limit:
            retry = 60 - now.second
            raise ApiError(429, "too_many_requests", TOO_FAST, headers={"Retry-After": str(retry)})

    async def check_day(self, user_id: uuid.UUID, limit: int, now: datetime | None = None) -> None:
        local = (now or datetime.now(UTC)).astimezone(MSK)
        window = local.replace(hour=0, minute=0, second=0, microsecond=0)
        if await self._hit(f"assistant:day:{user_id}", window) > limit:
            raise ApiError(429, "too_many_requests", TOO_MANY_TODAY)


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
    ]
    target = app or last_app
    # Чем короче запрос, тем быстрее ответ на CPU: подробно — только продукт, о котором речь,
    # остальные — одной строкой (названия и ставки «от»), чтобы модель могла сравнить.
    focus = {r.recommendation.product_code} if r.recommendation else set()
    if target is not None:
        focus.add(target.product_code)
    for p in products:
        if p.code in focus:
            lines.append(
                f"Продукт «{p.title}»: от {fmt_money(p.min_amount)} до {fmt_money(p.max_amount)}, "
                f"срок {p.min_term_months}–{p.max_term_months} мес., ставка от {float(p.rate_from)}%."
            )
    lines.append("Все продукты (ставка от): " + "; ".join(f"{p.title} — {float(p.rate_from)}%" for p in products) + ".")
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
    if r.intent == "fallback":
        # Готового ответа у правил нет — модель отвечает сама по полному каталогу и общим условиям
        lines.append("Продукты банка подробно:")
        lines += [f"- {rules.product_definition(p)}" for p in products]
        lines.append(f"Документы: {rules.DOCS_TEXT}")
        lines.append(f"Требования: {rules.REQUIREMENTS_TEXT}")
        lines.append(
            "Готового ответа нет: ответь по этим фактам. Если вопрос неясен — задай один уточняющий вопрос "
            "(на что нужны деньги, сколько, на какой срок). Если вопрос не про финансирование бизнеса — вежливо откажи."
        )
        return "\n".join(lines)
    lines.append("Проверенный ответ (используй его суть и цифры):")
    lines += r.facts or [r.message]
    return "\n".join(lines)


# Что модели отвечать не нужно: вежливые фразы и всё, что остановила проверка вопроса
NO_LLM_INTENTS = {"smalltalk", "guard_gibberish", "guard_injection", "guard_abuse", "guard_offtopic"}


@dataclass
class Answer:
    out: AssistantReplyOut
    intent: str
    llm_called: bool = False


async def respond(
    message: str,
    *,
    company: Company,
    products: list[Product],
    app: Application | None,
    last_app: Application | None,
    past: list[tuple[str, str]],
    llm: LlmClient | None,
) -> Answer:
    """Ядро помощника без базы и доступа: проверка вопроса → правила (факты) → модель → проверка ответа.
    past — прошлые реплики [(role, text)], старые сначала. Используется чатом и прогоном эталонного набора."""
    chk = guard.check_input(message)
    q = chk.text  # с замаскированными номерами карт и документов
    last_reply = next((t for role, t in reversed(past) if role == "assistant"), None)
    if chk.kind:
        r = rules.guard_reply(chk.kind, app)
    else:
        r = rules.reply(
            q,
            company_name=company.name,
            products=products,
            app=app,
            last_app=last_app,
            history=[t for role, t in past if role == "user"],
            last_reply=last_reply,
        )
    out = AssistantReplyOut(message=r.message, suggestions=r.suggestions, recommendation=r.recommendation, mode="rules")
    called = False
    if llm is not None and r.intent not in NO_LLM_INTENTS:
        called = True
        history = [{"role": role, "content": t} for role, t in past]
        res = await llm.answer(q, build_context(company, products, app, last_app, r), history)
        if res.text:
            out.message, out.mode = res.text, "llm"
        else:
            out.fallback_reason = res.reason
    if chk.pii:
        out.message = rules.PII_NOTE + out.message
    return Answer(out, r.intent, called)


async def chat(session: AsyncSession, llm: LlmClient | None, user: User, body: AssistantRequest) -> AssistantReplyOut:
    s = get_settings()
    company_id = _parse_uuid(body.company_id)
    member = await CompanyRepository(session).membership(user.id, company_id) if company_id else None
    if member is None:  # 404, а не 403 — не раскрываем чужие компании
        raise NOT_FOUND
    await limiter.check(user.id, s.assistant_rate_per_minute)
    await limiter.check_day(user.id, s.assistant_rate_per_day)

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
    # История диалога — из сохранённой переписки, а не из запроса: подделать «прошлые ответы помощника» нельзя
    past = await _recent(session, user.id, member.company_id, HISTORY_FOR_REPLY)
    masked = guard.mask_pii(body.message)[0]
    repeat = _repeat_of(past, masked)
    if repeat is not None:  # тот же вопрос подряд — тот же ответ, модель лишний раз не вызываем
        out, intent = repeat, "repeat"
    else:
        a = await respond(
            body.message,
            company=member.company,
            products=products,
            app=app,
            last_app=last_app,
            past=[(m.role, m.content) for m in past],
            llm=llm,
        )
        out, intent = a.out, a.intent

    await _save(session, user.id, member.company_id, masked, out, app.id if app else None)
    out.question = masked  # клиент сразу показывает свой вопрос со скрытыми номерами
    log.info(
        "assistant reply",
        extra={
            "intent": intent,
            "mode": out.mode,
            "fallback_reason": out.fallback_reason,
            "latency_ms": int((time.monotonic() - started) * 1000),
        },
    )
    return out


def _repeat_of(past: list[AssistantMessage], question: str) -> AssistantReplyOut | None:
    if len(past) < 2 or past[-1].role != "assistant" or past[-2].role != "user":
        return None
    if past[-2].content.strip().lower() != question.strip().lower():
        return None
    if aware(past[-1].created_at) < now_utc() - timedelta(minutes=10):
        return None
    m = past[-1]
    return AssistantReplyOut(
        message=m.content,
        suggestions=m.suggestions or [],
        recommendation=m.recommendation,
        mode=m.mode or "rules",
        fallback_reason=m.fallback_reason,
    )


# ------------------------------------------------------------------ переписка

HISTORY_FOR_REPLY = 8  # последних сообщений для уточнений («А если на 2 года?») и модели (она берёт 4)


def _owner(user_id: uuid.UUID, company_id: uuid.UUID):
    return (AssistantMessage.user_id == user_id) & (AssistantMessage.company_id == company_id)


def _cutoff() -> datetime:
    return now_utc() - timedelta(days=get_settings().assistant_history_days)


async def _recent(session: AsyncSession, user_id: uuid.UUID, company_id: uuid.UUID, n: int) -> list[AssistantMessage]:
    rows = await session.scalars(
        select(AssistantMessage)
        .where(_owner(user_id, company_id), AssistantMessage.created_at >= _cutoff())
        .order_by(AssistantMessage.created_at.desc())
        .limit(n)
    )
    return list(reversed(rows.all()))


async def _save(
    session: AsyncSession,
    user_id: uuid.UUID,
    company_id: uuid.UUID,
    question: str,
    out: AssistantReplyOut,
    application_id: uuid.UUID | None,
) -> None:
    s = get_settings()
    now = now_utc()
    out.created_at = now
    session.add_all(
        [
            AssistantMessage(
                user_id=user_id,
                company_id=company_id,
                role="user",
                content=question,
                application_id=application_id,
                created_at=now - timedelta(microseconds=1),  # вопрос строго раньше ответа
            ),
            AssistantMessage(
                user_id=user_id,
                company_id=company_id,
                role="assistant",
                content=out.message,
                mode=out.mode,
                fallback_reason=out.fallback_reason,
                recommendation=out.recommendation.model_dump(mode="json") if out.recommendation else None,
                suggestions=out.suggestions or None,
                application_id=application_id,
                created_at=now,
            ),
        ]
    )
    await session.flush()
    # не больше N сообщений на переписку и ничего старше срока хранения
    keep = (
        select(AssistantMessage.id)
        .where(_owner(user_id, company_id))
        .order_by(AssistantMessage.created_at.desc())
        .limit(s.assistant_history_limit)
    )
    no_sync = {"synchronize_session": False}  # объекты этой сессии больше не нужны — не сверяем их в памяти
    await session.execute(
        delete(AssistantMessage).where(_owner(user_id, company_id), AssistantMessage.id.not_in(keep)),
        execution_options=no_sync,
    )
    await session.execute(
        delete(AssistantMessage).where(AssistantMessage.created_at < _cutoff()), execution_options=no_sync
    )
    await session.commit()


async def _member(session: AsyncSession, user: User, company_id: str):
    cid = _parse_uuid(company_id)
    member = await CompanyRepository(session).membership(user.id, cid) if cid else None
    if member is None:
        raise NOT_FOUND
    return member


async def history(session: AsyncSession, user: User, company_id: str) -> AssistantHistoryOut:
    member = await _member(session, user, company_id)
    msgs = await _recent(session, user.id, member.company_id, get_settings().assistant_history_limit)
    last_ai = next((m for m in reversed(msgs) if m.role == "assistant"), None)
    return AssistantHistoryOut(
        messages=[
            AssistantMessageOut(
                id=m.id,
                role=m.role,
                text=m.content,
                mode=m.mode,
                fallback_reason=m.fallback_reason,
                recommendation=m.recommendation,
                created_at=aware(m.created_at),
            )
            for m in msgs
        ],
        suggestions=(last_ai.suggestions or []) if last_ai else [],
    )


async def clear(session: AsyncSession, user: User, company_id: str) -> None:
    member = await _member(session, user, company_id)
    await session.execute(delete(AssistantMessage).where(_owner(user.id, member.company_id)))
    await session.commit()


REASON_TEXT = {
    "timeout": "модель не успела ответить за {timeout} с — {advice}",
    "unavailable": "сервер модели недоступен — проверьте, что Ollama запущен и модель скачана",
    "empty": "модель вернула пустой ответ",
}


def _sec(ms: int) -> str:
    return f"{ms / 1000:.1f} с".replace(".", ",")


def status(llm: LlmClient | None) -> AssistantStatusOut:
    s = get_settings()
    if llm is None:
        return AssistantStatusOut(enabled=False)
    base = s.assistant_llm_base_url
    where = (
        "docker"
        if "//ollama:" in base
        else "host"
        if "host.docker.internal" in base or "localhost" in base
        else "custom"
    )
    st = llm.stats
    last = None
    if st.at is not None:
        last = {
            "at": datetime.fromtimestamp(st.at, UTC),
            "ok": bool(st.ok),
            "latency_ms": st.latency_ms or 0,
            "reason": st.reason,
        }
    return AssistantStatusOut(
        enabled=True,
        model=llm.model,
        where=where,
        timeout_s=s.assistant_llm_timeout_s,
        cooldown_s=llm.cooldown_left_s,
        last_call=last,
    )


async def check(llm: LlmClient | None, user: User) -> AssistantCheckOut:
    s = get_settings()
    await limiter.check(user.id, s.assistant_rate_per_minute)
    if llm is None:
        return AssistantCheckOut(
            ok=False, latency_ms=0, reason="disabled", message="ИИ не подключён — помощник работает на правилах."
        )
    res = await llm.ping()
    if res.reason is None:
        return AssistantCheckOut(
            ok=True,
            latency_ms=res.latency_ms,
            message=f"Модель {llm.model} отвечает: {_sec(res.latency_ms)}.",
        )
    light = any(x in llm.model for x in ("0.5b", "1.5b", "1b"))
    advice = (
        "это уже лёгкая модель: нужен компьютер побыстрее или видеокарта, либо больше ASSISTANT_LLM_TIMEOUT_S в .env"
        if light
        else "на этом компьютере возьмите модель полегче (ASSISTANT_LLM_MODEL=qwen2.5:1.5b) или видеокарту"
    )
    text = REASON_TEXT.get(res.reason, res.reason).format(timeout=int(s.assistant_llm_timeout_s), advice=advice)
    return AssistantCheckOut(ok=False, latency_ms=res.latency_ms, reason=res.reason, message=f"Не получилось: {text}.")
