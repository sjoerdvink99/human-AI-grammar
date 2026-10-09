"""Persistence: one folder per tutorial with tutorial.json and media files."""
from __future__ import annotations

import json
import os
import threading
from pathlib import Path

DATA = Path(os.environ.get("DATA_DIR", Path(__file__).resolve().parent.parent / "data")) / "tutorials"
DATA.mkdir(parents=True, exist_ok=True)
_lock = threading.RLock()


def tdir(tid: str) -> Path:
    if not tid.isalnum():
        raise KeyError(tid)
    return DATA / tid


def load(tid: str) -> dict:
    p = tdir(tid) / "tutorial.json"
    if not p.exists():
        raise KeyError(tid)
    with _lock:
        return json.loads(p.read_text())


def save(t: dict) -> None:
    d = tdir(t["id"])
    d.mkdir(parents=True, exist_ok=True)
    with _lock:
        tmp = d / "tutorial.json.tmp"
        tmp.write_text(json.dumps(t, indent=1))
        tmp.replace(d / "tutorial.json")


def update(tid: str, fn) -> dict:
    with _lock:
        t = load(tid)
        fn(t)
        save(t)
        return t


def all_ids() -> list[str]:
    return sorted((p.name for p in DATA.iterdir() if (p / "tutorial.json").exists()), reverse=True)
