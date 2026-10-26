"""Заявки клиента: черновик → отправка → (конвейер) → документы → предложение → подпись → выдача."""

import hashlib
import json
import logging
import secrets
import uuid
from datetime import datetime, timedelta
from typing import Literal

from fastapi import UploadFile
from sqlalchemy import func, select, true
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import ApiError
from app.core.security import verify_password
from app.domain.decision import counter_amount_at
from app.domain.finance import clamp, monthly_payment
from app.domain.scoring import avg_inflow
from app.integrations.client import IntegrationError, SourcesClient
from app.models import Application, ApplicationEvent, Document, Product, User
from app.repositories.companies import CompanyRepository
from app.schemas.application import (
    AcceptOffer,
    ApplicationCounts,
    ApplicationOut,
    ApplicationPageOut,
    ApplicationPatch,
    CreateApplication,
    EventOut,
    SignRequest,
)
from app.services.companies import source_unavailable
from app.services.events import aware, fmt_money, now_utc, push_event
from app.services.pipeline import LONG_OUTAGE_AFTER, demo_settings, schedule_disbursement, start_pipeline
from app.services.storage import save_upload

log = logging.getLogger(__name__)

FIRST_NUMBER = 1041
NOT_FOUND = ApiError(404, "not_found", "Заявка не найдена.")


# ------------------------------------------------------------------ представление


def allowed_actions(a: Application) -> list[str]:
    match a.status:
        case "DRAFT":
            return ["edit", "submit", "cancel"]
        case "NEEDS_INFO":
            ready = all(d["uploaded"] for d in a.required_documents)
            return ["upload_docs", "provide_info", "cancel"] if ready else ["upload_docs", "cancel"]
        case "APPROVED" | "COUNTER_OFFER":
            return ["accept_offer", "decline_offer"]
        case "SIGNING":
            return ["sign", "cancel"]
        case "CANCELLED" | "CLOSED":
            return ["delete"]
    return []


def long_outage_eta(a: Application) -> str | None:
    """Источник не отвечает дольше обычного — «1–2 минуты» уже неправда."""
    if a.status != "CHECKING" or (a.attempts or 0) <= LONG_OUTAGE_AFTER:
        return None
    return "зависит от бюро" if a.pipeline_stage == "bki" else "зависит от источника"


def to_out(a: Application) -> ApplicationOut:
    return ApplicationOut(
        id=a.id,
        number=str(a.number),
        company_id=a.company_id,
        company_name=a.company.name,
        product_code=a.product_code,
        product_title=a.product.title,
        status=a.status,
        version=a.version,
        amount=a.amount,
        term_months=a.term_months,
        purpose=a.purpose,
        purpose_text=a.purpose_text,
        company=a.company_data,
        company_confirmed=a.company_confirmed,
        financials=a.financials,
        contact=a.contact,
        consent_bki=a.consent_bki,
        consent_personal_data=a.consent_personal_data,
        draft_step=a.draft_step,
        created_at=aware(a.created_at),
        updated_at=aware(a.updated_at),
        submitted_at=aware(a.submitted_at),
        checks=a.checks,
        decision=a.decision,
        offer=a.offer,
        required_documents=a.required_documents,
        documents=[
            {
                "id": d.id,
                "code": d.code,
                "file_name": d.file_name,
                "size": d.size,
                "uploaded_at": aware(d.uploaded_at),
                "extracted": d.extracted,
            }
            for d in a.documents
        ],
        loan_id=a.loan.id if a.loan else None,
        processing_note=a.processing_note,
        eta_note=long_outage_eta(a),
        allowed_actions=allowed_actions(a),
    )


def event_out(e: ApplicationEvent) -> EventOut:
    return EventOut(
        id=str(e.id),
        application_id=e.application_id,
        at=aware(e.at),
        actor=e.actor,
        actor_name=e.actor_name,
        title=e.title,
        description=e.description,
        from_status=e.from_status,
        to_status=e.to_status,
        tone=e.tone,
    )


