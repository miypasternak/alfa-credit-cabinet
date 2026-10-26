import uuid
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
    history: list[ChatTurn] = Field(
        default_factory=list,
        max_length=10,
        description="Устарело и не используется: историю диалога сервер берёт из сохранённой переписки",
        deprecated=True,
    )


class AssistantReplyOut(CamelModel):
    message: str
    recommendation: RecommendationOut | None = None
    suggestions: list[str]
    mode: Literal["llm", "rules"]
    created_at: datetime | None = Field(default=None, description="Когда ответ сохранён в переписке")
    question: str | None = Field(
        default=None, description="Вопрос так, как он сохранён в переписке: номера карт и документов скрыты"
    )
    fallback_reason: Literal["timeout", "unavailable", "guard", "empty", "cooldown"] | None = Field(
        default=None,
        description="Почему ответ в базовом режиме, хотя модель подключена: не успела, недоступна, "
        "выдумала цифру, пустой ответ, пауза после сбоя",
    )


class AssistantMessageOut(CamelModel):
    id: uuid.UUID
    role: Literal["user", "assistant"]
    text: str
    mode: Literal["llm", "rules"] | None = None
    fallback_reason: str | None = None
    recommendation: RecommendationOut | None = None
    created_at: datetime


class AssistantHistoryOut(CamelModel):
    messages: list[AssistantMessageOut] = Field(description="Старые сначала, не больше 50")
    suggestions: list[str] = Field(description="Подсказки из последнего ответа помощника (пусто — по умолчанию)")


class AssistantLastCallOut(CamelModel):
    at: datetime
    ok: bool
    latency_ms: int
    reason: str | None = None


class AssistantStatusOut(CamelModel):
    enabled: bool = Field(description="Модель подключена (задан ASSISTANT_LLM_BASE_URL); false — режим правил")
    model: str | None = None
    where: Literal["docker", "host", "custom"] | None = Field(
        default=None, description="docker — Ollama в нашем compose, host — на самом компьютере, custom — свой сервер"
    )
    timeout_s: float | None = None
    cooldown_s: int = Field(0, description="Сколько секунд модель не вызывается после сбоя")
    last_call: AssistantLastCallOut | None = None


class AssistantCheckOut(CamelModel):
    ok: bool
    latency_ms: int
    reason: str | None = None
    message: str
