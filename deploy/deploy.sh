#!/usr/bin/env bash
# Развёртывание RestoFood на VPS (Ubuntu, nginx, Docker, certbot).
# Запуск на сервере из папки проекта:  sudo bash deploy/deploy.sh
# Скрипт можно запускать повторно: он обновляет код и ничего не дублирует.
set -euo pipefail

DOMAIN=restofood.byrubtsof.ru
CERT=/etc/letsencrypt/live/$DOMAIN/fullchain.pem
cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
    echo "Нет файла .env. Создайте его: cp .env.example .env и заполните значения." >&2
    exit 1
fi

# 1. Свежая версия кода и пересборка контейнера (база в томе не трогается)
[ -d .git ] && git pull --ff-only
docker compose up -d --build

# 2. Порт 443: маршрутизатор stream передаёт наш поддомен локальному nginx с сертификатом
if ! grep -q "$DOMAIN" /etc/nginx/nginx.conf; then
    sed -i "/map \$ssl_preread_server_name \$backend {/,/hostnames;/ s/hostnames;/&\n        $DOMAIN  127.0.0.1:8443;/" /etc/nginx/nginx.conf
fi

# 3. Порт 80 и выпуск сертификата Let's Encrypt (бесплатный, на 90 дней)
mkdir -p /var/www/certbot
cp deploy/nginx-http.conf /etc/nginx/conf.d/restofood-http.conf
nginx -t && systemctl reload nginx
if [ ! -f "$CERT" ]; then
    certbot certonly --webroot -w /var/www/certbot -d "$DOMAIN" \
            --non-interactive --agree-tos --register-unsafely-without-email
fi

# 4. HTTPS-сайт. Продление: certbot.timer дважды в день, после продления nginx перечитывает сертификат
cp deploy/nginx-https.conf /etc/nginx/conf.d/restofood-https.conf
install -D -m 755 /dev/stdin /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh <<'HOOK'
#!/bin/sh
systemctl reload nginx
HOOK
nginx -t && systemctl reload nginx
systemctl enable --now certbot.timer >/dev/null 2>&1 || true

# 5. Проверка
sleep 3
curl -fsS "https://$DOMAIN/api/categories" >/dev/null && echo "Готово: https://$DOMAIN"
