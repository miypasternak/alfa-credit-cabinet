"""Студия синтетических данных: жюри и команда создают клиентов сами, сразу видят оценку и решение.

Студия — отдельный модуль демо-стенда. Ядро процесса (конвейер, скоринг, политика) про неё не знает:
студия пишет синтетические данные в имитатор внешних систем и создаёт компанию с пользователем в базе
(source = studio). В APP_ENV=prod весь раздел недоступен.
"""

import logging
import uuid
from datetime import UTC, datetime

import yaml
from pydantic import ValidationError
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import ApiError
from app.core.security import hash_password
from app.domain.decision import client_reasons, decide
from app.domain.finance import clamp
from app.domain.scoring import MODEL_VERSION, avg_inflow, score, trend_pct
from app.integrations.client import (
    SourcesClient,
    parse_account,
    parse_bki,
    parse_registry,
    parse_transparent,
)
from app.models import (
    Application,
    ApplicationEvent,
    AssistantMessage,
    Company,
    CompanyMember,
    Document,
    Loan,
    SyntheticClient,
    User,
)
from app.repositories.products import ProductRepository
from app.schemas.studio import (
    ApplicationDraft,
    CodeName,
    FactorOut,
    GeneratedCompanyOut,
    OfferPreviewOut,
    OutcomeOut,
    PersonaOut,
    PresetOut,
    PreviewIn,
    PreviewOut,
    ProductBoundsOut,
    StudioCatalogOut,
    StudioClientDetailOut,
    StudioClientOut,
    StudioCreatedOut,
    TurnoverOut,
)
from app.services.companies import PRE_APPROVED_PRODUCT, compute_pre_approved
from app.services.sources import CompanySources, age_months, scoring_input
from synthetic import catalog
from synthetic.generate import Generated, generate
from synthetic.loader import load_files, parse_document
from synthetic.presets import DEFAULT_APPLICATION, PRESETS, make_preset
from synthetic.spec import ClientSpec, UserSpec, new_seed

log = logging.getLogger(__name__)

OUTCOME_TITLES = {
    "APPROVED": "Одобрение",
    "COUNTER_OFFER": "Контрпредложение",
    "MANUAL_REVIEW": "Ручная проверка специалистом",
    "REJECTED": "Отказ",
}
NOT_FOUND = ApiError(404, "not_found", "Клиент студии не найден.")


def guard() -> None:
    if get_settings().app_env == "prod":
        raise ApiError(404, "not_found", "Нет такого метода.")


# ------------------------------------------------------------------ справочники и заготовки


async def catalog_out(session: AsyncSession) -> StudioCatalogOut:
    guard()
    products = await ProductRepository(session).list_active()
    return StudioCatalogOut(
        okved=[CodeName(code=k, name=v[0]) for k, v in catalog.OKVED.items()],
        regions=list(catalog.REGIONS),
        legal_forms=["ООО", "ИП", "АО"],
        loan_types=catalog.LOAN_TYPES,
        creditors=catalog.CREDITORS,
        presets=[PresetOut(code=k, title=v[0], description=v[1], expected=v[2]) for k, v in PRESETS.items()],
        products=[
            ProductBoundsOut(
                code=p.code,
                title=p.title,
                min_amount=p.min_amount,
                max_amount=p.max_amount,
                min_term_months=p.min_term_months,
                max_term_months=p.max_term_months,
                rate_from=float(p.rate_from),
            )
            for p in products
        ],
        default_application=ApplicationDraft(**DEFAULT_APPLICATION),
        max_clients=get_settings().studio_max_clients,
    )


def preset(code: str, seed: int | None) -> ClientSpec:
    guard()
    if code not in PRESETS:
        raise ApiError(404, "not_found", "Нет такого профиля.")
    return make_preset(code, seed)


