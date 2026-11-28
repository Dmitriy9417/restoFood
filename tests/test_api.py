"""Проверка API: запуск — `python -m pytest` из папки проекта.

Каждый тест работает с отдельной временной базой, рабочая база не затрагивается.
"""

import sqlite3

import pytest
from fastapi.testclient import TestClient

PASSWORD = "secret123"


@pytest.fixture
def db_path(tmp_path, monkeypatch):
    path = tmp_path / "test.db"
    monkeypatch.setenv("RESTOFOOD_DB", str(path))
    return path


@pytest.fixture
def client(db_path):
    from server.main import app
    with TestClient(app) as test_client:
        yield test_client


def register(client, email="ivan@mail.ru", name="Иван", phone="89123456789"):
    return client.post("/api/register", json={"name": name, "email": email, "phone": phone, "password": PASSWORD})


def order_body(**changes):
    body = {
        "items": [{"dish_id": 1, "quantity": 2}],
        "name": "Иван",
        "phone": "+7 912 345-67-89",
        "address": "ул. Садовая, д. 5, кв. 12",
        "delivery_time": None,
        "payment": "card",
        "comment": "",
    }
    body.update(changes)
    return body


# ---------- Меню ----------

def test_menu_has_enough_dishes(client):
    dishes = client.get("/api/dishes").json()
    assert len(dishes) >= 15
    assert len(client.get("/api/categories").json()) == 7


def test_dish_filters_and_sort(client):
    asia = client.get("/api/dishes", params={"category": "asia"}).json()
    assert asia and all(dish["category"] == "asia" for dish in asia)

    cheap = client.get("/api/dishes", params={"max_price": 250, "sort": "price-asc"}).json()
    prices = [dish["price"] for dish in cheap]
    assert prices == sorted(prices) and max(prices) <= 250

    found = client.get("/api/dishes", params={"q": "пИцЦа"}).json()
    assert [dish["id"] for dish in found] == [1]

    assert all(d["veg"] for d in client.get("/api/dishes", params={"veg": "true"}).json())


def test_bad_filter_values(client):
    response = client.get("/api/dishes", params={"min_price": 500, "max_price": 100})
    assert response.status_code == 422 and "max_price" in response.json()["errors"]
    assert client.get("/api/dishes", params={"sort": "id; DROP TABLE dishes"}).status_code == 422
    assert client.get("/api/dishes", params={"category": "nope"}).status_code == 422


def test_sql_injection_in_search_is_just_text(client):
    response = client.get("/api/dishes", params={"q": "' OR 1=1 --"})
    assert response.status_code == 200 and response.json() == []
    assert len(client.get("/api/dishes").json()) >= 15   # таблица на месте


def test_dish_by_id(client):
    dish = client.get("/api/dishes/5").json()
    assert dish["name"] == "Рамен с курицей"
    assert dish["ingredients"] and len(dish["related"]) == 3
    assert client.get("/api/dishes/999").status_code == 404
    assert client.get("/api/dishes/abc").status_code == 422


# ---------- Регистрация и вход ----------

def test_register_stores_only_hash(client, db_path):
    response = register(client)
    assert response.status_code == 201
    user = response.json()["user"]
    assert user["phone"] == "+7 (912) 345-67-89" and "password" not in str(user)

    with sqlite3.connect(db_path) as conn:
        stored = conn.execute("SELECT password_hash FROM users").fetchone()[0]
    assert stored != PASSWORD and stored.startswith("$2")


def test_register_validation_and_duplicate(client):
    weak = client.post("/api/register", json={"name": "И", "email": "bad", "password": "short"})
    assert weak.status_code == 422
    assert set(weak.json()["errors"]) == {"name", "email", "password"}

    register(client)
    client.cookies.clear()
    duplicate = register(client, email="IVAN@mail.ru")
    assert duplicate.status_code == 409 and "email" in duplicate.json()["errors"]


def test_login_logout_and_me(client):
    register(client)
    client.cookies.clear()
    assert client.get("/api/me").json() == {"user": None}

    assert client.post("/api/login", json={"email": "ivan@mail.ru", "password": "wrong123"}).status_code == 401
    assert client.post("/api/login", json={"email": "nobody@mail.ru", "password": PASSWORD}).status_code == 401

    response = client.post("/api/login", json={"email": "Ivan@Mail.ru", "password": PASSWORD})
    assert response.status_code == 200
    cookie = response.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=lax" in cookie
    assert client.get("/api/me").json()["user"]["email"] == "ivan@mail.ru"

    client.post("/api/logout")
    assert client.get("/api/me").json() == {"user": None}


def test_forged_session_cookie_is_rejected(client):
    client.cookies.set("restofood_session", "fake-token")
    assert client.get("/api/me").json() == {"user": None}
    assert client.get("/api/orders").status_code == 401


# ---------- Заказы ----------

def test_orders_require_login(client):
    assert client.post("/api/orders", json=order_body()).status_code == 401
    assert client.get("/api/orders").status_code == 401


