"""Структурированные JSON-логи с request_id и маскированием персональных данных."""

import json
import logging
import re
import sys
import time
import uuid
from contextvars import ContextVar

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

from app.core.metrics import observe_request

request_id_var: ContextVar[str] = ContextVar("request_id", default="-")

_EMAIL = re.compile(r"([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*(@[A-Za-z0-9.-]+)")
_INN = re.compile(r"\b(\d{2})\d{6,8}(\d{2})\b")


def mask_pii(text: str) -> str:
    """a***@demo.ru, 77******63 — в логи не попадают полные email и ИНН."""
    return _INN.sub(r"\1******\2", _EMAIL.sub(r"\1***\2", text))


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload = {
            "ts": self.formatTime(record, "%Y-%m-%dT%H:%M:%S"),
            "level": record.levelname,
            "logger": record.name,
            "msg": mask_pii(record.getMessage()),
            "request_id": request_id_var.get(),
        }
        for key in (
            "method",
            "path",
            "status",
            "duration_ms",
            "user_id",
            "event",
            "intent",
            "mode",
            "latency_ms",
            "source",
            "error",
        ):
            if hasattr(record, key):
                payload[key] = getattr(record, key)
        if record.exc_info:
            payload["exc"] = mask_pii(self.formatException(record.exc_info))
        return json.dumps(payload, ensure_ascii=False)


def setup_logging(level: str) -> None:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.handlers[:] = [handler]
    root.setLevel(level)
    logging.getLogger("uvicorn.access").disabled = True  # свой access-лог ниже
    logging.getLogger("httpx").setLevel(logging.WARNING)  # без строки на каждый внешний запрос


class RequestContextMiddleware(BaseHTTPMiddleware):
    """Проставляет X-Request-ID (берёт от nginx или генерирует) и пишет access-лог."""

    async def dispatch(self, request: Request, call_next) -> Response:
        rid = request.headers.get("X-Request-ID") or uuid.uuid4().hex
        token = request_id_var.set(rid)
        start = time.perf_counter()
        try:
            response = await call_next(request)
            response.headers["X-Request-ID"] = rid
            route = request.scope.get("route")
            # шаблон маршрута (/api/v1/applications/{app_id}), а не путь — иначе метрика разрастётся по id
            observe_request(request.method, getattr(route, "path", "unmatched"), response.status_code, start)
            logging.getLogger("access").info(
                "request",
                extra={
                    "method": request.method,
                    "path": request.url.path,
                    "status": response.status_code,
                    "duration_ms": round((time.perf_counter() - start) * 1000, 1),
                },
            )
            return response
        finally:
            request_id_var.reset(token)
