#!/usr/bin/env bash
# Start System X. Usage: ./run.sh [--data DIR] [--port 8000]
set -euo pipefail
cd "$(dirname "$0")"
PORT=8000
while [[ $# -gt 0 ]]; do
  case "$1" in
    --data) export SYSTEMX_DATA="$(cd "$2" && pwd)"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    *) echo "unknown option $1"; exit 1 ;;
  esac
done
if [[ ! -x .venv/bin/python ]]; then
  uv venv -q .venv --python 3.12
  uv pip install -q --python .venv/bin/python -r requirements.txt
fi
exec .venv/bin/python -m uvicorn backend.app:app --port "$PORT"