def personas() -> list[PersonaOut]:
    """Встроенные персоны как основа для нового клиента: без реквизитов и пользователя, с новым зерном."""
    guard()
    out = []
    for spec in load_files()[0]:
        base = spec.model_copy(deep=True)
        base.id = None
        base.seed = new_seed()
        base.company.inn = None
        base.company.ogrn = None
        base.company.name = None
        base.company.full_name = None
        base.company.director = None
        base.company.address = None
        base.account.exact = None
        base.user = UserSpec()
        out.append(
            PersonaOut(
                title=spec.title or spec.company.name or "",
                name=spec.company.name or "",
                email=spec.user.email if spec.user else None,
                spec=base,
            )
        )
    return out


# ------------------------------------------------------------------ предпросмотр


def _sources(g: Generated) -> CompanySources:
    w = g.world
    return CompanySources(
        registry=parse_registry(g.inn, w["egrul"]),
        bki=parse_bki(w["bki"]),
        transparent=parse_transparent(w["fns"]),
        account=parse_account(w["core"]),
    )


async def _taken_inns(session: AsyncSession) -> set[str]:
    return set(await session.scalars(select(Company.inn)))


async def preview(session: AsyncSession, body: PreviewIn) -> PreviewOut:
    """Та же оценка, что в настоящем процессе: скоринг, предодобренная сумма, решение по заявке. Ничего не пишет."""
    guard()
    spec = body.spec
    g = generate(spec, await _taken_inns(session) if spec.company.inn is None else frozenset())
    src = _sources(g)
    products = {p.code: p for p in await ProductRepository(session).list_active()}
    req = body.application
    product = products[req.product_code].spec()
    notes: list[str] = []
    amount = int(clamp(req.amount, product.min_amount, product.max_amount))
    term = int(clamp(req.term_months, product.min_term_months, product.max_term_months))
    if (amount, term) != (req.amount, req.term_months):
        notes.append(
            f"Параметры приведены к границам продукта «{product.title}»: "
            f"{product.min_amount:,}–{product.max_amount:,} ₽, {product.min_term_months}–{product.max_term_months} мес.".replace(
                ",", " "
            )
        )

    pre, reason = compute_pre_approved(src, products[PRE_APPROVED_PRODUCT].spec())
    # Клиент без счёта сам указывает выручку в анкете; со счётом она подставляется из оборотов
    declared = spec.account.monthly_revenue if src.account is None else 0
    s = score(scoring_input(src, amount=amount, declared_revenue=declared, document_revenue=spec.document_revenue))
    age = age_months(src.registry.registered_at)
    now = datetime.now(UTC)
    d = decide(
        s,
        product,
        amount=amount,
        term_months=term,
        age_months=age,
        bki_monthly_payments=src.bki.monthly_payments,
        now=now,
    )
    needs_docs = age < 12 and not spec.document_revenue and not s.stop_factors
    if needs_docs:
        notes.append(
            "Бизнесу меньше года: сначала система запросит документы (отчётность, выписку), затем примет решение."
        )
    if src.account is None and d.status in ("APPROVED", "COUNTER_OFFER"):
        notes.append("Счёта в банке нет: при выдаче он откроется автоматически.")
    offer = None
    if d.offer:
        offer = OfferPreviewOut(
            kind=d.offer.kind,
            amount=d.offer.amount,
            term_months=d.offer.term_months,
            min_term_months=d.offer.min_term_months,
            max_term_months=d.offer.max_term_months,
            rate=d.offer.rate,
            monthly_payment=d.offer.monthly_payment,
        )
    turnover = src.account.turnover if src.account else []
    return PreviewOut(
        company=GeneratedCompanyOut(
            inn=g.inn,
            ogrn=g.ogrn,
            name=g.name,
            full_name=g.full_name,
            legal_form=g.legal_form,
            okved=g.okved,
            okved_name=g.okved_name,
            segment=g.segment,
            region=g.region,
            director=g.director,
            address=g.address,
            employees=g.employees,
            registered_at=src.registry.registered_at,
        ),
        has_account=src.account is not None,
        balance=src.account.balance if src.account else None,
        turnover=[TurnoverOut(month=t.month, inflow=t.inflow, outflow=t.outflow) for t in turnover],
        avg_inflow=round(avg_inflow(turnover)),
        trend_pct=round(trend_pct(turnover), 1),
        bki_score=src.bki.score,
        loans_monthly_payments=src.bki.monthly_payments,
        score=s.score,
        grade=s.grade,
        model_version=MODEL_VERSION,
        factors=[
            FactorOut(code=f.code, label=f.label, value=f.value, points=f.points, source=f.source) for f in s.factors
        ],
        stop_factors=s.stop_factors,
        revenue=round(s.revenue),
        revenue_source=s.revenue_source,
        dti_pct=round(s.dti * 100, 1),
        safe_payment=round(max(0.0, 0.4 * s.revenue - src.bki.monthly_payments)),
        pre_approved=pre,
        pre_approved_unavailable_reason=reason,
        outcome=OutcomeOut(
            status=d.status,
            needs_documents=needs_docs,
            title=OUTCOME_TITLES[d.status],
            explanation=d.decision.explanation,
            reasons=[{"kind": r.kind, "text": r.text} for r in client_reasons(s)],
            advice=list(d.decision.advice),
            offer=offer,
            application=ApplicationDraft(product_code=req.product_code, amount=amount, term_months=term),
            notes=notes,
        ),
        user_email=g.user["email"] if g.user else None,
        warnings=g.warnings,
    )


