"""Project storage (JSON state + files on disk) and background jobs."""
from __future__ import annotations

import json
import threading
import time
import traceback
import uuid
from contextlib import contextmanager
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "projects"
DATA.mkdir(parents=True, exist_ok=True)

_lock = threading.RLock()


def project_dir(pid: str) -> Path:
    d = (DATA / pid).resolve()
    if DATA.resolve() not in d.parents:
        raise ValueError("bad project id")
    return d


def new_project(name: str, settings: dict) -> dict:
    pid = time.strftime("%Y%m%d-%H%M%S-") + uuid.uuid4().hex[:4]
    d = project_dir(pid)
    d.mkdir(parents=True)
    state = {
        "id": pid, "name": name, "created": time.time(), "settings": settings,
        "drone_video": None, "video_frames": [], "camera_poses": None, "mesh": None,
        "reconstruction": {"status": "pending"},
        "selected_frames": [], "object_types": [], "annotations": [], "next_annotation_id": 1,
        "locate": None,
    }
    save(pid, state)
    return state


def load(pid: str) -> dict:
    with _lock:
        return json.loads((project_dir(pid) / "state.json").read_text())


def save(pid: str, state: dict) -> None:
    with _lock:
        p = project_dir(pid) / "state.json"
        tmp = p.with_suffix(".tmp")
        tmp.write_text(json.dumps(state))
        tmp.replace(p)


@contextmanager
def edit(pid: str):
    """Load-modify-save under the store lock."""
    with _lock:
        s = load(pid)
        yield s
        save(pid, s)


def list_projects() -> list[dict]:
    out = []
    for d in sorted(DATA.iterdir(), reverse=True):
        f = d / "state.json"
        if f.exists():
            s = json.loads(f.read_text())
            out.append({"id": s["id"], "name": s["name"], "created": s["created"],
                        "status": s["reconstruction"]["status"]})
    return out


# ---------------------------------------------------------------- jobs
JOBS: dict[str, dict] = {}


def start_job(kind: str, pid: str, fn, *args) -> dict:
    jid = uuid.uuid4().hex[:10]
    job = {"id": jid, "kind": kind, "project": pid, "status": "running", "stage": "", "progress": 0.0,
           "message": "", "error": None, "started": time.time(), "log": []}
    JOBS[jid] = job

    def progress(stage: str, frac: float, message: str = ""):
        job["stage"], job["message"] = stage, message
        if frac is not None:
            job["progress"] = max(0.0, min(1.0, frac))
        if message:
            job["log"].append(f"[{stage}] {message}")
            job["log"] = job["log"][-200:]

    def run():
        try:
            job["result"] = fn(progress, *args)
            job["status"] = "done"
            job["progress"] = 1.0
        except Exception as e:  # noqa: BLE001 - surface every failure to the UI
            traceback.print_exc()
            job["status"] = "error"
            job["error"] = f"{type(e).__name__}: {e}"
        job["finished"] = time.time()

    threading.Thread(target=run, daemon=True).start()
    return job
