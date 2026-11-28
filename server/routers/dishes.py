"""Меню: категории, список блюд с фильтрами и одно блюдо."""

import sqlite3
from typing import Literal

from fastapi import APIRouter, Depends, Path, Query

from ..database import get_db
from ..errors import ApiError

router = APIRouter(prefix="/api", tags=["Меню"])

# Текст всех запросов постоянный: ничего не склеивается и не подставляется
# в строку. Значения от пользователя передаются только параметрами (:имя или ?).

# Список блюд: фильтр, который не задан (параметр равен NULL или 0), не действует.
# Сортировка выбирается выражением CASE по параметру :sort, поэтому порядок
# тоже задаётся значением, а не кусочком текста запроса.
LIST_DISHES_SQL = """
    SELECT d.id, d.name, d.category_id, c.name AS category_name, d.badge, d.description,
           d.price, d.weight, d.size, d.is_vegetarian, d.is_spicy, d.image, d.image_alt
    FROM dishes d
    JOIN categories c ON c.id = d.category_id
    WHERE (:q IS NULL OR instr(ru_lower(d.name), :q) > 0)
      AND (:category IS NULL OR d.category_id = :category)
      AND (:min_price IS NULL OR d.price >= :min_price)
      AND (:max_price IS NULL OR d.price <= :max_price)
      AND (:veg = 0 OR d.is_vegetarian = 1)
      AND (:spicy = 0 OR d.is_spicy = 1)
    ORDER BY
      CASE WHEN :sort = 'popular' THEN d.popularity END DESC,
      CASE WHEN :sort = 'price-asc' THEN d.price END ASC,
      CASE WHEN :sort = 'price-desc' THEN d.price END DESC,
      CASE WHEN :sort = 'name' THEN d.name END COLLATE RU_NOCASE ASC,
      d.id
    LIMIT :limit
"""

GET_DISH_SQL = """
    SELECT d.id, d.name, d.category_id, c.name AS category_name, d.badge, d.description,
           d.price, d.weight, d.size, d.is_vegetarian, d.is_spicy, d.image, d.image_alt,
           d.lead, d.kcal, d.proteins, d.fats, d.carbs, d.cook_minutes
    FROM dishes d
    JOIN categories c ON c.id = d.category_id
    WHERE d.id = ?
"""

RELATED_DISHES_SQL = """
    SELECT d.id, d.name, d.category_id, c.name AS category_name, d.badge, d.description,
           d.price, d.weight, d.size, d.is_vegetarian, d.is_spicy, d.image, d.image_alt
    FROM dish_pairings p
    JOIN dishes d ON d.id = p.paired_dish_id
    JOIN categories c ON c.id = d.category_id
    WHERE p.dish_id = ?
    ORDER BY p.rowid
"""


def dish_card(row: sqlite3.Row) -> dict:
    """Краткие данные блюда для карточки в меню и на главной."""
    return {
        "id": row["id"],
        "name": row["name"],
        "category": row["category_id"],
        "categoryName": row["category_name"],
        "badge": row["badge"],
        "desc": row["description"],
        "price": row["price"],
        "weight": row["weight"],
        "size": row["size"],
        "veg": bool(row["is_vegetarian"]),
        "spicy": bool(row["is_spicy"]),
        "image": row["image"],
        "alt": row["image_alt"],
    }


@router.get("/categories", summary="Категории меню")
def list_categories(conn: sqlite3.Connection = Depends(get_db)):
    rows = conn.execute("SELECT id, name FROM categories ORDER BY position").fetchall()
    return [{"id": row["id"], "name": row["name"]} for row in rows]


@router.get("/dishes", summary="Список блюд с фильтрами и сортировкой")
def list_dishes(
    q: str | None = Query(None, max_length=40, description="Часть названия"),
    category: str | None = Query(None, max_length=20, description="Код категории, например asia"),
    min_price: int | None = Query(None, ge=0, le=100000),
    max_price: int | None = Query(None, ge=0, le=100000),
    veg: bool = Query(False, description="Только вегетарианские"),
    spicy: bool = Query(False, description="Только острые"),
    sort: Literal["popular", "price-asc", "price-desc", "name"] = "popular",
    limit: int | None = Query(None, ge=1, le=50),
    conn: sqlite3.Connection = Depends(get_db),
):
    if min_price is not None and max_price is not None and min_price > max_price:
        raise ApiError(422, "Неверные параметры запроса.",
                       {"max_price": "Цена «от» не может быть больше цены «до»."})

    if category:
        exists = conn.execute("SELECT 1 FROM categories WHERE id = ?", (category,)).fetchone()
        if not exists:
            raise ApiError(422, "Неверные параметры запроса.", {"category": "Такой категории нет в меню."})

    params = {
        "q": q.strip().lower() if q and q.strip() else None,
        "category": category or None,
        "min_price": min_price,
        "max_price": max_price,
        "veg": int(veg),
        "spicy": int(spicy),
        "sort": sort,
        "limit": limit if limit is not None else -1,   # LIMIT -1 в SQLite — без ограничения
    }
    return [dish_card(row) for row in conn.execute(LIST_DISHES_SQL, params).fetchall()]


@router.get("/dishes/{dish_id}", summary="Одно блюдо по номеру")
def get_dish(
    dish_id: int = Path(..., ge=1, description="Номер блюда"),
    conn: sqlite3.Connection = Depends(get_db),
):
    row = conn.execute(GET_DISH_SQL, (dish_id,)).fetchone()
    if row is None:
        raise ApiError(404, f"Блюда № {dish_id} нет в меню.")

    ingredients = conn.execute(
        "SELECT name FROM dish_ingredients WHERE dish_id = ? ORDER BY position", (dish_id,)
    ).fetchall()
    related = conn.execute(RELATED_DISHES_SQL, (dish_id,)).fetchall()

    dish = dish_card(row)
    dish.update({
        "lead": row["lead"],
        "kcal": row["kcal"],
        "proteins": row["proteins"],
        "fats": row["fats"],
        "carbs": row["carbs"],
        "cookMinutes": row["cook_minutes"],
        "ingredients": [item["name"] for item in ingredients],
        "related": [dish_card(item) for item in related],
    })
    return dish