# ------------------------------------------------------------------ клиенты студии


def _frozen(spec: ClientSpec, g: Generated) -> ClientSpec:
    """Фиксируем сгенерированные реквизиты и имена: при изменении параметров компания остаётся «той же»."""
    f = spec.model_copy(deep=True)
    f.id = None
    c = f.company
    c.inn, c.ogrn, c.name, c.full_name, c.director, c.address = (
        g.inn,
        g.ogrn,
        g.name,
        g.full_name,
        g.director,
        g.address,
    )
    if g.user:
        f.user = UserSpec(email=g.user["email"], full_name=g.user["full_name"], position=g.user["position"])
    return f


def _out(sc: SyntheticClient, apps: int = 0) -> StudioClientOut:
    return StudioClientOut(
        id=str(sc.id),
        company_id=str(sc.company_id),
        inn=sc.inn,
        name=sc.company.name,
        okved_name=sc.company.okved_name,
        region=sc.company.region,
        email=sc.user.email if sc.user else None,
        title=sc.title,
        created_at=sc.created_at,
        applications=apps,
    )


async def list_clients(session: AsyncSession) -> list[StudioClientOut]:
    guard()
    counts = dict(
        (await session.execute(select(Application.company_id, func.count()).group_by(Application.company_id))).all()
    )
    rows = (await session.scalars(select(SyntheticClient).order_by(SyntheticClient.created_at.desc()))).unique()
    return [_out(sc, counts.get(sc.company_id, 0)) for sc in rows]


async def _get(session: AsyncSession, client_id: uuid.UUID) -> SyntheticClient:
    sc = await session.get(SyntheticClient, client_id)
    if sc is None:
        raise NOT_FOUND
    return sc


async def get_client(session: AsyncSession, client_id: uuid.UUID) -> StudioClientDetailOut:
    guard()
    sc = await _get(session, client_id)
    return StudioClientDetailOut(**_out(sc).model_dump(), spec=ClientSpec.model_validate(sc.spec))


async def _push_world(sources: SourcesClient, g: Generated) -> None:
    try:
        await sources.upsert_synthetic(g.inn, g.world)
    except Exception as e:  # имитатор недоступен — клиента не создаём, чтобы данные не разошлись
        log.warning("studio: simulator unavailable", extra={"error": type(e).__name__})
        raise ApiError(503, "source_unavailable", "Имитатор внешних систем недоступен. Повторите через минуту.") from e