# ------------------------------------------------------------------ доступ


async def get_own(session: AsyncSession, user: User, app_id: uuid.UUID, *, lock: bool = False) -> Application:
    """Заявка, принадлежащая одной из компаний пользователя. Чужая → 404 (не раскрываем существование)."""
    q = select(Application).where(Application.id == app_id)
    if lock and session.bind.dialect.name == "postgresql":
        q = q.with_for_update(of=Application)  # не даём воркеру и клиенту менять заявку одновременно
    app = (await session.scalars(q)).unique().one_or_none()
    if app is None or app.archived_at is not None:  # удалённая клиентом заявка для него больше не существует
        raise NOT_FOUND
    if await CompanyRepository(session).membership(user.id, app.company_id) is None:
        raise NOT_FOUND
    return app


def assert_status(app: Application, allowed: tuple[str, ...], action: str) -> None:
    if app.status not in allowed:
        raise ApiError(
            409,
            "invalid_transition",
            f"Действие «{action}» недоступно в статусе {app.status}. Обновите страницу — заявка могла измениться.",
            details={"status": app.status},
        )


def _touch(app: Application) -> None:
    app.version += 1
    app.updated_at = now_utc()


# ------------------------------------------------------------------ чтение


# ------------------------------------------------------------------ список заявок клиента

ACTIVE_STATUSES = (
    "DRAFT",
    "SUBMITTED",
    "CHECKING",
    "NEEDS_INFO",
    "SCORING",
    "MANUAL_REVIEW",
    "APPROVED",
    "COUNTER_OFFER",
    "SIGNING",
    "DISBURSING",
)
DELETABLE_STATUSES = ("CANCELLED", "CLOSED")  # завершены самим клиентом: отменил или отказался от предложения
Scope = Literal["active", "finished", "all"]


def visible_to_client(now: datetime | None = None):
    """Заявка видна клиенту: он её не удалял, и это не отменённая заявка старше CANCELLED_AUTOHIDE_DAYS."""
    cond = Application.archived_at.is_(None)
    days = get_settings().cancelled_autohide_days
    if days > 0:
        cutoff = (now or now_utc()) - timedelta(days=days)
        cond = cond & ~(Application.status.in_(DELETABLE_STATUSES) & (Application.updated_at < cutoff))
    return cond


def _scope_clause(scope: Scope):
    if scope == "active":
        return Application.status.in_(ACTIVE_STATUSES)
    if scope == "finished":
        return Application.status.not_in(ACTIVE_STATUSES)
    return true()


async def _assert_member(session: AsyncSession, user: User, company_id: uuid.UUID) -> None:
    if await CompanyRepository(session).membership(user.id, company_id) is None:
        raise ApiError(404, "not_found", "Компания не найдена.")


async def list_for_company(
    session: AsyncSession, user: User, company_id: uuid.UUID, scope: Scope = "all", limit: int = 100, offset: int = 0
) -> list[ApplicationOut]:
    await _assert_member(session, user, company_id)
    q = (
        select(Application)
        .where(Application.company_id == company_id, visible_to_client(), _scope_clause(scope))
        .order_by(Application.updated_at.desc(), Application.number.desc())
        .limit(limit)
        .offset(offset)
    )
    return [to_out(a) for a in (await session.scalars(q)).unique().all()]


async def page(
    session: AsyncSession, user: User, company_id: uuid.UUID, scope: Scope, limit: int, offset: int
) -> ApplicationPageOut:
    """Страница списка + счётчики разделов: экран не разрастается, сколько бы заявок ни было."""
    items = await list_for_company(session, user, company_id, scope, limit, offset)
    base = (Application.company_id == company_id) & visible_to_client()
    is_active = Application.status.in_(ACTIVE_STATUSES)
    row = (
        await session.execute(
            select(
                func.count().filter(is_active),
                func.count().filter(~is_active),
                func.count().filter(Application.status.in_(DELETABLE_STATUSES)),
            ).where(base)
        )
    ).one()
    counts = ApplicationCounts(active=row[0], finished=row[1], deletable=row[2])
    total = {"active": counts.active, "finished": counts.finished, "all": counts.active + counts.finished}[scope]
    nxt = offset + len(items)
    return ApplicationPageOut(items=items, total=total, next_offset=nxt if nxt < total else None, counts=counts)


