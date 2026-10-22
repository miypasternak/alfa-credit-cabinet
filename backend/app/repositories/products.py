from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Product


class ProductRepository:
    def __init__(self, session: AsyncSession):
        self.session = session

    async def list_active(self) -> list[Product]:
        return list(await self.session.scalars(select(Product).where(Product.is_active).order_by(Product.sort_order)))

    async def get(self, code: str) -> Product | None:
        return await self.session.get(Product, code)
