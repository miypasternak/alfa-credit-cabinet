"""Персональная лента (порт frontend/src/mocks/feed.ts).

Ранжирование — прозрачная формула по профилю клиента:
    score = 3·ОКВЭД + 2·сегмент + 2,5·продукт (заявки/кредиты) или 1,5·цель + 1·регион + свежесть
События по заявкам и персональные подсказки всегда наверху. У каждой карточки — «Почему вы это видите».
Подсказки по оборотам и налогам берутся из внешних систем; если они недоступны, лента всё равно
открывается — просто без этих подсказок.
"""

import logging
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.domain.cashflow import forecast_cash
from app.domain.scoring import avg_inflow, trend_pct
from app.domain.status_meta import STATUS_META, day_month, fmt_money
from app.integrations.client import IntegrationError, SourcesClient
from app.models import Application, Company, FeedHidden, FeedNews, Loan, Product, User
from app.repositories.companies import CompanyRepository
from app.schemas.feed import FeedItemOut, FeedLink, NewsIn, NewsOut, NewsPatch
from app.services.events import aware
from app.services.loans import loan_out

log = logging.getLogger(__name__)

SEGMENT_LABEL = {"micro": "микробизнеса", "small": "малого бизнеса", "medium": "среднего бизнеса"}


def is_hideable(item_id: str) -> bool:
    """События по заявкам и напоминание о платеже клиент скрыть не может."""
    return not (item_id.startswith("ev-") or item_id.startswith("tip-pay-"))


def _item(**kw) -> FeedItemOut:
    link = kw.pop("link", None)
    return FeedItemOut(link=FeedLink(**link) if link else None, hideable=is_hideable(kw["id"]), **kw)


def _app_items(apps: list[Application], now: datetime) -> list[FeedItemOut]:
    items = []
    for a in apps:
        meta = STATUS_META[a.status]
        updated = aware(a.updated_at)
        base = {"kind": "event", "category": "Заявка", "published_at": updated}
        title = f"Заявка №{a.number}: {meta.label.lower()}"
        if meta.needs_client_action and a.status != "DRAFT":
            items.append(
                _item(
                    id=f"ev-{a.id}-{a.status}",
                    score=100,
                    title=title,
                    body=meta.hint,
                    reason="Ваша заявка ждёт действия",
                    link={"label": meta.action_label or "Открыть", "to": f"/app/applications/{a.id}"},
                    **base,
                )
            )
        elif meta.is_processing:
            items.append(
                _item(
                    id=f"ev-{a.id}-{a.status}",
                    score=90,
                    title=title,
                    body=meta.hint,
                    reason="Статус вашей заявки",
                    link={"label": "Открыть заявку", "to": f"/app/applications/{a.id}"},
                    **base,
                )
            )
        elif a.status == "ISSUED" and now - updated < timedelta(days=3) and a.loan is not None:
            items.append(
                _item(
                    id=f"ev-{a.id}-issued",
                    score=85,
                    title=f"Кредит по заявке №{a.number} выдан",
                    body="Деньги на расчётном счёте. График платежей — в разделе «Кредиты».",
                    reason="Событие по вашему кредиту",
                    link={"label": "График платежей", "to": f"/app/loans/{a.loan.id}"},
                    **base,
                )
            )
    return items