async def delete_from_list(session: AsyncSession, user: User, app_id: uuid.UUID) -> None:
    """Клиент убирает отменённую/закрытую заявку из списка. Для банка она остаётся — с записью в журнале."""
    app = await get_own(session, user, app_id, lock=True)
    if app.status not in DELETABLE_STATUSES:
        raise ApiError(
            409, "invalid_transition", "Удалить из списка можно только отменённую заявку или закрытую после отказа."
        )
    _archive(session, app, user)
    await session.commit()


async def delete_finished(session: AsyncSession, user: User, company_id: uuid.UUID) -> int:
    """Удалить из списка все отменённые и закрытые заявки компании разом."""
    await _assert_member(session, user, company_id)
    rows = (
        (
            await session.scalars(
                select(Application).where(
                    Application.company_id == company_id,
                    Application.archived_at.is_(None),
                    Application.status.in_(DELETABLE_STATUSES),
                )
            )
        )
        .unique()
        .all()
    )
    for app in rows:
        _archive(session, app, user)
    await session.commit()
    return len(rows)


def _archive(session: AsyncSession, app: Application, user: User) -> None:
    app.archived_at = now_utc()
    push_event(
        session,
        app,
        actor="client",
        actor_name=user.full_name,
        title="Клиент удалил заявку из своего списка",
        tone="neutral",
    )


async def events(session: AsyncSession, app: Application) -> list[EventOut]:
    rows = await session.scalars(
        select(ApplicationEvent).where(ApplicationEvent.application_id == app.id).order_by(ApplicationEvent.id)
    )
    return [event_out(e) for e in rows]


# ------------------------------------------------------------------ черновик


async def _next_number(session: AsyncSession) -> int:
    current = await session.scalar(select(func.max(Application.number)))
    return max(FIRST_NUMBER, (current or FIRST_NUMBER - 1) + 1)


async def create(session: AsyncSession, sources: SourcesClient, user: User, body: CreateApplication) -> ApplicationOut:
    member = await CompanyRepository(session).membership(user.id, body.company_id)
    if member is None:
        raise ApiError(404, "not_found", "Компания не найдена.")
    company = member.company
    product = await session.get(Product, body.product_code)
    if product is None or not product.is_active:
        raise ApiError(422, "validation_error", "Продукт недоступен.", details={"productCode": "Продукт недоступен"})

    # Предзаполнение из источников — клиент только подтверждает. Реестр обязателен, остальное — по возможности.
    try:
        reg = await sources.registry(company.inn)
    except IntegrationError as e:
        raise source_unavailable(e) from e
    revenue, debt = 0, 0
    try:
        acc = await sources.account(company.inn)
        revenue = round(avg_inflow(acc.turnover) / 1000) * 1000 if acc else 0
    except IntegrationError:
        log.warning("prefill: account unavailable")
    try:
        bki = await sources.bki(company.inn)
        debt = sum(x.monthly_payment for x in bki.loans if "Альфа" in x.creditor)  # свои кредиты банк знает и без БКИ
    except IntegrationError:
        log.warning("prefill: bki unavailable")
    employees = None
    try:
        employees = (await sources.transparent(company.inn)).employees or None
    except IntegrationError:
        pass

    for attempt in range(3):  # номер заявки: max+1; при гонке двух запросов — повтор
        app = Application(
            number=await _next_number(session),
            company_id=company.id,
            created_by=user.id,
            product_code=product.code,
            status="DRAFT",
            amount=int(clamp(body.amount, product.min_amount, product.max_amount)),
            term_months=int(clamp(body.term_months, product.min_term_months, product.max_term_months)),
            purpose=body.purpose,
            purpose_text=body.purpose_text,
            company_data={
                "inn": reg.inn,
                "ogrn": reg.ogrn,
                "name": reg.name,
                "director": reg.director,
                "okved": reg.okved,
                "okvedName": reg.okved_name,
                "address": reg.address,
                "registeredAt": reg.registered_at.isoformat(),
                "source": "egrul",
            },
            financials={
                "monthlyRevenue": revenue,
                "monthlyRevenueSource": "bank",
                "currentDebtPayment": debt,
                "employees": employees,
            },
            contact={"fullName": user.full_name, "position": member.position},
            checks=[],
            required_documents=[],
        )
        session.add(app)
        try:
            await session.flush()
            break
        except IntegrityError:
            await session.rollback()
            if attempt == 2:
                raise
    push_event(
        session,
        app,
        actor="client",
        actor_name=user.full_name,
        title="Создан черновик заявки",
        to_status="DRAFT",
        tone="neutral",
    )
    await session.commit()
    await session.refresh(app)
    return to_out(app)


