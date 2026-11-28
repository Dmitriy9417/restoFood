"""Сервер RestoFood: API на FastAPI и раздача страниц сайта.

Запуск из папки проекта:
    uvicorn server.main:app --reload
После запуска сайт открывается по адресу http://localhost:8000,
документация API — http://localhost:8000/api/docs.
Настройки берутся из переменных окружения — см. config.py и .env.example.
"""

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from .database import SERVER_DIR, init_db
from .errors import ApiError, api_error_handler, error_response, validation_error_handler
from .routers import accounts, dishes, feedback, orders

SITE_DIR = SERVER_DIR.parent
# Отдаём только страницы из корня проекта и папки css, js, images.
# Папка server с кодом и базой данных из браузера недоступна.
PAGES = {path.name for path in SITE_DIR.glob("*.html")}


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()               # при первом запуске создаёт базу и наполняет меню
    accounts.ensure_demo_account()   # тестовая учётная запись, если задана в окружении
    yield


app = FastAPI(
    title="RestoFood API",
    description="Сервер сайта заказа еды из ресторана RestoFood (учебный проект).",
    version="4.0",
    lifespan=lifespan,
    docs_url="/api/docs",
    redoc_url=None,
    openapi_url="/api/openapi.json",
)

app.include_router(dishes.router)
app.include_router(accounts.router)
app.include_router(orders.router)
app.include_router(feedback.router)

app.add_exception_handler(ApiError, api_error_handler)
app.add_exception_handler(RequestValidationError, validation_error_handler)

HTTP_MESSAGES = {
    404: "Такого адреса в API нет.",
    405: "Этот метод запроса здесь не поддерживается.",
}


@app.exception_handler(StarletteHTTPException)
async def http_error_handler(request: Request, exc: StarletteHTTPException):
    if request.url.path.startswith("/api"):
        return error_response(exc.status_code, HTTP_MESSAGES.get(exc.status_code, str(exc.detail)))
    if exc.status_code == 404:
        return FileResponse(SITE_DIR / "404.html", status_code=404)
    return JSONResponse({"detail": str(exc.detail)}, status_code=exc.status_code)


@app.exception_handler(Exception)
async def unexpected_error_handler(request: Request, exc: Exception):
    # Подробности ошибки остаются в журнале сервера, пользователю — понятное сообщение
    return error_response(500, "На сервере произошла ошибка. Попробуйте ещё раз чуть позже.")


@app.middleware("http")
async def add_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    if not request.url.path.startswith("/api"):
        # Браузер каждый раз сверяет файлы с сервером и не показывает устаревшие версии
        response.headers["Cache-Control"] = "no-cache"
    return response


# ---------- Страницы сайта ----------

# Адреса страниц без расширения: /catalog отдаёт файл catalog.html.
# Старые адреса вида /catalog.html переадресуются на новые (код 301),
# чтобы сохранённые ссылки и закладки продолжали работать.

def clean_url(file_name: str) -> str:
    name = file_name.removesuffix(".html")
    return "/" if name == "index" else "/" + name


# HEAD — для проверки доступности сайта (мониторинг, curl -I)
@app.api_route("/", methods=["GET", "HEAD"], include_in_schema=False)
def index_page():
    return FileResponse(SITE_DIR / "index.html")


@app.api_route("/{page_name}", methods=["GET", "HEAD"], include_in_schema=False)
def site_page(page_name: str, request: Request):
    if page_name in PAGES and page_name != "404.html":
        query = request.url.query
        return RedirectResponse(clean_url(page_name) + ("?" + query if query else ""), status_code=301)

    file_name = page_name + ".html"
    if file_name not in PAGES or page_name in ("index", "404"):
        raise StarletteHTTPException(404)
    return FileResponse(SITE_DIR / file_name)


for folder in ("css", "js", "images"):
    app.mount(f"/{folder}", StaticFiles(directory=SITE_DIR / folder), name=folder)
