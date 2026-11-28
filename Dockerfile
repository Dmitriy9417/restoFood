# Образ сервера RestoFood: Python + FastAPI, страницы сайта и база SQLite.
# Сборка:  docker build -t restofood .
# Запуск:  docker run -p 8000:8000 restofood   → http://localhost:8000
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    RESTOFOOD_DB=/data/restofood.db

WORKDIR /app

# Сначала только зависимости: этот слой пересобирается, лишь когда меняется requirements.txt
COPY requirements.txt .
RUN pip install -r requirements.txt

# Код сервера и файлы сайта (лишнее отсекает .dockerignore)
COPY server/ server/
COPY *.html ./
COPY css/ css/
COPY js/ js/
COPY images/ images/

# Сервер работает не от root; база лежит в отдельном томе /data и переживает пересборку образа
RUN useradd --uid 10001 --no-create-home \
        --shell /usr/sbin/nologin restofood \
    && mkdir /data && chown restofood /data
USER restofood
VOLUME /data

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen(\
'http://127.0.0.1:8000/api/categories', timeout=4)"

# --proxy-headers: за nginx сервер видит настоящий адрес и схему (https) запроса
CMD ["uvicorn", "server.main:app", "--host", "0.0.0.0", \
     "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*"]