async def patch(session: AsyncSession, user: User, app_id: uuid.UUID, body: ApplicationPatch) -> ApplicationOut:
    app = await get_own(session, user, app_id, lock=True)
    assert_status(app, ("DRAFT",), "изменение черновика")
    data = body.model_dump(exclude_unset=True)
    if "product_code" in data:
        product = await session.get(Product, data.pop("product_code"))
        if product is None:
            raise ApiError(422, "validation_error", "Продукт недоступен.")
        app.product_code = product.code
        app.product = product
    for key in ("financials", "contact"):
        if key in data and data[key] is not None:
            data[key] = getattr(body, key).model_dump(by_alias=True)
    for k, v in data.items():
        setattr(app, k, v)
    _touch(app)
    await session.commit()
    await session.refresh(app)
    return to_out(app)


def validate_for_submit(app: Application) -> dict[str, str]:
    p = app.product
    errors: dict[str, str] = {}
    if not (p.min_amount <= app.amount <= p.max_amount):
        errors["amount"] = f"Сумма для продукта — от {fmt_money(p.min_amount)} до {fmt_money(p.max_amount)}"
    if not (p.min_term_months <= app.term_months <= p.max_term_months):
        errors["termMonths"] = f"Срок — от {p.min_term_months} до {p.max_term_months} мес."
    if not app.purpose:
        errors["purpose"] = "Укажите цель финансирования"
    if not app.company_confirmed:
        errors["companyConfirmed"] = "Подтвердите данные компании"
    if not app.financials or app.financials.get("monthlyRevenue", 0) <= 0:
        errors["monthlyRevenue"] = "Укажите выручку"
    if not app.consent_bki:
        errors["consentBki"] = "Нужно согласие на запрос кредитной истории"
    if not app.consent_personal_data:
        errors["consentPersonalData"] = "Нужно согласие на обработку данных"
    return errors


# Редакция текстов согласий — та же, что на странице /privacy во фронтенде (PD_VERSION). Меняется вместе с текстом.
CONSENT_VERSION = "25.10.2026"


