"""Case persistence: one folder per uploaded scan, state kept in state.json."""
from __future__ import annotations

import json
import os
import threading
import uuid
from pathlib import Path

DATA_DIR = Path(os.environ.get("DATA_DIR", Path(__file__).resolve().parent.parent / "data" / "cases"))
_lock = threading.RLock()


def case_dir(case_id: str) -> Path:
    if not case_id.replace("-", "").isalnum():
        raise KeyError(case_id)
    return DATA_DIR / case_id


def new_case() -> str:
    cid = uuid.uuid4().hex[:12]
    (DATA_DIR / cid / "tiles").mkdir(parents=True, exist_ok=True)
    return cid


def load(case_id: str) -> dict:
    p = case_dir(case_id) / "state.json"
    if not p.exists():
        raise KeyError(case_id)
    with _lock:
        return json.loads(p.read_text())


def save(case_id: str, state: dict) -> None:
    p = case_dir(case_id) / "state.json"
    tmp = p.with_suffix(".tmp")
    with _lock:
        tmp.write_text(json.dumps(state))
        tmp.replace(p)


def update(case_id: str, **fields) -> dict:
    with _lock:
        state = load(case_id)
        state.update(fields)
        save(case_id, state)
    return state


def list_cases() -> list[dict]:
    out = []
    if not DATA_DIR.exists():
        return out
    for d in sorted(DATA_DIR.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True):
        try:
            s = load(d.name)
        except (KeyError, json.JSONDecodeError):
            continue
        out.append({"id": d.name, "name": s.get("name"), "status": s.get("status")})
    return out
