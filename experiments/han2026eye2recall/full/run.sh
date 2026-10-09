#!/bin/sh
# Start System X on http://127.0.0.1:8765
cd "$(dirname "$0")"
[ -d .venv ] || { python3 -m venv .venv && .venv/bin/pip install -q -r requirements.txt; }
[ -f photos/manifest.json ] || .venv/bin/python scripts/make_sample_photos.py
exec .venv/bin/uvicorn server.app:app --port "${PORT:-8765}"
