"""Учётные записи: регистрация, вход, выход и данные текущего пользователя."""

import sqlite3

from fastapi import APIRouter, Depends, Request, Response, status

from .. import config
from ..database import connect, get_db, to_iso, utc_now
from ..errors import ApiError
from ..schemas import LoginIn, RegisterIn
from ..security import end_session, get_current_user, hash_password, start_session, verify_password

router = APIRouter(prefix="/api", tags=["Учётные записи"])


def public_user(row: sqlite3.Row) -> dict:
    """Данные пользователя, которые можно отдать в браузер. Хеша пароля здесь нет."""
    return {
        "id": row["id"],
        "name": row["name"],
        "email": row["email"],
        "phone": row["phone"] or "",
        "createdAt": row["created_at"],
    }


@router.post("/register", status_code=status.HTTP_201_CREATED, summary="Регистрация")
def register(data: RegisterIn, response: Response, conn: sqlite3.Connection = Depends(get_db)):
    taken = conn.execute("SELECT 1 FROM users WHERE email = ?", (data.email,)).fetchone()
    if taken:
        raise ApiError(409, "Не удалось зарегистрироваться.",
                       {"email": "Пользователь с такой почтой уже зарегистрирован. Попробуйте войти."})

    try:
        with conn:
            cursor = conn.execute(
                "INSERT INTO users (name, email, phone, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
                (data.name, data.email, data.phone or None, hash_password(data.password), to_iso(utc_now())),
            )
    except sqlite3.IntegrityError:
        # Почту успели занять между проверкой и вставкой
        raise ApiError(409, "Не удалось зарегистрироваться.",
                       {"email": "Пользователь с такой почтой уже зарегистрирован. Попробуйте войти."})

    user_id = cursor.lastrowid
    start_session(conn, response, user_id)   # после регистрации пользователь сразу вошёл
    row = conn.execute("SELECT id, name, email, phone, created_at FROM users WHERE id = ?", (user_id,)).fetchone()
    return {"user": public_user(row)}


@router.post("/login", summary="Вход")
def login(data: LoginIn, response: Response, conn: sqlite3.Connection = Depends(get_db)):
    row = conn.execute(
        "SELECT id, name, email, phone, created_at, password_hash FROM users WHERE email = ?",
        (data.email,),
    ).fetchone()

    # Проверяем пароль даже для несуществующей почты — см. комментарий в security.py
    if not verify_password(data.password, row["password_hash"] if row else None):
        # Не уточняем, что именно неверно: так нельзя узнать, зарегистрирована ли почта
        raise ApiError(401, "Неверная почта или пароль.")

    start_session(conn, response, row["id"])
    return {"user": public_user(row)}


@router.post("/logout", summary="Выход")
def logout(request: Request, response: Response, conn: sqlite3.Connection = Depends(get_db)):
    end_session(conn, request, response)
    return {"ok": True}


@router.get("/me", summary="Текущий пользователь")
def me(user: sqlite3.Row | None = Depends(get_current_user)):
    """Для гостя возвращает {"user": null}: страница по этому решает, что показать в шапке."""
    return {"user": public_user(user) if user else None}


def ensure_demo_account() -> None:
    """Создаёт тестовую учётную запись из переменных окружения RESTOFOOD_DEMO_*.

    Почта и пароль в коде и в базе из репозитория не хранятся: на сервере их
    задают в файле .env. Пароль проверяется теми же правилами, что и при
    регистрации, и хранится только в виде хеша. Если запись уже есть, пароль
    обновляется — так его можно сменить, просто поменяв .env.
    """
    demo = config.demo_account()
    if demo is None:
        return
    data = RegisterIn(name=demo["name"], email=demo["email"], phone="", password=demo["password"])

    conn = connect()
    try:
        with conn:
            conn.execute(
                "INSERT INTO users (name, email, phone, password_hash, created_at) VALUES (?, ?, NULL, ?, ?) "
                "ON CONFLICT (email) DO UPDATE SET name = excluded.name, password_hash = excluded.password_hash",
                (data.name, data.email, hash_password(data.password), to_iso(utc_now())),
            )
    finally:
        conn.close()