async def submit(
    session: AsyncSession,
    user: User,
    app_id: uuid.UUID,
    idempotency_key: str | None,
    client_ip: str | None = None,
) -> ApplicationOut:
    if not idempotency_key:
        raise ApiError(400, "idempotency_key_required", "Нужен заголовок Idempotency-Key.")
    app = await get_own(session, user, app_id, lock=True)
    # Повтор с тем же ключом (двойной клик, ретрай сети) — возвращаем тот же результат, ничего не запуская заново
    if app.idempotency_key == idempotency_key:
        return to_out(app)
    assert_status(app, ("DRAFT",), "отправка")
    errors = validate_for_submit(app)
    if errors:
        raise ApiError(422, "validation_error", "Проверьте заявку — не все поля заполнены.", details=errors)
    now = now_utc()
    speed = (await demo_settings(session)).speed
    app.idempotency_key = idempotency_key
    app.status = "SUBMITTED"
    app.submitted_at = now
    app.consent_record = {
        "version": CONSENT_VERSION,
        "acceptedAt": now.isoformat(),
        "ip": client_ip,
        "items": ["personal_data", "bki"],
    }
    start_pipeline(app, now, speed)
    _touch(app)
    push_event(
        session,
        app,
        actor="client",
        actor_name=user.full_name,
        title="Заявка отправлена",
        description=f"{app.product.title}, {fmt_money(app.amount)} на {app.term_months} мес.",
        from_status="DRAFT",
        to_status="SUBMITTED",
        tone="progress",
        at=now,
    )
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        raise ApiError(409, "idempotency_key_reused", "Этот ключ уже использован для другой заявки.") from None
    await session.refresh(app)
    return to_out(app)


# ------------------------------------------------------------------ документы


async def upload_document(
    session: AsyncSession, sources: SourcesClient, user: User, app_id: uuid.UUID, code: str, file: UploadFile
) -> ApplicationOut:
    app = await get_own(session, user, app_id, lock=True)
    assert_status(app, ("NEEDS_INFO",), "загрузка документов")
    required = next((d for d in app.required_documents if d["code"] == code), None)
    if required is None:
        raise ApiError(
            422, "unexpected_document", "Этот документ не запрашивался.", details={"code": "Не запрашивался"}
        )
    path, size, sha, ctype = await save_upload(file, str(app.id))
    try:
        fields, revenue = await sources.recognize_document(app.company.inn, code, file.filename or "document")
    except IntegrationError:
        fields, revenue = None, None  # без распознавания документ всё равно принимаем — аналитик посмотрит сам
    for old in [d for d in app.documents if d.code == code]:
        await session.delete(old)
    doc = Document(
        application_id=app.id,
        code=code,
        file_name=(file.filename or "document")[:255],
        content_type=ctype,
        size=size,
        sha256=sha,
        storage_path=path,
        extracted=fields,
        revenue_monthly=revenue,
        uploaded_by=user.id,
        uploaded_at=now_utc(),
    )
    session.add(doc)
    app.required_documents = [{**d, "uploaded": True} if d["code"] == code else d for d in app.required_documents]
    _touch(app)
    push_event(
        session,
        app,
        actor="client",
        actor_name=user.full_name,
        title=f"Документ загружен: {required['title']}",
        description=f"{doc.file_name} — {'распознаны ключевые показатели' if fields else 'распознавание недоступно, проверит специалист'}",
        tone="neutral",
    )
    await session.commit()
    await session.refresh(app, ["documents"])
    return to_out(app)


async def provide_info(session: AsyncSession, user: User, app_id: uuid.UUID) -> ApplicationOut:
    app = await get_own(session, user, app_id, lock=True)
    assert_status(app, ("NEEDS_INFO",), "отправка документов")
    if not all(d["uploaded"] for d in app.required_documents):
        raise ApiError(422, "documents_missing", "Загрузите все запрошенные документы.")
    now = now_utc()
    app.docs_provided = True
    app.status = "SUBMITTED"
    app.decision = None
    start_pipeline(app, now, (await demo_settings(session)).speed)
    _touch(app)
    push_event(
        session,
        app,
        actor="client",
        actor_name=user.full_name,
        title="Документы отправлены на проверку",
        from_status="NEEDS_INFO",
        to_status="SUBMITTED",
        tone="progress",
        at=now,
    )
    await session.commit()
    await session.refresh(app)
    return to_out(app)


# ------------------------------------------------------------------ предложение, подпись, отмена


