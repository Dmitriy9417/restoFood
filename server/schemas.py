"""Модели входящих данных и их проверка на сервере.

Проверка в браузере (ПР 2) удобна пользователю, но её легко обойти,
отправив запрос напрямую. Поэтому сервер проверяет все данные ещё раз
теми же правилами и с теми же текстами ошибок.
"""

import re
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, ValidationInfo, field_validator

NAME_PATTERN = re.compile(r"^[A-Za-zА-Яа-яЁё][A-Za-zА-Яа-яЁё\s-]*$")
EMAIL_PATTERN = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$")
TIME_PATTERN = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")

MAX_DISH_QUANTITY = 20


class StrictModel(BaseModel):
    # Лишние поля в запросе — ошибка, а не молчаливый пропуск.
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


def check_name(value: str) -> str:
    if value == "":
        raise ValueError("Укажите, как к вам обращаться.")
    if len(value) < 2:
        raise ValueError("Имя слишком короткое — нужно хотя бы 2 буквы.")
    if len(value) > 50:
        raise ValueError("Имя слишком длинное — не больше 50 символов.")
    if not NAME_PATTERN.match(value):
        raise ValueError("В имени можно использовать только буквы, пробел и дефис.")
    return value


def check_email(value: str) -> str:
    if value == "":
        raise ValueError("Укажите почту.")
    if len(value) > 100 or not EMAIL_PATTERN.match(value):
        raise ValueError("Почта указана с ошибкой. Пример: ivan@mail.ru")
    return value.lower()


def normalize_phone(value: str) -> str:
    """Проверяет российский номер и приводит его к виду +7 (912) 345-67-89."""
    digits = re.sub(r"\D", "", value)
    if not re.fullmatch(r"[78]\d{10}", digits):
        raise ValueError("Нужен российский номер из 11 цифр, например +7 912 345-67-89.")
    digits = "7" + digits[1:]
    return f"+7 ({digits[1:4]}) {digits[4:7]}-{digits[7:9]}-{digits[9:]}"


# Типы полей с общими правилами проверки
PersonName = Annotated[str, AfterValidator(check_name)]
Email = Annotated[str, AfterValidator(check_email)]


# ---------- Учётные записи ----------

class RegisterIn(StrictModel):
    name: PersonName
    email: Email
    phone: str = ""
    password: str = Field(json_schema_extra={"format": "password"})

    @field_validator("phone")
    @classmethod
    def _phone(cls, value: str) -> str:
        return normalize_phone(value) if value else ""

    @field_validator("password")
    @classmethod
    def _password(cls, value: str) -> str:
        if len(value) < 8:
            raise ValueError("Пароль должен быть не короче 8 символов.")
        if len(value.encode("utf-8")) > 72:
            raise ValueError("Пароль слишком длинный — не больше 72 латинских символов.")
        if not re.search(r"[A-Za-zА-Яа-яЁё]", value) or not re.search(r"\d", value):
            raise ValueError("В пароле должны быть и буквы, и цифры.")
        return value


class LoginIn(StrictModel):
    email: str
    password: str = Field(json_schema_extra={"format": "password"})

    @field_validator("email")
    @classmethod
    def _email(cls, value: str) -> str:
        if value == "":
            raise ValueError("Укажите почту.")
        return value.lower()

    @field_validator("password")
    @classmethod
    def _password(cls, value: str) -> str:
        if value == "":
            raise ValueError("Введите пароль.")
        return value


# ---------- Заказ ----------

class OrderItemIn(StrictModel):
    dish_id: int = Field(gt=0)
    quantity: int

    @field_validator("quantity")
    @classmethod
    def _quantity(cls, value: int) -> int:
        if not 1 <= value <= MAX_DISH_QUANTITY:
            raise ValueError(f"Количество блюда — от 1 до {MAX_DISH_QUANTITY}.")
        return value


