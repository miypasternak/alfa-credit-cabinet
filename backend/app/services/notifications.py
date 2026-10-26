"""Уведомления внутри продукта (вместо СМС и почты): это события заявок, помеченные notify."""

from datetime import UTC, datetime

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Application, ApplicationEvent, CompanyMember, NotificationRead, User
from app.schemas.application import NotificationOut
from app.services.events import aware, now_utc

EPOCH = datetime(1970, 1, 1, tzinfo=UTC)


async def list_for(session: AsyncSession, user: User) -> list[NotificationOut]:
    read = await session.get(NotificationRead, user.id)
    read_at = aware(read.read_at) if read else EPOCH
    q = select(ApplicationEvent, Application.number, Application.company_id).join(
        Application, Application.id == ApplicationEvent.application_id
    )
    if user.role == "analyst":
        q = q.where(
            or_(
                ApplicationEvent.to_status == "MANUAL_REVIEW",
                (ApplicationEvent.actor == "client") & ApplicationEvent.title.like("Документы%"),
            )
        )
    else:
        companies = select(CompanyMember.company_id).where(CompanyMember.user_id == user.id)
        q = q.where(
            ApplicationEvent.notify.is_(True),
            ApplicationEvent.company_id.in_(companies),
            Application.archived_at.is_(None),  # по удалённым из списка заявкам уведомлений не показываем
        )
    rows = (await session.execute(q.order_by(ApplicationEvent.at.desc(), ApplicationEvent.id.desc()).limit(30))).all()
    out: list[NotificationOut] = []
    for e, number, _ in rows:
        at = aware(e.at)
        if user.role == "analyst":
            app = await session.get(Application, e.application_id)
            title = f"{app.company.name}: {e.title.lower()}"
        else:
            title = f"Заявка №{number}: {e.title.lower()}"
        out.append(
            NotificationOut(
                id=str(e.id),
                at=at,
                title=title,
                body=e.description or "",
                tone=e.tone,
                application_id=e.application_id,
                read=at <= read_at,
            )
        )
    return out


async def read_all(session: AsyncSession, user: User) -> None:
    row = await session.get(NotificationRead, user.id)
    if row is None:
        session.add(NotificationRead(user_id=user.id, read_at=now_utc()))
    else:
        row.read_at = now_utc()
    await session.commit()
