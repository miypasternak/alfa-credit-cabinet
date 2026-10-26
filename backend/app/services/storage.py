"""Хранилище файлов. Сейчас — локальный диск (том Docker); интерфейс позволяет заменить на S3/MinIO."""

import hashlib
import pathlib
import uuid

from fastapi import UploadFile

from app.core.config import get_settings
from app.core.errors import ApiError

ALLOWED = {
    ".pdf": "application/pdf",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".xls": "application/vnd.ms-excel",
}


async def save_upload(file: UploadFile, folder: str) -> tuple[str, int, str, str]:
    """Возвращает (путь, размер, sha256, content-type). Читает потоком и обрывает при превышении лимита."""
    s = get_settings()
    name = pathlib.Path(file.filename or "document").name
    ext = pathlib.Path(name).suffix.lower()
    if ext not in ALLOWED:
        raise ApiError(
            422,
            "file_type_not_allowed",
            f"Файл «{name}» не подходит: загрузите PDF, JPG, PNG или XLSX.",
            details={"file": "Неверный формат"},
        )
    limit = s.max_upload_mb * 1024 * 1024
    base = pathlib.Path(s.upload_dir) / folder
    base.mkdir(parents=True, exist_ok=True)
    path = base / f"{uuid.uuid4().hex}{ext}"
    digest = hashlib.sha256()
    size = 0
    with path.open("wb") as out:
        while chunk := await file.read(1024 * 1024):
            size += len(chunk)
            if size > limit:
                out.close()
                path.unlink(missing_ok=True)
                raise ApiError(
                    422,
                    "file_too_large",
                    f"Файл «{name}» больше {s.max_upload_mb} МБ — сожмите его или разделите на части.",
                    details={"file": f"Больше {s.max_upload_mb} МБ", "maxMb": s.max_upload_mb},
                )
            digest.update(chunk)
            out.write(chunk)
    if size == 0:
        path.unlink(missing_ok=True)
        raise ApiError(422, "file_empty", "Файл пустой.", details={"file": "Пустой файл"})
    return str(path), size, digest.hexdigest(), ALLOWED[ext]
