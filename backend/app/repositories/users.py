import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AuthEvent, User


class UserRepository:
    def __init__(self, session: AsyncSession):
        self.session = session

    async def get_by_email(self, email: str) -> User | None:
        return await self.session.scalar(select(User).where(User.email == email.strip().lower()))

    async def get_by_id(self, user_id: uuid.UUID) -> User | None:
        return await self.session.get(User, user_id)

    def add_auth_event(
        self, *, email: str, event: str, user_id: uuid.UUID | None, ip: str | None, user_agent: str | None
    ) -> None:
        self.session.add(
            AuthEvent(
                email=email.strip().lower(),
                event=event,
                user_id=user_id,
                ip=ip,
                user_agent=(user_agent or "")[:300] or None,
            )
        )
