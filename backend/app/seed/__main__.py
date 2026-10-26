"""Идемпотентная загрузка демо-данных: `python -m app.seed`.

Повторный запуск не создаёт дублей: записи ищутся по id/email/ИНН и обновляются.
Пароль демо-пользователей задаётся SEED_DEMO_PASSWORD (по умолчанию demo) и перезаписывается
только с флагом --reset-passwords — иначе смена пароля вручную сохранится.
"""

import argparse
import asyncio
import logging

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.logging import setup_logging
from app.core.security import hash_password
from app.db.session import dispose_engine, get_sessionmaker
from app.models import Company, CompanyMember, User
from app.seed.applications import seed_demo_applications
from app.seed.data import COMPANIES, USERS, as_uuid
from app.seed.news import seed_news

log = logging.getLogger("seed")


async def seed(session: AsyncSession, *, reset_passwords: bool = False) -> dict[str, int]:
    s = get_settings()
    created = {"companies": 0, "users": 0}

    for c in COMPANIES:
        row = await session.get(Company, as_uuid(c["id"]))
        if row is None:
            session.add(Company(**{**c, "id": as_uuid(c["id"])}))
            created["companies"] += 1
        else:
            for k, v in c.items():
                if k != "id":
                    setattr(row, k, v)
    await session.flush()

    demo_hash = hash_password(s.seed_demo_password.get_secret_value())
    for u in USERS:
        uid = as_uuid(u["id"])
        user = await session.get(User, uid) or await session.scalar(select(User).where(User.email == u["email"]))
        if user is None:
            user = User(id=uid, email=u["email"], password_hash=demo_hash)
            session.add(user)
            created["users"] += 1
        elif reset_passwords:
            user.password_hash = demo_hash
            user.failed_login_attempts = 0
            user.locked_until = None
        user.full_name = u["full_name"]
        user.role = u["role"]
        user.title = u.get("title")
        user.is_active = True
        await session.flush()

        wanted = {as_uuid(cid): pos for cid, pos in u["members"]}
        existing = {
            m.company_id: m
            for m in (await session.scalars(select(CompanyMember).where(CompanyMember.user_id == user.id))).all()
        }
        for cid, pos in wanted.items():
            if cid in existing:
                existing[cid].position = pos
            else:
                session.add(CompanyMember(user_id=user.id, company_id=cid, position=pos))
        for cid, m in existing.items():
            if cid not in wanted:
                await session.delete(m)

    await session.commit()
    return created


async def main() -> None:
    parser = argparse.ArgumentParser(description="Загрузка демо-пользователей и компаний")
    parser.add_argument(
        "--reset-passwords", action="store_true", help="сбросить пароли демо-пользователей на SEED_DEMO_PASSWORD"
    )
    args = parser.parse_args()
    s = get_settings()
    setup_logging(s.log_level)
    if not s.seed_demo_data:
        log.info("seed skipped: SEED_DEMO_DATA=false")
        return
    if s.app_env == "prod":
        log.warning("seed skipped: демо-данные не загружаются в prod")
        return
    async with get_sessionmaker()() as session:
        result = await seed(session, reset_passwords=args.reset_passwords)
        apps = await seed_demo_applications(session)
        news = await seed_news(session)
    log.info(
        f"seed done: создано компаний {result['companies']}, пользователей {result['users']}, "
        f"демо-заявок {apps}, материалов ленты {news}"
    )
    await dispose_engine()


if __name__ == "__main__":
    asyncio.run(main())
