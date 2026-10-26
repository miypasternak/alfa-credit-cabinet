import uuid
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.models import Loan, User
from app.repositories.companies import CompanyRepository
from app.schemas.application import LoanOut
from app.services.events import aware


def loan_out(loan: Loan, now: datetime | None = None) -> LoanOut:
    """Остаток и ближайший платёж — по графику на текущую дату (платежи списываются по графику)."""
    now = now or datetime.now(UTC)
    paid = [r for r in loan.schedule if datetime.fromisoformat(r["date"]).replace(tzinfo=UTC) < now]
    upcoming = next((r for r in loan.schedule if datetime.fromisoformat(r["date"]).replace(tzinfo=UTC) >= now), None)
    return LoanOut(
        id=loan.id,
        application_id=loan.application_id,
        company_id=loan.company_id,
        contract_number=loan.contract_number,
        product_code=loan.product_code,
        product_title=loan.product_title,
        amount=loan.amount,
        term_months=loan.term_months,
        rate=loan.rate,
        monthly_payment=loan.monthly_payment,
        signed_at=aware(loan.signed_at),
        issued_at=aware(loan.issued_at),
        signature_id=loan.signature_id,
        document_hash=loan.document_hash,
        outstanding=paid[-1]["balance"] if paid else loan.amount,
        next_payment_date=(upcoming or loan.schedule[-1])["date"],
        next_payment_amount=upcoming["payment"] if upcoming else 0,
        schedule=loan.schedule,
    )


async def list_for_company(session: AsyncSession, user: User, company_id: uuid.UUID) -> list[LoanOut]:
    if await CompanyRepository(session).membership(user.id, company_id) is None:
        raise ApiError(404, "not_found", "Компания не найдена.")
    rows = await session.scalars(select(Loan).where(Loan.company_id == company_id).order_by(Loan.issued_at.desc()))
    return [loan_out(x) for x in rows]


async def get(session: AsyncSession, user: User, loan_id: uuid.UUID) -> LoanOut:
    loan = await session.get(Loan, loan_id)
    if loan is None or await CompanyRepository(session).membership(user.id, loan.company_id) is None:
        raise ApiError(404, "not_found", "Кредит не найден.")
    return loan_out(loan)
