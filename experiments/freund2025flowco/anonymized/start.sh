#!/usr/bin/env bash
# Build the frontend (if needed) and start the server on http://127.0.0.1:8000
set -e
cd "$(dirname "$0")"
[ -d .venv ] || { uv venv .venv && uv pip install --python .venv -r requirements.txt; }
[ -d frontend/node_modules ] || (cd frontend && npm install)
(cd frontend && npm run build)
cd backend && exec ../.venv/bin/python -m uvicorn app:app --host 127.0.0.1 --port "${PORT:-8000}"