async def create(
    session: AsyncSession, sources: SourcesClient, spec: ClientSpec, *, relax: bool = False
) -> StudioCreatedOut:
    """relax=True (импорт файла): занятые ИНН и email не ошибка — подставим новые и предупредим."""
    guard()
    settings = get_settings()
    total = await session.scalar(select(func.count()).select_from(SyntheticClient))
    if (total or 0) >= settings.studio_max_clients:
        raise ApiError(409, "limit_reached", f"В студии уже {total} клиентов — удалите лишних или сбросьте демо.")
    warnings: list[str] = []
    spec = spec.model_copy(deep=True)
    spec.id = None
    if spec.user is None:
        spec.user = UserSpec()
    taken = await _taken_inns(session)
    if spec.company.inn and spec.company.inn in taken:
        if not relax:
            raise ApiError(409, "inn_taken", "Компания с таким ИНН уже есть. Оставьте ИНН пустым — сгенерируем новый.")
        warnings.append(f"ИНН {spec.company.inn} уже занят — сгенерирован новый")
        spec.company.inn = spec.company.ogrn = None
    g = generate(spec, taken)
    assert g.user is not None
    if await session.scalar(select(User.id).where(User.email == g.user["email"])):
        if spec.user.email and not relax:
            raise ApiError(409, "email_taken", "Пользователь с таким email уже есть.")
        new_email = f"studio-{uuid.uuid4().hex[:8]}@demo.ru"
        warnings.append(f"Email {g.user['email']} уже занят — для входа используйте {new_email}")
        g.user["email"] = new_email
    await _push_world(sources, g)

    company = Company(id=uuid.uuid4(), source="studio", **g.company_row())
    user = User(
        email=g.user["email"],
        password_hash=hash_password(g.user["password"]),
        full_name=g.user["full_name"],
        role="client",
        source="studio",
    )
    session.add_all([company, user])
    await session.flush()
    session.add(CompanyMember(user_id=user.id, company_id=company.id, position=g.user["position"]))
    frozen = _frozen(spec, g)
    frozen.user.email = g.user["email"]
    sc = SyntheticClient(
        company_id=company.id,
        user_id=user.id,
        inn=g.inn,
        title=spec.title,
        spec=frozen.model_dump(mode="json", exclude_none=True),
    )
    session.add(sc)
    await session.commit()
    log.info("studio: client created", extra={"event": "studio_create"})
    return StudioCreatedOut(
        id=str(sc.id),
        company_id=str(company.id),
        inn=g.inn,
        name=g.name,
        email=user.email,
        password=g.user["password"],
        title=spec.title,
        warnings=warnings + g.warnings,
    )


async def update(
    session: AsyncSession, sources: SourcesClient, client_id: uuid.UUID, spec: ClientSpec
) -> StudioCreatedOut:
    """Изменить параметры клиента (например, добавить просрочку) — следующие заявки увидят новые данные."""
    guard()
    sc = await _get(session, client_id)
    old = ClientSpec.model_validate(sc.spec)
    if spec.company.legal_form != old.company.legal_form:
        raise ApiError(422, "legal_form_locked", "Форму собственности изменить нельзя — создайте нового клиента.")
    spec = spec.model_copy(deep=True)
    spec.id = None
    spec.company.inn, spec.company.ogrn = old.company.inn, old.company.ogrn
    password = spec.user.password if spec.user else None
    email = (spec.user.email if spec.user and spec.user.email else (old.user.email if old.user else None)) or None
    spec.user = UserSpec(
        email=email,
        full_name=(spec.user.full_name if spec.user else None) or (old.user.full_name if old.user else None),
        position=(spec.user.position if spec.user else None) or (old.user.position if old.user else None),
        password=password,
    )
    g = generate(spec)
    user = sc.user
    if user and email and email.lower() != user.email:
        if await session.scalar(select(User.id).where(User.email == email.lower())):
            raise ApiError(409, "email_taken", "Пользователь с таким email уже есть.")
    await _push_world(sources, g)
    company = sc.company
    for k, v in g.company_row().items():
        setattr(company, k, v)
    if user and g.user:
        user.email = g.user["email"]
        user.full_name = g.user["full_name"]
        if password:
            user.password_hash = hash_password(password)
            user.token_version += 1  # пароль сменился — старые сессии недействительны
        member = await session.get(CompanyMember, (user.id, company.id))
        if member:
            member.position = g.user["position"]
    sc.title = spec.title
    sc.spec = _frozen(spec, g).model_dump(mode="json", exclude_none=True)
    await session.commit()
    return StudioCreatedOut(
        id=str(sc.id),
        company_id=str(company.id),
        inn=g.inn,
        name=g.name,
        email=user.email if user else "",
        password=password or "(не изменён)",
        title=spec.title,
        warnings=g.warnings,
    )


