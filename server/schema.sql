-- Структура базы данных RestoFood (SQLite).
-- Скрипт идемпотентный: таблицы создаются, только если их ещё нет.

PRAGMA foreign_keys = ON;

-- Категории меню: пицца и паста, бургеры, азиатская кухня...
CREATE TABLE IF NOT EXISTS categories (
    id       TEXT    PRIMARY KEY,            -- короткий код для адреса: 'pizza', 'asia'
    name     TEXT    NOT NULL UNIQUE,
    position INTEGER NOT NULL                -- порядок в списке
);

-- Блюда — основная таблица каталога
CREATE TABLE IF NOT EXISTS dishes (
    id            INTEGER PRIMARY KEY,
    category_id   TEXT    NOT NULL REFERENCES categories(id),
    name          TEXT    NOT NULL UNIQUE,
    badge         TEXT    NOT NULL,          -- метка на карточке: «Пицца», «Супы»
    description   TEXT    NOT NULL,          -- короткое описание для карточки
    lead          TEXT    NOT NULL,          -- подробное описание для страницы блюда
    price         INTEGER NOT NULL CHECK (price > 0),          -- в рублях
    weight        TEXT    NOT NULL,          -- «450 г», «0,4 л»
    size          TEXT,                      -- «30 см», «16 шт.»; есть не у всех блюд
    is_vegetarian INTEGER NOT NULL DEFAULT 0 CHECK (is_vegetarian IN (0, 1)),
    is_spicy      INTEGER NOT NULL DEFAULT 0 CHECK (is_spicy IN (0, 1)),
    kcal          INTEGER NOT NULL CHECK (kcal >= 0),          -- на 100 г
    proteins      REAL    NOT NULL CHECK (proteins >= 0),      -- граммы на 100 г
    fats          REAL    NOT NULL CHECK (fats >= 0),
    carbs         REAL    NOT NULL CHECK (carbs >= 0),
    cook_minutes  INTEGER NOT NULL CHECK (cook_minutes > 0),
    image         TEXT    NOT NULL,
    image_alt     TEXT    NOT NULL,
    popularity    INTEGER NOT NULL DEFAULT 0 -- чем больше, тем выше в сортировке «по популярности»
);

CREATE INDEX IF NOT EXISTS idx_dishes_category ON dishes(category_id);

-- Состав блюда: одна строка — один ингредиент
CREATE TABLE IF NOT EXISTS dish_ingredients (
    dish_id  INTEGER NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    name     TEXT    NOT NULL,
    PRIMARY KEY (dish_id, position)
);

-- «С этим часто заказывают»: связь блюда с другими блюдами
CREATE TABLE IF NOT EXISTS dish_pairings (
    dish_id        INTEGER NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
    paired_dish_id INTEGER NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
    PRIMARY KEY (dish_id, paired_dish_id),
    CHECK (dish_id <> paired_dish_id)
);

-- Пользователи. Пароль хранится только в виде хеша bcrypt.
CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY,
    name          TEXT    NOT NULL,
    email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    phone         TEXT,
    password_hash TEXT    NOT NULL,
    created_at    TEXT    NOT NULL           -- дата и время в UTC, формат ISO 8601
);

-- Сессии входа. В cookie лежит случайный токен, в базе — только его хеш SHA-256.
CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT    PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT    NOT NULL,
    expires_at TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

-- Заказы пользователей
CREATE TABLE IF NOT EXISTS orders (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status         TEXT    NOT NULL DEFAULT 'accepted'
                   CHECK (status IN ('accepted', 'cooking', 'delivering', 'delivered')),
    customer_name  TEXT    NOT NULL,
    phone          TEXT    NOT NULL,
    address        TEXT    NOT NULL,
    delivery_time  TEXT,                     -- 'ЧЧ:ММ' для доставки ко времени, NULL — как можно скорее
    payment        TEXT    NOT NULL CHECK (payment IN ('online', 'card', 'cash')),
    comment        TEXT    NOT NULL DEFAULT '',
    items_total    INTEGER NOT NULL CHECK (items_total > 0),
    delivery_price INTEGER NOT NULL CHECK (delivery_price >= 0),
    total          INTEGER NOT NULL CHECK (total > 0),
    created_at     TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);

-- Позиции заказа: какое блюдо, сколько и по какой цене (цена на момент заказа)
CREATE TABLE IF NOT EXISTS order_items (
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    dish_id  INTEGER NOT NULL REFERENCES dishes(id),
    quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 20),
    price    INTEGER NOT NULL CHECK (price > 0),
    PRIMARY KEY (order_id, dish_id)
);

-- Сообщения из формы обратной связи
CREATE TABLE IF NOT EXISTS feedback (
    id           INTEGER PRIMARY KEY,
    user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,  -- NULL, если писал гость
    name         TEXT    NOT NULL,
    email        TEXT    NOT NULL,
    topic        TEXT    NOT NULL CHECK (topic IN ('order', 'review', 'offer')),
    order_number TEXT,
    message      TEXT    NOT NULL,
    created_at   TEXT    NOT NULL
);
