#!/usr/bin/env bash
# Start System X: creates a venv on first run, generates the sample, serves http://127.0.0.1:5173
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -d .venv ]; then
  python3 -m venv .venv
  .venv/bin/pip install -r requirements.txt
fi
[ -f web/sample/damaged.png ] || .venv/bin/python scripts/make_sample.py
exec .venv/bin/python -m server.app
