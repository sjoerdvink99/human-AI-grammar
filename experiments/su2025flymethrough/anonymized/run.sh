#!/bin/sh
# Start System X on http://localhost:8000
cd "$(dirname "$0")"
[ -d .venv ] || { uv venv .venv && uv pip install --python .venv/bin/python -r requirements.txt; }
cd server && exec ../.venv/bin/uvicorn app:app --port "${PORT:-8000}"
