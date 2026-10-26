import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Company, CompanyMember


class CompanyRepository:
    def __init__(self, session: AsyncSession):
        self.session = session

    async def membership(self, user_id: uuid.UUID, company_id: uuid.UUID) -> CompanyMember | None:
        return await self.session.scalar(
            select(CompanyMember).where(CompanyMember.user_id == user_id, CompanyMember.company_id == company_id)
        )

    async def get(self, company_id: uuid.UUID) -> Company | None:
        return await self.session.get(Company, company_id)
