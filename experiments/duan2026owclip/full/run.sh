#!/usr/bin/env bash
# Build the frontend (if needed) and start the backend on http://localhost:8000
set -e
cd "$(dirname "$0")"
if [ ! -d backend/.venv ]; then
  (cd backend && uv venv -p 3.12 .venv && uv pip install -p .venv -r requirements.txt)
fi
if [ ! -d frontend/dist ]; then
  (cd frontend && npm install && npm run build)
fi
cd backend && exec .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port "${PORT:-8000}"
