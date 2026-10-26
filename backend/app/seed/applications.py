"""Демо-заявки (идемпотентно, фиксированные id):
- у кофейни — кредит, выданный 5 месяцев назад (есть что показать в «Кредитах»);
- две заявки других компаний уже ждут аналитика (воркер «догонит» их конвейер при старте).
"""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.finance import build_schedule, monthly_payment
from app.models import Application, Loan
from app.services.events import push_event
from app.services.pipeline import INITIAL_CHECKS
from mock_services.data import build, months_ago

# хэш условий договора КД-2026-000817 (номер|ИНН|сумма|срок|ставка) — полной длины, как у новых договоров
SEED_DOCUMENT_HASH = "sha256:47f2c1fbdb6cb20eff8ef40c12aee5264be44dfe01af9f5325b759b411b2f436"
COFFEE_APP = uuid.UUID("a0000000-0000-4000-8000-000000001041")
COFFEE_LOAN = uuid.UUID("10000000-0000-4000-8000-000000001041")
GRAD_APP = uuid.UUID("a0000000-0000-4000-8000-000000001042")
KUZN_APP = uuid.UUID("a0000000-0000-4000-8000-000000001043")

C_COFFEE = uuid.UUID("d38625fb-37ac-5bda-891e-27fba669438b")
C_GRAD = uuid.UUID("4fb4d7da-5cb5-590d-a93b-af567ed88f0b")
C_KUZN = uuid.UUID("e163f745-5449-5349-a7bb-fe8456b3c2a0")
U_COFFEE = uuid.UUID("c08113d1-2814-5a43-b051-582c920962cd")

REGISTRY = {
    C_COFFEE: (
        "771345678963",
        "321774600123456",
        "ИП Смирнова А. С.",
        "Смирнова Анна Сергеевна",
        "56.10",
        "Деятельность ресторанов и кафе",
        "г. Москва, ул. Покровка, д. 17",
        64,
    ),
    C_GRAD: (
        "7812345675",
        "1157847012345",
        "ООО «ГрадСтрой»",
        "Морозов Сергей Николаевич",
        "41.20",
        "Строительство жилых и нежилых зданий",
        "г. Санкт-Петербург, Лиговский пр., д. 50",
        130,
    ),
    C_KUZN: (
        "502412345682",
        "318502400012345",
        "ИП Кузнецов Р. А.",
        "Кузнецов Роман Алексеевич",
        "45.20",
        "Техническое обслуживание и ремонт автотранспортных средств",
        "Московская обл., г. Красногорск, ул. Ленина, д. 3",
        44,
    ),
}


def _filled(company_id: uuid.UUID, position: str) -> dict:
    """Анкета «как будто клиент прошёл мастер»: выручка и платежи — из тех же данных, что отдают источники."""
    inn, ogrn, name, director, okved, okved_name, address, months_old = REGISTRY[company_id]
    ext = build()[inn]
    turnover = ext["core"]["turnover"][-6:]
    revenue = round(sum(t["inflow"] for t in turnover) / len(turnover) / 1000) * 1000
    debt = sum(x["monthly_payment"] for x in ext["bki"]["loans"])
    employees = ext["fns"]["employees"]
    return {
        "company_data": {
            "inn": inn,
            "ogrn": ogrn,
            "name": name,
            "director": director,
            "okved": okved,
            "okvedName": okved_name,
            "address": address,
            "registeredAt": months_ago(months_old).date().isoformat(),
            "source": "egrul",
        },
        "company_confirmed": True,
        "financials": {
            "monthlyRevenue": revenue,
            "monthlyRevenueSource": "bank",
            "currentDebtPayment": debt,
            "employees": employees,
        },
        "contact": {"fullName": director, "position": position},
        "consent_bki": True,
        "consent_personal_data": True,
        "draft_step": 4,
    }


