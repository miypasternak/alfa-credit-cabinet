from datetime import UTC, datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Application, ApplicationEvent


def now_utc() -> datetime:
    return datetime.now(UTC)


def aware(dt: datetime | None) -> datetime | None:
    """SQLite возвращает naive datetime — приводим к UTC."""
    return dt.replace(tzinfo=UTC) if dt is not None and dt.tzinfo is None else dt


def fmt_money(n: float) -> str:
    return f"{round(n):,}".replace(",", " ") + " ₽"


def push_event(
    session: AsyncSession,
    app: Application,
    *,
    actor: str,
    title: str,
    tone: str,
    notify: bool = False,
    actor_name: str | None = None,
    description: str | None = None,
    from_status: str | None = None,
    to_status: str | None = None,
    at: datetime | None = None,
) -> ApplicationEvent:
    ev = ApplicationEvent(
        application_id=app.id,
        company_id=app.company_id,
        at=at or now_utc(),
        actor=actor,
        actor_name=actor_name,
        title=title,
        description=description,
        from_status=from_status,
        to_status=to_status,
        tone=tone,
        notify=notify,
    )
    session.add(ev)
    return ev
