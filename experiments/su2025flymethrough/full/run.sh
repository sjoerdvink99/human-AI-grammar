#!/usr/bin/env bash
# Build the frontend and serve everything on http://127.0.0.1:8000
set -euo pipefail
cd "$(dirname "$0")"
[ -d .venv ] || { python3 -m venv .venv && .venv/bin/pip install -r requirements.txt; }
[ -d frontend/node_modules ] || (cd frontend && npm install)
(cd frontend && npm run build)
[ -f samples/test_flight.mp4 ] || .venv/bin/python scripts/make_test_video.py samples/test_flight.mp4
exec .venv/bin/uvicorn backend.app:app --host 127.0.0.1 --port "${PORT:-8000}"
