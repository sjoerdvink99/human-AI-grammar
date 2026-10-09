"""Background jobs so the UI can show each step's loading / done / error state."""
from __future__ import annotations

import threading
import time
import traceback
import uuid
from typing import Any, Callable

_jobs: dict[str, "Job"] = {}
_lock = threading.Lock()


class Job:
    def __init__(self, process: str, steps: list[tuple[str, str]]):
        self.id = uuid.uuid4().hex[:10]
        self.process = process
        self.status = "running"
        self.error: str | None = None
        self.result: Any = None
        self.steps = [{"key": k, "label": label, "status": "pending", "output": None,
                       "error": None, "started": None, "ended": None} for k, label in steps]

    def step(self, key: str, fn: Callable[[], Any]) -> Any:
        s = next(s for s in self.steps if s["key"] == key)
        s["status"], s["started"] = "running", time.time()
        try:
            out = fn()
        except Exception as e:
            s["status"], s["error"], s["ended"] = "error", str(e), time.time()
            raise
        s["status"], s["output"], s["ended"] = "done", out, time.time()
        return out

    def to_dict(self) -> dict:
        return {"id": self.id, "process": self.process, "status": self.status,
                "error": self.error, "result": self.result, "steps": self.steps}


def start(process: str, steps: list[tuple[str, str]], body: Callable[[Job], Any]) -> Job:
    job = Job(process, steps)
    with _lock:
        _jobs[job.id] = job

    def run():
        try:
            job.result = body(job)
            job.status = "done"
        except Exception as e:  # surfaced in the UI
            traceback.print_exc()
            job.status, job.error = "error", str(e)
            for s in job.steps:
                if s["status"] == "pending":
                    s["status"] = "skipped"

    threading.Thread(target=run, daemon=True).start()
    return job


def get(job_id: str) -> Job | None:
    return _jobs.get(job_id)