class OrderIn(StrictModel):
    items: list[OrderItemIn]
    name: PersonName
    phone: str
    address: str
    delivery_time: str | None = None   # 'ЧЧ:ММ' или null — как можно скорее
    payment: Literal["online", "card", "cash"]
    comment: str = ""

    @field_validator("items")
    @classmethod
    def _items(cls, items: list[OrderItemIn]) -> list[OrderItemIn]:
        if not items:
            raise ValueError("В заказе нет ни одного блюда.")
        if len(items) > 30:
            raise ValueError("Слишком много позиций в одном заказе.")
        if len({item.dish_id for item in items}) != len(items):
            raise ValueError("Одно и то же блюдо указано в заказе дважды.")
        return items

    @field_validator("phone")
    @classmethod
    def _phone(cls, value: str) -> str:
        if value == "":
            raise ValueError("Укажите телефон — курьер позвонит перед приездом.")
        return normalize_phone(value)

    @field_validator("address")
    @classmethod
    def _address(cls, value: str) -> str:
        if value == "":
            raise ValueError("Укажите адрес, куда привезти заказ.")
        if len(value) < 8:
            raise ValueError("Адрес слишком короткий. Пример: ул. Садовая, д. 5, кв. 12")
        if len(value) > 120:
            raise ValueError("Адрес слишком длинный — не больше 120 символов.")
        if not re.search(r"\d", value):
            raise ValueError("Добавьте номер дома.")
        return value

    @field_validator("delivery_time")
    @classmethod
    def _delivery_time(cls, value: str | None) -> str | None:
        if value in (None, ""):
            return None
        if not TIME_PATTERN.match(value):
            raise ValueError("Время укажите в формате ЧЧ:ММ.")
        if not "11:00" <= value <= "22:30":
            raise ValueError("Доставляем с 11:00 до 22:30.")
        return value

    @field_validator("comment")
    @classmethod
    def _comment(cls, value: str) -> str:
        if len(value) > 300:
            raise ValueError("Комментарий не длиннее 300 символов.")
        return value


# ---------- Обратная связь ----------

class FeedbackIn(StrictModel):
    name: PersonName
    email: Email
    topic: Literal["order", "review", "offer"]
    order_number: str = ""
    message: str
    agree: bool

    @field_validator("order_number")
    @classmethod
    def _order_number(cls, value: str, info: ValidationInfo) -> str:
        # Номер заказа нужен только для темы «Вопрос о заказе»
        if info.data.get("topic") != "order":
            return ""
        if value == "":
            raise ValueError("Укажите номер заказа — он есть в личном кабинете.")
        if not re.fullmatch(r"\d{3,6}", value):
            raise ValueError("Номер заказа — это от 3 до 6 цифр, например 1024.")
        return value

    @field_validator("message")
    @classmethod
    def _message(cls, value: str) -> str:
        if value == "":
            raise ValueError("Напишите сообщение.")
        if len(value) < 10:
            raise ValueError("Сообщение слишком короткое — опишите подробнее (от 10 символов).")
        if len(value) > 1000:
            raise ValueError("Сообщение не длиннее 1000 символов.")
        return value

    @field_validator("agree")
    @classmethod
    def _agree(cls, value: bool) -> bool:
        if not value:
            raise ValueError("Без согласия мы не сможем ответить на сообщение.")
        return value


# Человекочитаемые сообщения для ошибок, которые pydantic выдаёт сам
# (поле отсутствует, неверный тип, недопустимое значение из списка).
GENERIC_ERRORS = {
    "missing": "Обязательное поле.",
    "literal_error": "Выберите один из предложенных вариантов.",
    "int_parsing": "Нужно целое число.",
    "int_type": "Нужно целое число.",
    "string_type": "Нужна строка.",
    "bool_type": "Нужно значение да или нет.",
    "bool_parsing": "Нужно значение да или нет.",
    "list_type": "Нужен список.",
    "greater_than": "Значение должно быть больше {gt}.",
    "greater_than_equal": "Значение должно быть не меньше {ge}.",
    "less_than_equal": "Значение должно быть не больше {le}.",
    "extra_forbidden": "Лишнее поле.",
    "model_attributes_type": "Неверный формат данных.",
    "dict_type": "Неверный формат данных.",
    "json_invalid": "Тело запроса — не корректный JSON.",
}
