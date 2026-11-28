"""Подключение к SQLite и создание базы при первом запуске.

Все запросы в проекте параметризованные: значения передаются вторым
аргументом execute() и подставляются вместо знаков «?», а не склеиваются
с текстом запроса. Так пользовательский ввод не может изменить сам запрос.
"""

import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from . import config
from .config import SERVER_DIR
from .seed import seed_database

SCHEMA_PATH = SERVER_DIR / "schema.sql"

# Номера заказов начинаются с 1001, чтобы они выглядели как настоящие.
FIRST_ORDER_NUMBER = 1001


def get_db_path() -> Path:
    # Файл базы задаётся переменной окружения RESTOFOOD_DB (см. config.py)
    return config.db_path()


def connect() -> sqlite3.Connection:
    conn = sqlite3.connect(get_db_path(), check_same_thread=False)
    conn.row_factory = sqlite3.Row          # строки доступны по имени столбца: row["name"]
    conn.execute("PRAGMA foreign_keys = ON")  # SQLite проверяет внешние ключи только с этой настройкой
    # Встроенные lower() и NOCASE в SQLite понимают только латиницу,
    # поэтому для поиска и сортировки по-русски регистрируем свои функции.
    conn.create_function("ru_lower", 1, _ru_lower, deterministic=True)
    conn.create_collation("RU_NOCASE", _ru_compare)
    return conn


def _ru_lower(value):
    return value.lower() if isinstance(value, str) else value


def _ru_compare(left: str, right: str) -> int:
    left_key = left.lower().replace("ё", "е")
    right_key = right.lower().replace("ё", "е")
    return (left_key > right_key) - (left_key < right_key)


def init_db() -> None:
    """Создаёт таблицы и наполняет меню, если база новая."""
    path = get_db_path()
    path.parent.mkdir(parents=True, exist_ok=True)

    conn = connect()
    try:
        conn.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))
        with conn:
            seed_database(conn)
            conn.execute(
                "INSERT INTO sqlite_sequence (name, seq) "
                "SELECT 'orders', ? WHERE NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'orders')",
                (FIRST_ORDER_NUMBER - 1,),
            )
    finally:
        conn.close()


def get_db():
    """Зависимость FastAPI: отдельное соединение на каждый запрос."""
    conn = connect()
    try:
        yield conn
    finally:
        conn.close()


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def to_iso(moment: datetime) -> str:
    """Дата в UTC в формате ISO 8601: 2026-11-28T11:30:00Z."""
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def from_iso(value: str) -> datetime:
    return datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
