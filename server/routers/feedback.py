"""Форма обратной связи: сообщение сохраняется в базе."""

import sqlite3

from fastapi import APIRouter, Depends, status

from ..database import get_db, to_iso, utc_now
from ..schemas import FeedbackIn
from ..security import get_current_user

router = APIRouter(prefix="/api", tags=["Обратная связь"])


@router.post("/feedback", status_code=status.HTTP_201_CREATED, summary="Отправить сообщение")
def send_feedback(data: FeedbackIn, user: sqlite3.Row | None = Depends(get_current_user),
                  conn: sqlite3.Connection = Depends(get_db)):
    """Писать могут и гости; если пользователь вошёл, сообщение привязывается к нему."""
    with conn:
        cursor = conn.execute(
            """
            INSERT INTO feedback (user_id, name, email, topic, order_number, message, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (user["id"] if user else None, data.name, data.email, data.topic,
             data.order_number or None, data.message, to_iso(utc_now())),
        )
    return {"id": cursor.lastrowid}
