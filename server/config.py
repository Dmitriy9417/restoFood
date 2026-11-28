"""Настройки сервера из переменных окружения.

В коде нет адресов, паролей и ключей: всё, что отличается у разработчика
и на сервере в интернете, задаётся переменными окружения (локально — по
умолчанию, в Docker — в файле .env, см. .env.example). Значения читаются
при каждом обращении, поэтому тесты могут подменять их через monkeypatch.

Переменные:
    RESTOFOOD_DB             путь к файлу базы SQLite
    RESTOFOOD_COOKIE_SECURE  1 — cookie сессии передаётся только по HTTPS
    RESTOFOOD_DEMO_EMAIL     почта тестовой учётной записи (необязательно)
    RESTOFOOD_DEMO_PASSWORD  её пароль
    RESTOFOOD_DEMO_NAME      имя в профиле, по умолчанию «Проверяющий»
"""

import os
from pathlib import Path

SERVER_DIR = Path(__file__).resolve().parent
DEFAULT_DB_PATH = SERVER_DIR / "data" / "restofood.db"


def _flag(name: str) -> bool:
    return os.environ.get(name, "").strip().lower() in {"1", "true", "yes", "on"}


def db_path() -> Path:
    return Path(os.environ.get("RESTOFOOD_DB") or DEFAULT_DB_PATH)


def cookie_secure() -> bool:
    return _flag("RESTOFOOD_COOKIE_SECURE")


def demo_account() -> dict | None:
    """Тестовая учётная запись для проверяющего или None, если она не задана."""
    email = os.environ.get("RESTOFOOD_DEMO_EMAIL", "").strip()
    password = os.environ.get("RESTOFOOD_DEMO_PASSWORD", "")
    if not email or not password:
        return None
    return {
        "name": os.environ.get("RESTOFOOD_DEMO_NAME", "").strip() or "Проверяющий",
        "email": email,
        "password": password,
    }
