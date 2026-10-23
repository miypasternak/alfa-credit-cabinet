"""Загрузка сценариев из файлов: встроенные персоны и (по желанию) дополнительные клиенты из папки."""

import os
from functools import lru_cache
from pathlib import Path

import yaml

from synthetic.generate import Generated, generate
from synthetic.spec import ClientSpec

CLIENTS_DIR = Path(__file__).parent / "clients"


def parse_document(text: str) -> list[ClientSpec]:
    """Файл сценария: один клиент или {clients: [...]}; YAML или JSON (JSON — частный случай YAML)."""
    data = yaml.safe_load(text)
    if isinstance(data, dict) and "clients" in data:
        items = data["clients"]
    elif isinstance(data, list):
        items = data
    else:
        items = [data]
    return [ClientSpec.model_validate(x) for x in items]


@lru_cache
def load_files() -> tuple[tuple[ClientSpec, ...], tuple[dict, ...]]:
    """Все клиенты из synthetic/clients/*.yaml (+ папка SYNTHETIC_CLIENTS_DIR, если задана) и сотрудники банка."""
    dirs = [CLIENTS_DIR]
    if extra := os.environ.get("SYNTHETIC_CLIENTS_DIR"):
        dirs.append(Path(extra))
    clients: list[ClientSpec] = []
    staff: list[dict] = []
    for d in dirs:
        for path in sorted(d.glob("*.y*ml")) if d.exists() else []:
            text = path.read_text(encoding="utf-8")
            data = yaml.safe_load(text) or {}
            staff += data.get("staff", []) if isinstance(data, dict) else []
            clients += parse_document(text) if data else []
    return tuple(clients), tuple(staff)


def generated_files() -> list[Generated]:
    return [generate(spec) for spec in load_files()[0]]
