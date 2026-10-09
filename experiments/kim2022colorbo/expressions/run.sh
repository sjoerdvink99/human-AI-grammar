#!/usr/bin/env bash
# Build the frontend and serve everything from FastAPI on http://127.0.0.1:8000
set -e
cd "$(dirname "$0")"
[ -d .venv ] || python3 -m venv .venv
.venv/bin/pip install -q -r backend/requirements.txt
(cd frontend && npm install --no-audit --no-fund && npm run build)
cd backend && exec ../.venv/bin/uvicorn main:app --port 8000