async def _purge_company(session: AsyncSession, company_id: uuid.UUID) -> None:
    """Удалить компанию со всеми заявками и кредитами (только синтетические данные студии)."""
    app_ids = select(Application.id).where(Application.company_id == company_id)
    await session.execute(delete(AssistantMessage).where(AssistantMessage.company_id == company_id))
    await session.execute(delete(Loan).where(Loan.company_id == company_id))
    await session.execute(delete(Document).where(Document.application_id.in_(app_ids)))
    await session.execute(delete(ApplicationEvent).where(ApplicationEvent.application_id.in_(app_ids)))
    await session.execute(delete(Application).where(Application.company_id == company_id))


async def remove(session: AsyncSession, sources: SourcesClient, client_id: uuid.UUID) -> None:
    guard()
    sc = await _get(session, client_id)
    inn, company_id, user_id = sc.inn, sc.company_id, sc.user_id
    await _purge_company(session, company_id)
    await session.delete(sc)
    await session.execute(delete(CompanyMember).where(CompanyMember.company_id == company_id))
    await session.execute(delete(Company).where(Company.id == company_id))
    if user_id:
        others = await session.scalar(
            select(func.count()).select_from(CompanyMember).where(CompanyMember.user_id == user_id)
        )
        if not others:
            await session.execute(delete(User).where(User.id == user_id, User.source == "studio"))
    await session.commit()
    try:
        await sources.delete_synthetic(inn)
    except Exception:
        log.warning("studio: simulator cleanup failed")


async def reset_all(session: AsyncSession) -> None:
    """Сброс демо: удалить всех клиентов студии (заявки к этому моменту уже удалены)."""
    await session.execute(delete(SyntheticClient))
    await session.execute(
        delete(CompanyMember).where(CompanyMember.company_id.in_(select(Company.id).where(Company.source == "studio")))
    )
    await session.execute(delete(Company).where(Company.source == "studio"))
    await session.execute(delete(User).where(User.source == "studio"))


# ------------------------------------------------------------------ файлы сценариев


def to_yaml(spec: ClientSpec) -> str:
    data = spec.model_dump(mode="json", exclude_none=True)
    head = (
        "# Сценарий синтетического клиента — студия данных «Умного кредитного кабинета».\n"
        "# Импорт: Студия → «Импорт файла». Формат: synthetic/spec.py, описание — docs/studio.md.\n"
    )
    return head + yaml.safe_dump(data, allow_unicode=True, sort_keys=False, width=120)


async def export(session: AsyncSession, client_id: uuid.UUID) -> tuple[str, str]:
    guard()
    sc = await _get(session, client_id)
    return f"client-{sc.inn}.yaml", to_yaml(ClientSpec.model_validate(sc.spec))


async def import_file(session: AsyncSession, sources: SourcesClient, content: str) -> list[StudioCreatedOut]:
    guard()
    try:
        specs = parse_document(content)
    except yaml.YAMLError as e:
        raise ApiError(422, "invalid_file", "Файл не читается как YAML или JSON.") from e
    except ValidationError as e:
        first = e.errors()[0]
        where = ".".join(str(x) for x in first["loc"])
        raise ApiError(422, "invalid_file", f"Ошибка в файле: {where} — {first['msg']}") from e
    if not 1 <= len(specs) <= 20:
        raise ApiError(422, "invalid_file", "В файле должно быть от 1 до 20 клиентов.")
    return [await create(session, sources, s, relax=True) for s in specs]
