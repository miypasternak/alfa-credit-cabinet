"""Демо-данные для базы: компании и пользователи из файлов сценариев (synthetic/clients/*.yaml).

ID встроенных персон фиксированы и совпадают с моком фронтенда (frontend/src/mocks/data/ids.ts).
"""

import uuid

from synthetic.loader import generated_files, load_files


def _build() -> tuple[list[dict], list[dict]]:
    companies: list[dict] = []
    users: dict[str, dict] = {}
    for g in generated_files():
        if g.company_id is None:
            continue
        companies.append({"id": g.company_id, **g.company_row()})
        if g.user:
            u = users.setdefault(
                g.user["email"],
                {
                    "id": g.user["id"],
                    "email": g.user["email"],
                    "full_name": g.user["full_name"],
                    "role": "client",
                    "members": [],
                },
            )
            u["members"].append((g.company_id, g.user["position"]))
    for s in load_files()[1]:
        users[s["email"]] = {**s, "members": []}
    return companies, list(users.values())


COMPANIES, USERS = _build()


def as_uuid(v: str) -> uuid.UUID:
    return uuid.UUID(v)