def test_create_order_uses_server_prices(client):
    register(client)
    response = client.post("/api/orders", json=order_body())
    assert response.status_code == 201
    order = response.json()
    assert order["id"] >= 1001
    assert order["itemsTotal"] == 2 * 590 and order["deliveryPrice"] == 0 and order["total"] == 1180
    assert order["status"] == "accepted" and order["steps"][0]["state"] == "current"

    small = client.post("/api/orders", json=order_body(items=[{"dish_id": 14, "quantity": 1}])).json()
    assert small["deliveryPrice"] == 199 and small["total"] == 190 + 199

    # Лишние поля (например, своя цена) сервер не принимает
    assert client.post("/api/orders", json=order_body(price=1)).status_code == 422

    mine = client.get("/api/orders").json()
    assert [o["id"] for o in mine] == [small["id"], order["id"]]


def test_order_validation(client):
    register(client)
    bad = client.post("/api/orders", json=order_body(
        items=[], phone="123", address="дом", delivery_time="03:00", payment="crypto"))
    assert bad.status_code == 422
    assert {"items", "phone", "address", "delivery_time", "payment"} <= set(bad.json()["errors"])

    unknown = client.post("/api/orders", json=order_body(items=[{"dish_id": 999, "quantity": 1}]))
    assert unknown.status_code == 422 and "999" in unknown.json()["errors"]["items"]

    too_many = client.post("/api/orders", json=order_body(items=[{"dish_id": 1, "quantity": 21}]))
    assert too_many.status_code == 422


def test_cannot_see_other_users_order(client):
    register(client)
    order_id = client.post("/api/orders", json=order_body()).json()["id"]

    client.post("/api/logout")
    register(client, email="petr@mail.ru", name="Пётр")
    assert client.get(f"/api/orders/{order_id}").status_code == 404
    assert client.get("/api/orders").json() == []


def test_order_status_moves_forward(client, db_path):
    register(client)
    order_id = client.post("/api/orders", json=order_body()).json()["id"]

    with sqlite3.connect(db_path) as conn:
        conn.execute("UPDATE orders SET created_at = '2020-01-01T00:00:00Z' WHERE id = ?", (order_id,))
    order = client.get(f"/api/orders/{order_id}").json()
    assert order["status"] == "delivered"
    assert all(step["state"] == "done" for step in order["steps"])


# ---------- Обратная связь ----------

def test_feedback(client):
    body = {"name": "Анна", "email": "anna@mail.ru", "topic": "review",
            "order_number": "", "message": "Очень вкусный рамен!", "agree": True}
    assert client.post("/api/feedback", json=body).status_code == 201

    bad = client.post("/api/feedback", json={**body, "topic": "order", "agree": False})
    assert bad.status_code == 422 and {"order_number", "agree"} <= set(bad.json()["errors"])


# ---------- Раздача файлов ----------

def test_pages_served_and_server_files_hidden(client):
    assert client.get("/").status_code == 200
    catalog = client.get("/catalog")
    assert catalog.status_code == 200 and "<h1>" in catalog.text
    assert client.head("/").status_code == 200 and client.head("/cart").status_code == 200
    assert client.get("/js/common.js").status_code == 200
    for path in ("/server/main.py", "/server/data/restofood.db", "/requirements.txt",
                 "/README.md", "/js/../server/main.py", "/nope.html", "/nope", "/index", "/404"):
        assert client.get(path).status_code == 404, path


def test_old_html_addresses_redirect(client):
    for old, new in (("/catalog.html", "/catalog"), ("/index.html", "/"),
                     ("/dish.html?id=5", "/dish?id=5"), ("/login.html?next=cart", "/login?next=cart")):
        response = client.get(old, follow_redirects=False)
        assert response.status_code == 301 and response.headers["location"] == new, old
    assert client.get("/404.html", follow_redirects=False).status_code == 404
    assert client.get("/api/unknown").json()["detail"] == "Такого адреса в API нет."


# ---------- Настройки из окружения (ПР 4) ----------

def test_demo_account_from_environment(db_path, monkeypatch):
    monkeypatch.setenv("RESTOFOOD_DEMO_EMAIL", "Demo@RestoFood.ru")
    monkeypatch.setenv("RESTOFOOD_DEMO_PASSWORD", "check2026")
    from server.main import app
    with TestClient(app) as client:
        response = client.post("/api/login", json={"email": "demo@restofood.ru", "password": "check2026"})
        assert response.status_code == 200 and response.json()["user"]["name"] == "Проверяющий"

    # Повторный запуск с новым паролем: запись не дублируется, пароль меняется
    monkeypatch.setenv("RESTOFOOD_DEMO_PASSWORD", "newpass2026")
    with TestClient(app) as client:
        assert client.post("/api/login", json={"email": "demo@restofood.ru", "password": "check2026"}).status_code == 401
        assert client.post("/api/login", json={"email": "demo@restofood.ru", "password": "newpass2026"}).status_code == 200
    with sqlite3.connect(db_path) as conn:
        assert conn.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 1


def test_no_demo_account_by_default(client, db_path):
    with sqlite3.connect(db_path) as conn:
        assert conn.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0


def test_secure_cookie_flag(client, monkeypatch):
    register(client)
    assert "secure" not in client.post("/api/logout").headers["set-cookie"].lower()

    monkeypatch.setenv("RESTOFOOD_COOKIE_SECURE", "1")
    response = client.post("/api/login", json={"email": "ivan@mail.ru", "password": PASSWORD})
    assert "secure" in response.headers["set-cookie"].lower()
