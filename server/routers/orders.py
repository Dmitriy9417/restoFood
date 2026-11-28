"""Заказы. Все обработчики доступны только после входа (зависимость require_user)."""

import json
import sqlite3
from datetime import timedelta

from fastapi import APIRouter, Depends, Path, status

from ..database import from_iso, get_db, to_iso, utc_now
from ..errors import ApiError
from ..schemas import OrderIn
from ..security import require_user

router = APIRouter(prefix="/api/orders", tags=["Заказы"])

FREE_DELIVERY_FROM = 1000
DELIVERY_PRICE = 199
DELIVERY_MINUTES = 45

# Этапы заказа и через сколько секунд после оформления наступает каждый.
# Кухни и курьеров в учебном проекте нет, поэтому сервер сам переводит
# заказ на следующий этап по времени и сохраняет новый статус в базе.
STATUS_FLOW = [
    ("accepted", "Принят", 0),
    ("cooking", "Готовится", 30),
    ("delivering", "Передан курьеру", 120),
    ("delivered", "Доставлен", 240),
]
STATUS_CODES = [code for code, _, _ in STATUS_FLOW]


def refresh_status(conn: sqlite3.Connection, order: sqlite3.Row) -> str:
    """Переводит заказ на этап, который должен быть сейчас, и возвращает его код."""
    elapsed = (utc_now() - from_iso(order["created_at"])).total_seconds()
    expected = [code for code, _, delay in STATUS_FLOW if elapsed >= delay][-1]

    # Статус может только двигаться вперёд
    if STATUS_CODES.index(expected) > STATUS_CODES.index(order["status"]):
        with conn:
            conn.execute("UPDATE orders SET status = ? WHERE id = ?", (expected, order["id"]))
        return expected
    return order["status"]


def order_details(conn: sqlite3.Connection, order: sqlite3.Row) -> dict:
    current = refresh_status(conn, order)
    current_index = STATUS_CODES.index(current)
    created = from_iso(order["created_at"])

    items = conn.execute(
        """
        SELECT oi.dish_id, d.name, d.image, oi.price, oi.quantity
        FROM order_items oi JOIN dishes d ON d.id = oi.dish_id
        WHERE oi.order_id = ?
        ORDER BY d.name COLLATE RU_NOCASE
        """,
        (order["id"],),
    ).fetchall()

    steps = []
    for index, (code, title, delay) in enumerate(STATUS_FLOW):
        reached = index <= current_index
        steps.append({
            "code": code,
            "title": title,
            "time": to_iso(created + timedelta(seconds=delay)) if reached else None,
            "state": "done" if index < current_index or code == "delivered" and reached
                     else "current" if index == current_index else "pending",
        })

    return {
        "id": order["id"],
        "status": current,
        "statusTitle": STATUS_FLOW[current_index][1],
        "steps": steps,
        "createdAt": order["created_at"],
        "expectedAt": to_iso(created + timedelta(minutes=DELIVERY_MINUTES)),
        "deliveryTime": order["delivery_time"],
        "name": order["customer_name"],
        "phone": order["phone"],
        "address": order["address"],
        "payment": order["payment"],
        "comment": order["comment"],
        "itemsTotal": order["items_total"],
        "deliveryPrice": order["delivery_price"],
        "total": order["total"],
        "items": [
            {
                "dishId": item["dish_id"],
                "name": item["name"],
                "image": item["image"],
                "price": item["price"],
                "quantity": item["quantity"],
                "sum": item["price"] * item["quantity"],
            }
            for item in items
        ],
    }


@router.post("", status_code=status.HTTP_201_CREATED, summary="Оформить заказ")
def create_order(data: OrderIn, user: sqlite3.Row = Depends(require_user),
                 conn: sqlite3.Connection = Depends(get_db)):
    dish_ids = [item.dish_id for item in data.items]
    # Список номеров передаётся одним параметром в виде JSON-массива,
    # а json_each() превращает его в строки — текст запроса не меняется.
    prices = {
        row["id"]: row["price"]
        for row in conn.execute(
            "SELECT id, price FROM dishes WHERE id IN (SELECT value FROM json_each(?))",
            (json.dumps(dish_ids),),
        )
    }

    missing = [str(dish_id) for dish_id in dish_ids if dish_id not in prices]
    if missing:
        raise ApiError(422, "Проверьте состав заказа.",
                       {"items": "В меню нет блюд с номерами: " + ", ".join(missing) + "."})

    # Цены берём из базы, а не из запроса: браузеру нельзя доверять сумму заказа.
    items_total = sum(prices[item.dish_id] * item.quantity for item in data.items)
    delivery_price = 0 if items_total >= FREE_DELIVERY_FROM else DELIVERY_PRICE

    with conn:
        cursor = conn.execute(
            """
            INSERT INTO orders (user_id, status, customer_name, phone, address, delivery_time, payment,
                                comment, items_total, delivery_price, total, created_at)
            VALUES (?, 'accepted', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (user["id"], data.name, data.phone, data.address, data.delivery_time, data.payment,
             data.comment, items_total, delivery_price, items_total + delivery_price, to_iso(utc_now())),
        )
        order_id = cursor.lastrowid
        conn.executemany(
            "INSERT INTO order_items (order_id, dish_id, quantity, price) VALUES (?, ?, ?, ?)",
            [(order_id, item.dish_id, item.quantity, prices[item.dish_id]) for item in data.items],
        )

    order = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
    return order_details(conn, order)


@router.get("", summary="Мои заказы")
def list_my_orders(user: sqlite3.Row = Depends(require_user), conn: sqlite3.Connection = Depends(get_db)):
    orders = conn.execute(
        "SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC, id DESC", (user["id"],)
    ).fetchall()
    return [order_details(conn, order) for order in orders]


@router.get("/{order_id}", summary="Один мой заказ")
def get_my_order(order_id: int = Path(..., ge=1), user: sqlite3.Row = Depends(require_user),
                 conn: sqlite3.Connection = Depends(get_db)):
    # Условие user_id = ? не даёт открыть чужой заказ, подобрав номер.
    order = conn.execute(
        "SELECT * FROM orders WHERE id = ? AND user_id = ?", (order_id, user["id"])
    ).fetchone()
    if order is None:
        raise ApiError(404, f"Заказ № {order_id} не найден.")
    return order_details(conn, order)
