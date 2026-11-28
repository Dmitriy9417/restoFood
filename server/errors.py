"""Единый формат ошибок API.

Любая ошибка возвращается в виде JSON:
    {"detail": "Общее сообщение", "errors": {"имя_поля": "Что исправить"}}
Поле errors есть, только если ошибка относится к конкретным полям формы —
тогда страница показывает сообщение рядом с нужным полем.
"""

from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from .schemas import GENERIC_ERRORS


class ApiError(Exception):
    def __init__(self, status_code: int, detail: str, errors: dict[str, str] | None = None):
        self.status_code = status_code
        self.detail = detail
        self.errors = errors or {}


def error_response(status_code: int, detail: str, errors: dict[str, str] | None = None) -> JSONResponse:
    body: dict = {"detail": detail}
    if errors:
        body["errors"] = errors
    return JSONResponse(body, status_code=status_code)


async def api_error_handler(request: Request, exc: ApiError) -> JSONResponse:
    return error_response(exc.status_code, exc.detail, exc.errors)


def _readable_message(error: dict) -> str:
    if error["type"] == "value_error":
        return str(error["ctx"]["error"])          # текст из наших проверок в schemas.py
    template = GENERIC_ERRORS.get(error["type"], error["msg"])
    try:
        return template.format(**error.get("ctx", {}))
    except (KeyError, IndexError):
        return template


async def validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    """Ошибки проверки данных → 422 с сообщением для каждого поля."""
    errors: dict[str, str] = {}
    from_body = False
    for error in exc.errors():
        location = error["loc"]
        from_body = from_body or location[0] == "body"
        field = str(location[1]) if len(location) > 1 else str(location[0])
        errors.setdefault(field, _readable_message(error))

    detail = "Проверьте правильность заполнения формы." if from_body else "Неверные параметры запроса."
    return error_response(422, detail, errors)