async def _source_tips(
    sources: SourcesClient, company: Company, apps: list[Application], now: datetime
) -> list[FeedItemOut]:
    items: list[FeedItemOut] = []
    try:
        account = await sources.account(company.inn)
        transparent = await sources.transparent(company.inn)
    except IntegrationError as e:  # лента не должна падать из-за внешней системы
        log.warning("feed: sources unavailable, tips skipped", extra={"source": e.system})
        return items
    turnover = account.turnover if account else []
    tr = trend_pct(turnover)
    has_line = any(a.product_code == "credit_line" and not STATUS_META[a.status].is_final for a in apps)
    if tr > 5 and not has_line and len(turnover) >= 6:
        items.append(
            _item(
                id=f"tip-line-{company.id}",
                kind="tip",
                category="Для вас",
                score=75,
                published_at=now - timedelta(hours=3),
                title=f"Обороты выросли на {tr:.0f}% — вам может подойти кредитная линия",
                body=f"Средние поступления — {fmt_money(avg_inflow(turnover))} в месяц. Линия даёт резерв на рост: "
                "берёте транши, когда нужно, проценты — только на использованное.",
                reason="По оборотам вашего расчётного счёта",
                link={"label": "Рассчитать", "to": "/app/financing?product=credit_line"},
            )
        )
    cash = forecast_cash(turnover, account.balance) if account else None
    if cash is not None and cash.status in ("thin", "gap"):
        gap = cash.status == "gap"
        items.append(
            _item(
                id=f"tip-cash-{company.id}",
                kind="tip",
                category="Для вас",
                score=82 if gap else 72,
                published_at=now - timedelta(hours=2),
                title="Возможен кассовый разрыв в ближайшие 3 месяца"
                if gap
                else "Запас денег на счёте меньше двух недель расходов",
                body=f"По оборотам счёта остаток может опуститься до {fmt_money(cash.worst_balance or 0)}"
                f" при резерве {fmt_money(cash.reserve)}. Овердрафт на {fmt_money(cash.recommended_overdraft)} "
                "закроет нехватку: деньги берутся автоматически, проценты — только за дни пользования.",
                reason="Прогноз по оборотам вашего расчётного счёта",
                link={
                    "label": "Подобрать овердрафт",
                    "to": f"/app/financing?product=overdraft&amount={cash.recommended_overdraft}",
                },
            )
        )
    if transparent.tax_arrears > 0:
        items.append(
            _item(
                id=f"tip-tax-{company.id}",
                kind="tip",
                category="Для вас",
                score=78,
                published_at=now - timedelta(days=1, hours=3),
                title="По данным ФНС у компании есть задолженность по налогам",
                body=f"{fmt_money(transparent.tax_arrears)}. Её погашение улучшит оценку при следующей заявке на финансирование.",
                reason="Данные сервиса «Прозрачный бизнес»",
            )
        )
    return items


def _news_items(
    news: list[FeedNews],
    company: Company,
    interest: set[str],
    purposes: set[str],
    titles: dict[str, str],
    now: datetime,
) -> list[FeedItemOut]:
    items = []
    for n in news:
        reasons: list[str] = []
        s = 0.0
        okved_hit = bool(n.okved) and any(company.okved.startswith(p) for p in n.okved)
        if n.okved and not okved_hit:
            continue  # отраслевые материалы — только своей отрасли
        if n.regions and company.region not in n.regions:
            continue
        if n.segments and company.segment not in n.segments:
            continue
        if okved_hit:
            s += 3
            reasons.append(f"ваш ОКВЭД {company.okved} — {n.okved_label}")
        if n.segments:
            s += 2
            reasons.append(f"для {SEGMENT_LABEL[company.segment]}")
        if n.regions:
            s += 1
            reasons.append(f"регион: {company.region}")
        prod = next((p for p in (n.products or []) if p in interest), None)
        if prod:
            s += 2.5
            reasons.append(f"вы интересовались продуктом «{titles.get(prod, prod)}»")
        elif any(p in purposes for p in (n.purposes or [])):
            s += 1.5
            reasons.append("связано с целью вашей заявки")
        if not reasons:
            s += 0.5
            reasons.append("важно для всех предпринимателей")
        published = aware(n.published_at)
        s += max(0.0, 1 - (now - published).total_seconds() / 86400 / 14)
        items.append(
            _item(
                id=n.id,
                kind="news",
                category=n.category,
                title=n.title,
                body=n.body,
                published_at=published,
                score=round(s, 2),
                reason=" · ".join(reasons),
                link=n.link,
            )
        )
    return items


