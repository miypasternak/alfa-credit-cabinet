from datetime import datetime
from typing import Literal

from pydantic import Field

from app.schemas.catalog import ProductCode, Purpose, RecommendationOut
from app.schemas.common import CamelModel

FeedKind = Literal["event", "tip", "news"]
FeedCategory = Literal["Заявка", "Для вас", "Ставки", "Господдержка", "Налоги", "Отрасль", "Финграмотность"]
NewsCategory = Literal["Ставки", "Господдержка", "Налоги", "Отрасль", "Финграмотность"]
Segment = Literal["micro", "small", "medium"]


class FeedLink(CamelModel):
    label: str = Field(min_length=1, max_length=100)
    # только внутренние ссылки кабинета — чтобы в ленту нельзя было подложить внешний URL
    to: str = Field(pattern=r"^/app/[A-Za-z0-9/_\-?=&]*$", max_length=200)


class FeedItemOut(CamelModel):
    id: str
    kind: FeedKind
    category: FeedCategory
    title: str
    body: str
    published_at: datetime
    reason: str = Field(description="Почему клиент видит карточку — прозрачность персонализации")
    score: float
    link: FeedLink | None = None
    # можно ли скрыть: события по заявкам и напоминание о платеже скрыть нельзя (пропуск платежа — просрочка)
    hideable: bool = True


# ---------------------------------------------------------------- редакция ленты (аналитик / контент)


class NewsIn(CamelModel):
    id: str = Field(pattern=r"^[a-z0-9\-]{3,64}$")
    category: NewsCategory
    title: str = Field(min_length=5, max_length=300)
    body: str = Field(min_length=10, max_length=2000)
    published_at: datetime | None = None
    okved: list[str] | None = None
    okved_label: str | None = Field(default=None, max_length=200)
    segments: list[Segment] | None = None
    regions: list[str] | None = None
    products: list[ProductCode] | None = None
    purposes: list[Purpose] | None = None
    link: FeedLink | None = None


class NewsPatch(CamelModel):
    title: str | None = Field(default=None, min_length=5, max_length=300)
    body: str | None = Field(default=None, min_length=10, max_length=2000)
    is_active: bool | None = None


class NewsOut(NewsIn):
    published_at: datetime  # type: ignore[assignment]
    is_active: bool


# ---------------------------------------------------------------- помощник


class AssistantContext(CamelModel):
    page: str | None = Field(default=None, max_length=200)
    application_id: str | None = None


class ChatTurn(CamelModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=2000)


class AssistantRequest(CamelModel):
    company_id: str
    message: str = Field(min_length=1, max_length=1000)
    context: AssistantContext | None = None
    # последние реплики диалога (до 10) — для уточнений вроде «А если на 2 года?»; сервер их не хранит
    history: list[ChatTurn] = Field(default_factory=list, max_length=10)


class AssistantReplyOut(CamelModel):
    message: str
    recommendation: RecommendationOut | None = None
    suggestions: list[str]
    mode: Literal["llm", "rules"]
