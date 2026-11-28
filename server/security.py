"""Пароли и сессии.

Пароль хешируется готовой библиотекой bcrypt: она сама добавляет случайную
соль и намеренно медленная, поэтому перебор паролей по украденной базе
занимает очень много времени. Свой алгоритм хеширования не пишем.
"""

import hashlib
import secrets
import sqlite3
from datetime import timedelta

import bcrypt
from fastapi import Depends, HTTPException, Request, Response, status

from . import config
from .database import from_iso, get_db, to_iso, utc_now

SESSION_COOKIE = "restofood_session"
SESSION_LIFETIME = timedelta(days=7)

# Хеш для несуществующего пользователя: при входе с чужой почтой сервер
# всё равно тратит время на проверку, и по скорости ответа нельзя понять,
# зарегистрирована ли почта.
_DUMMY_HASH = bcrypt.hashpw(b"not-a-real-password", bcrypt.gensalt()).decode()


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("ascii")


def verify_password(password: str, password_hash: str | None) -> bool:
    candidate = (password_hash or _DUMMY_HASH).encode("ascii")
    try:
        matches = bcrypt.checkpw(password.encode("utf-8"), candidate)
    except ValueError:
        return False
    return matches and password_hash is not None


def _hash_token(token: str) -> str:
    # В базе хранится не сам токен, а его хеш: утечка базы не даёт войти под чужой сессией.
    return hashlib.sha256(token.encode("ascii")).hexdigest()


def start_session(conn: sqlite3.Connection, response: Response, user_id: int) -> None:
    token = secrets.token_urlsafe(32)
    now = utc_now()
    with conn:
        conn.execute(
            "INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
            (_hash_token(token), user_id, to_iso(now), to_iso(now + SESSION_LIFETIME)),
        )
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=int(SESSION_LIFETIME.total_seconds()),
        httponly=True,    # cookie недоступна из JavaScript
        samesite="lax",   # не отправляется при запросах с чужих сайтов
        secure=config.cookie_secure(),   # на сайте с HTTPS — только по защищённому соединению
        path="/",
    )


def end_session(conn: sqlite3.Connection, request: Request, response: Response) -> None:
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        with conn:
            conn.execute("DELETE FROM sessions WHERE token_hash = ?", (_hash_token(token),))
    response.delete_cookie(SESSION_COOKIE, path="/", httponly=True, samesite="lax",
                           secure=config.cookie_secure())


def get_current_user(request: Request, conn: sqlite3.Connection = Depends(get_db)) -> sqlite3.Row | None:
    """Пользователь текущей сессии или None для гостя."""
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        return None

    row = conn.execute(
        """
        SELECT users.id, users.name, users.email, users.phone, users.created_at, sessions.expires_at
        FROM sessions JOIN users ON users.id = sessions.user_id
        WHERE sessions.token_hash = ?
        """,
        (_hash_token(token),),
    ).fetchone()

    if row is None or from_iso(row["expires_at"]) <= utc_now():
        return None
    return row


def require_user(user: sqlite3.Row | None = Depends(get_current_user)) -> sqlite3.Row:
    """Зависимость для обработчиков, доступных только после входа.

    Проверка выполняется на сервере: даже если отправить запрос в обход
    интерфейса, без действующей сессии он получит ответ 401.
    """
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Войдите в аккаунт, чтобы продолжить.")
    return user
