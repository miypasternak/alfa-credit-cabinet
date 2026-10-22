#!/bin/sh
set -e
# 1. миграции схемы БД (идемпотентно)
alembic upgrade head
# 2. демо-пользователи и компании (идемпотентно; в prod пропускается)
python -m app.seed
# 3. API
exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --proxy-headers --forwarded-allow-ips='*' "$@"
