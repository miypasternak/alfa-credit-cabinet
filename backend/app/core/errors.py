"""Единый формат ошибок API: {"code", "message", "details"} — как ждёт фронтенд."""

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger(__name__)


class ApiError(Exception):
    def __init__(
        self, status: int, code: str, message: str, details: Any = None, headers: dict[str, str] | None = None
    ):
        self.status = status
        self.code = code
        self.message = message
        self.details = details
        self.headers = headers


def _body(code: str, message: str, details: Any = None) -> dict[str, Any]:
    body: dict[str, Any] = {"code": code, "message": message}
    if details is not None:
        body["details"] = details
    return body


def _ru_message(field: str, err_type: str, msg: str = "") -> str:
    if field == "email" and err_type in ("value_error", "string_type"):
        return "Введите корректный email"
    if err_type == "value_error" and msg.startswith("Value error, "):
        return msg.removeprefix("Value error, ")  # своё сообщение валидатора — уже по-русски
    if err_type in ("less_than_equal", "less_than"):
        return "Слишком большое значение"
    if err_type in ("greater_than_equal", "greater_than"):
        return "Слишком маленькое значение"
    if err_type in ("missing", "string_too_short"):
        return "Обязательное поле"
    if err_type == "string_too_long":
        return "Слишком длинное значение"
    if err_type == "json_invalid":
        return "Некорректный JSON"
    return "Некорректное значение"


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api_error(_: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse(_body(exc.code, exc.message, exc.details), status_code=exc.status, headers=exc.headers)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError) -> JSONResponse:
        details: dict[str, str] = {}
        for err in exc.errors():
            field = str(err["loc"][-1]) if err.get("loc") else "body"
            details.setdefault(field, _ru_message(field, err.get("type", ""), str(err.get("msg", ""))))
        return JSONResponse(_body("validation_error", "Проверьте введённые данные.", details), status_code=422)

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = {404: "not_found", 405: "method_not_allowed"}.get(exc.status_code, "http_error")
        return JSONResponse(_body(code, str(exc.detail)), status_code=exc.status_code)

    @app.exception_handler(Exception)
    async def _unhandled(_: Request, exc: Exception) -> JSONResponse:
        log.exception("unhandled_error", exc_info=exc)
        return JSONResponse(_body("internal", "Внутренняя ошибка. Мы уже разбираемся."), status_code=500)
