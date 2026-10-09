#!/usr/bin/env bash
# Start System X at http://localhost:8000
set -e
cd "$(dirname "$0")"
if [ ! -d .venv ]; then uv venv .venv && uv pip install --python .venv/bin/python -r requirements.txt; fi
exec .venv/bin/uvicorn backend.app:app --port "${PORT:-8000}"