async def build(
    session: AsyncSession,
    sources: SourcesClient,
    user: User,
    company_id: uuid.UUID,
    now: datetime | None = None,
    *,
    hidden_only: bool = False,
) -> list[FeedItemOut]:
    """Лента компании; hidden_only=True — только карточки, которые пользователь скрыл (чтобы их вернуть)."""
    now = now or datetime.now(UTC)
    member = await CompanyRepository(session).membership(user.id, company_id)
    if member is None:
        raise ApiError(404, "not_found", "Компания не найдена.")
    company = member.company

    apps = list(
        await session.scalars(
            select(Application).where(Application.company_id == company_id, Application.archived_at.is_(None))
        )
    )
    loans = [loan_out(x, now) for x in await session.scalars(select(Loan).where(Loan.company_id == company_id))]
    hidden = set(await session.scalars(select(FeedHidden.item_id).where(FeedHidden.user_id == user.id)))
    titles = {p.code: p.title for p in await session.scalars(select(Product))}

    items = _app_items(apps, now)
    due = sorted(
        (ln for ln in loans if ln.outstanding > 0 and ln.next_payment_amount > 0), key=lambda x: x.next_payment_date
    )
    if due:  # одна карточка на все кредиты, чтобы не дублировать «Ближайший платёж»
        first = due[0]
        if len(due) == 1:
            body = f"{fmt_money(first.next_payment_amount)} по договору {first.contract_number}."
            link = {"label": "Открыть кредит", "to": f"/app/loans/{first.id}"}
        else:
            parts = ", ".join(
                f"{x.contract_number} — {fmt_money(x.next_payment_amount)} ({day_month(x.next_payment_date)})"
                for x in due
            )
            body = f"Платежи по {len(due)} кредитам: {parts}."
            link = {"label": "Все кредиты", "to": "/app/loans"}
        items.append(
            _item(
                id=f"tip-pay-{company.id}-{first.next_payment_date[:10]}",
                kind="tip",
                category="Для вас",
                score=80,
                published_at=now,
                title=f"Ближайший платёж — {day_month(first.next_payment_date)}",
                body=body + " Спишем автоматически с расчётного счёта.",
                reason="У вас действующий кредит" if len(due) == 1 else "У вас действующие кредиты",
                link=link,
            )
        )
    items += await _source_tips(sources, company, apps, now)

    interest = {a.product_code for a in apps if not STATUS_META[a.status].is_final or a.status == "ISSUED"}
    interest |= {ln.product_code for ln in loans}
    purposes = {a.purpose for a in apps if a.purpose}
    news = list(
        await session.scalars(
            select(FeedNews)
            .where(FeedNews.is_active, FeedNews.published_at <= now)
            .order_by(FeedNews.published_at.desc())
        )
    )
    items += _news_items(news, company, interest, purposes, titles, now)

    items = [i for i in items if (i.id in hidden) == hidden_only]
    items.sort(key=lambda i: (-i.score, -i.published_at.timestamp()))
    return items


async def hide(session: AsyncSession, user: User, item_id: str) -> None:
    """Идемпотентно: повторное скрытие той же карточки не ошибка."""
    if not is_hideable(item_id):
        raise ApiError(422, "not_hideable", "Эту карточку скрыть нельзя: она про вашу заявку или ближайший платёж.")
    if session.bind.dialect.name == "postgresql":
        await session.execute(pg_insert(FeedHidden).values(user_id=user.id, item_id=item_id).on_conflict_do_nothing())
    elif await session.get(FeedHidden, (user.id, item_id)) is None:
        session.add(FeedHidden(user_id=user.id, item_id=item_id))
    await session.commit()


async def unhide(session: AsyncSession, user: User, item_id: str) -> None:
    """Вернуть скрытую карточку. Идемпотентно."""
    await session.execute(delete(FeedHidden).where(FeedHidden.user_id == user.id, FeedHidden.item_id == item_id))
    await session.commit()


# ---------------------------------------------------------------- редакция ленты


def news_out(n: FeedNews) -> NewsOut:
    return NewsOut.model_validate(n)


async def list_news(session: AsyncSession) -> list[NewsOut]:
    rows = await session.scalars(select(FeedNews).order_by(FeedNews.published_at.desc()))
    return [news_out(x) for x in rows]


async def create_news(session: AsyncSession, body: NewsIn) -> NewsOut:
    if await session.get(FeedNews, body.id) is not None:
        raise ApiError(409, "already_exists", "Материал с таким id уже есть.")
    data = body.model_dump(exclude={"published_at", "link"})
    row = FeedNews(
        **data,
        link=body.link.model_dump() if body.link else None,
        published_at=body.published_at or datetime.now(UTC),
        is_active=True,
    )
    session.add(row)
    await session.commit()
    await session.refresh(row)
    return news_out(row)


async def patch_news(session: AsyncSession, news_id: str, body: NewsPatch) -> NewsOut:
    row = await session.get(FeedNews, news_id)
    if row is None:
        raise ApiError(404, "not_found", "Материал не найден.")
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(row, k, v)
    await session.commit()
    await session.refresh(row)
    return news_out(row)


async def reset_hidden(session: AsyncSession) -> None:
    await session.execute(delete(FeedHidden))
