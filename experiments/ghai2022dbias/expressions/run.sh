#!/usr/bin/env bash
# Start System X on http://localhost:${PORT:-8000}
set -e
cd "$(dirname "$0")"
[ -d .venv ] || { python3 -m venv .venv && .venv/bin/pip install -q -r requirements.txt; }
cd backend && exec ../.venv/bin/uvicorn app:app --port "${PORT:-8000}"
