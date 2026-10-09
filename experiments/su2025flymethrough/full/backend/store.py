"""Project persistence: one folder per project with state.json and image/geometry files."""
from __future__ import annotations

import json
import threading
import time
import uuid
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
DATA.mkdir(exist_ok=True)

_locks: dict[str, threading.RLock] = {}
_glock = threading.Lock()


def lock(pid: str) -> threading.RLock:
    with _glock:
        return _locks.setdefault(pid, threading.RLock())


def pdir(pid: str) -> Path:
    d = DATA / pid
    if not d.resolve().is_relative_to(DATA.resolve()):
        raise ValueError("bad project id")
    return d


def new_project(name: str) -> dict:
    pid = time.strftime("%Y%m%d-%H%M%S-") + uuid.uuid4().hex[:4]
    d = pdir(pid)
    d.mkdir(parents=True)
    state = {
        "id": pid,
        "name": name,
        "created": time.time(),
        "job": None,  # {kind, message, progress, error, running}
        "drone_video": None,
        "video_frames": [],
        "camera_poses": {},
        "reconstruction": None,  # {registered, total_frames, mesh_faces, points}
        "selected_frames": [],
        "annotations": [],
        "bounding_boxes": [],
        "metric_scale": None,
    }
    save(state)
    return state


def load(pid: str) -> dict:
    return json.loads((pdir(pid) / "state.json").read_text())


def save(state: dict) -> None:
    p = pdir(state["id"]) / "state.json"
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(state))
    tmp.replace(p)


def update(pid: str, fn) -> dict:
    with lock(pid):
        s = load(pid)
        fn(s)
        save(s)
        return s


def list_projects() -> list[dict[str, Any]]:
    out = []
    for d in sorted(DATA.iterdir(), reverse=True):
        f = d / "state.json"
        if f.exists():
            s = json.loads(f.read_text())
            out.append({"id": s["id"], "name": s["name"], "created": s["created"],
                        "frames": len(s["video_frames"]), "facilities": len(s["bounding_boxes"])})
    return out
