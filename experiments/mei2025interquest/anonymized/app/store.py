"""Application state, persisted to data/state.json.

Names follow the design identifiers (without version):
  source    r1   data source record
  selected  r2*  tables chosen by the human
  profiles  r3*  table profiles (versions bump when feedback is attached)
  kb        r4*  knowledge entries; every change is kept in kb_versions
  runs           one record per question (P2), holding r5, r6, r7, r8, r9, r10, r11, r12, r21
"""
from __future__ import annotations

import copy
import json
import os
import threading
import time
import uuid

DATA_DIR = os.environ.get("DATA_DIR", os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data"))
STATE_FILE = os.path.join(DATA_DIR, "state.json")

lock = threading.RLock()


def _empty() -> dict:
    return {
        "source": None,
        "selected": [],
        "profiles": [],
        "profiles_version": 0,
        "kb": [],
        "kb_versions": [],
        "usage": {},
        "runs": {},
    }


state: dict = _empty()


def load() -> None:
    global state
    os.makedirs(DATA_DIR, exist_ok=True)
    if os.path.exists(STATE_FILE):
        with open(STATE_FILE) as f:
            state = {**_empty(), **json.load(f)}


def save() -> None:
    with lock:
        os.makedirs(DATA_DIR, exist_ok=True)
        tmp = STATE_FILE + ".tmp"
        with open(tmp, "w") as f:
            json.dump(state, f, indent=1)
        os.replace(tmp, STATE_FILE)


def reset() -> None:
    global state
    with lock:
        state = _empty()
        save()


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:8]}"


def kb_by_id() -> dict:
    return {e["id"]: e for e in state["kb"]}


def commit_kb(entries: list[dict], step: str, note: str) -> int:
    """Replace r4 with a new version and keep the previous one for comparison/revert."""
    with lock:
        version = len(state["kb_versions"]) + 1
        state["kb"] = copy.deepcopy(entries)
        state["kb_versions"].append({
            "version": version, "step": step, "note": note, "at": time.time(),
            "entries": copy.deepcopy(entries),
        })
        save()
        return version


def revert_kb(version: int) -> None:
    with lock:
        for v in state["kb_versions"]:
            if v["version"] == version:
                commit_kb(v["entries"], "human revert", f"reverted to version {version}")
                return
        raise KeyError(version)
