#!/usr/bin/env bash
# Set up (first run) and start System X on http://localhost:8000
set -euo pipefail
cd "$(dirname "$0")"
[ -d .venv ] || python3 -m venv .venv
.venv/bin/pip install -q -r requirements.txt
[ -d frontend/node_modules/three ] || (cd frontend && npm install --no-audit --no-fund)
[ -f samples/demo_drone.mp4 ] || .venv/bin/python scripts/make_demo_video.py
exec .venv/bin/uvicorn backend.app:app --host 127.0.0.1 --port "${PORT:-8000}"