async def accept_offer(session: AsyncSession, user: User, app_id: uuid.UUID, body: AcceptOffer) -> ApplicationOut:
    app = await get_own(session, user, app_id, lock=True)
    assert_status(app, ("APPROVED", "COUNTER_OFFER"), "принятие условий")
    o = dict(app.offer)
    if o["kind"] == "counter" and body.term_months:
        t = int(clamp(body.term_months, o["minTermMonths"], o["maxTermMonths"]))
        amount = counter_amount_at(
            o["maxMonthlyPayment"], o["rate"], o["requestedAmount"], o["maxAmount"], app.product.spec(), t
        )
        o.update(termMonths=t, amount=amount, monthlyPayment=monthly_payment(amount, t, o["rate"]))
        app.offer = o
    # Принятые условия становятся условиями заявки; исходный запрос остаётся в offer.requested*
    app.amount = int(o["amount"])
    app.term_months = int(o["termMonths"])
    frm = app.status
    app.status = "SIGNING"
    _touch(app)
    push_event(
        session,
        app,
        actor="client",
        actor_name=user.full_name,
        title="Условия приняты, договор сформирован",
        description=f"{fmt_money(o['amount'])} на {o['termMonths']} мес. под {o['rate']}%",
        from_status=frm,
        to_status="SIGNING",
        tone="progress",
    )
    await session.commit()
    await session.refresh(app)
    return to_out(app)


async def decline_offer(session: AsyncSession, user: User, app_id: uuid.UUID) -> ApplicationOut:
    app = await get_own(session, user, app_id, lock=True)
    assert_status(app, ("APPROVED", "COUNTER_OFFER"), "отказ от предложения")
    frm = app.status
    app.status = "CLOSED"
    _touch(app)
    push_event(
        session,
        app,
        actor="client",
        actor_name=user.full_name,
        title="Вы отказались от предложения",
        from_status=frm,
        to_status="CLOSED",
        tone="neutral",
    )
    await session.commit()
    await session.refresh(app)
    return to_out(app)


def contract_hash(app: Application) -> str:
    """Хэш ключевых условий договора: подпись привязана к конкретной версии документа."""
    payload = {"number": app.number, "companyInn": app.company.inn, "offer": app.offer}
    return hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


async def sign(session: AsyncSession, user: User, app_id: uuid.UUID, body: SignRequest) -> ApplicationOut:
    app = await get_own(session, user, app_id, lock=True)
    assert_status(app, ("SIGNING",), "подписание")
    if not body.agree:
        raise ApiError(422, "agreement_required", "Подтвердите, что ознакомились с условиями договора.")
    ok, _ = verify_password(body.password, user.password_hash)
    if not ok:
        raise ApiError(422, "invalid_password", "Неверный пароль. Для демо — demo.")
    now = now_utc()
    token = secrets.token_hex(4).upper()
    app.signature = {
        "id": f"PEP-{token[:4]}-{token[4:]}",
        "hash": f"sha256:{contract_hash(app)}",
        "signedAt": now.isoformat(),
    }
    app.status = "DISBURSING"
    schedule_disbursement(app, now, (await demo_settings(session)).speed)
    _touch(app)
    push_event(
        session,
        app,
        actor="client",
        actor_name=user.full_name,
        title="Договор подписан простой электронной подписью",
        description=f"Идентификатор подписи {app.signature['id']}",
        from_status="SIGNING",
        to_status="DISBURSING",
        tone="progress",
        at=now,
    )
    await session.commit()
    await session.refresh(app)
    return to_out(app)


async def cancel(session: AsyncSession, user: User, app_id: uuid.UUID) -> ApplicationOut:
    app = await get_own(session, user, app_id, lock=True)
    assert_status(app, ("DRAFT", "NEEDS_INFO", "SIGNING"), "отмена")
    frm = app.status
    app.status = "CANCELLED"
    app.pipeline_stage = "idle"
    app.next_run_at = None
    _touch(app)
    push_event(
        session,
        app,
        actor="client",
        actor_name=user.full_name,
        title="Заявка отменена",
        from_status=frm,
        to_status="CANCELLED",
        tone="neutral",
    )
    await session.commit()
    await session.refresh(app)
    return to_out(app)
