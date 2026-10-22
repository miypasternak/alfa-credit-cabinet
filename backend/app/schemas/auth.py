import uuid
from datetime import datetime
from typing import Literal

from pydantic import EmailStr, Field

from app.schemas.common import CamelModel


class LoginRequest(CamelModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class UserOut(CamelModel):
    id: uuid.UUID
    email: str
    full_name: str
    role: Literal["client", "analyst"]
    title: str | None = None


class CompanyShortOut(CamelModel):
    id: uuid.UUID
    name: str
    inn: str
    legal_form: Literal["ООО", "ИП", "АО"]
    okved: str
    okved_name: str
    segment: Literal["micro", "small", "medium"]
    region: str
    position: str


class SessionOut(CamelModel):
    """Совпадает с типом Session во frontend/src/api/types.ts."""

    token: str
    expires_at: datetime
    user: UserOut
    companies: list[CompanyShortOut]