async def seed_demo_applications(session: AsyncSession) -> int:
    created = 0
    now = datetime.now(UTC)

    if await session.get(Application, COFFEE_APP) is None:
        issued = months_ago(5, now)
        offer = {
            "productCode": "working_capital",
            "productTitle": "Оборотный кредит",
            "kind": "approved",
            "requestedAmount": 800_000,
            "requestedTermMonths": 12,
            "amount": 800_000,
            "termMonths": 12,
            "minTermMonths": 12,
            "maxTermMonths": 12,
            "maxMonthlyPayment": monthly_payment(800_000, 12, 18.5),
            "maxAmount": 800_000,
            "rate": 18.5,
            "monthlyPayment": monthly_payment(800_000, 12, 18.5),
            "expiresAt": (issued + timedelta(days=14)).isoformat(),
        }
        app = Application(
            id=COFFEE_APP,
            number=1041,
            company_id=C_COFFEE,
            created_by=U_COFFEE,
            product_code="working_capital",
            status="ISSUED",
            amount=800_000,
            term_months=12,
            purpose="stock",
            purpose_text="Закупка зерна и сиропов на зимний сезон",
            submitted_at=issued,
            checks=[],
            required_documents=[],
            offer=offer,
            decision={
                "outcome": "APPROVED",
                "decidedBy": "auto",
                "decidedAt": issued.isoformat(),
                "reasons": [],
                "advice": [],
                "explanation": "Одобрили 800 000 ₽ на 12 мес. по ставке 18,5% годовых.",
            },
            signature={"id": "PEP-7F3A-91C2", "hash": SEED_DOCUMENT_HASH, "signedAt": issued.isoformat()},
            created_at=issued,
            updated_at=issued + timedelta(minutes=8),
            **_filled(C_COFFEE, "Индивидуальный предприниматель"),
        )
        session.add(app)
        await session.flush()
        session.add(
            Loan(
                id=COFFEE_LOAN,
                application_id=COFFEE_APP,
                company_id=C_COFFEE,
                contract_number="КД-2026-000817",
                product_code="working_capital",
                product_title="Оборотный кредит",
                amount=800_000,
                term_months=12,
                rate=18.5,
                monthly_payment=monthly_payment(800_000, 12, 18.5),
                signed_at=issued,
                issued_at=issued,
                signature_id="PEP-7F3A-91C2",
                document_hash=SEED_DOCUMENT_HASH,
                schedule=build_schedule(800_000, 12, 18.5, issued),
            )
        )
        t = lambda m: issued + timedelta(minutes=m)  # noqa: E731
        push_event(
            session,
            app,
            at=t(0),
            actor="client",
            actor_name="Анна Смирнова",
            title="Заявка отправлена",
            to_status="SUBMITTED",
            tone="progress",
        )
        push_event(
            session, app, at=t(2), actor="system", title="Финансирование одобрено", to_status="APPROVED", tone="success"
        )
        push_event(
            session,
            app,
            at=t(6),
            actor="client",
            actor_name="Анна Смирнова",
            title="Договор подписан простой электронной подписью",
            to_status="DISBURSING",
            tone="progress",
        )
        push_event(
            session,
            app,
            at=t(8),
            actor="system",
            title="Деньги зачислены на расчётный счёт",
            to_status="ISSUED",
            tone="success",
        )
        created += 1

    queued = [
        (
            GRAD_APP,
            1042,
            C_GRAD,
            "credit_line",
            12_000_000,
            24,
            95,
            "contracts",
            "Исполнение госконтракта на строительство школы",
        ),
        (
            KUZN_APP,
            1043,
            C_KUZN,
            "working_capital",
            3_000_000,
            18,
            38,
            "stock",
            "Закупка запчастей и диагностического оборудования",
        ),
    ]
    for app_id, number, cid, product, amount, term, min_ago, purpose, text in queued:
        if await session.get(Application, app_id) is not None:
            continue
        at = now - timedelta(minutes=min_ago)
        app = Application(
            id=app_id,
            number=number,
            company_id=cid,
            product_code=product,
            status="SUBMITTED",
            amount=amount,
            term_months=term,
            purpose=purpose,
            purpose_text=text,
            submitted_at=at,
            created_at=at,
            updated_at=at,
            required_documents=[],
            checks=[],
            pipeline_stage="start",
            next_run_at=at + timedelta(seconds=1.5),
            **_filled(cid, "Генеральный директор" if len(REGISTRY[cid][0]) == 10 else "Индивидуальный предприниматель"),
        )
        app.checks = [dict(c) for c in INITIAL_CHECKS]
        session.add(app)
        await session.flush()
        push_event(
            session,
            app,
            at=at,
            actor="client",
            actor_name=REGISTRY[cid][3],
            title="Заявка отправлена",
            to_status="SUBMITTED",
            tone="progress",
        )
        created += 1
    await session.commit()
    return created
