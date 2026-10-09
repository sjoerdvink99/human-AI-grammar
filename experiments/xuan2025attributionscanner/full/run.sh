#!/usr/bin/env bash
# Start System X on http://localhost:8000 (creates .venv with uv on first run).
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -x .venv/bin/python ]; then uv venv -q .venv && uv pip install -q --python .venv/bin/python -r requirements.txt; fi
exec .venv/bin/python -m uvicorn backend.server:app --port "${PORT:-8000}"
