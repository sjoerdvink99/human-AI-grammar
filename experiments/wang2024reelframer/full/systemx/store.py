"""Versioned project state. Each identifier keeps a list of versions:
`article` -> [article_1], `premise` -> [premise_1, premise_2, ...]."""
from __future__ import annotations

import json
import shutil
import threading
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
IMAGE_DIR = DATA_DIR / "images"
PROJECT_FILE = DATA_DIR / "project.json"


class Store:
    def __init__(self):
        self.lock = threading.RLock()
        IMAGE_DIR.mkdir(parents=True, exist_ok=True)
        self.reps: dict[str, list] = {}
        if PROJECT_FILE.exists():
            self.reps = json.loads(PROJECT_FILE.read_text()).get("reps", {})

    def reset(self):
        with self.lock:
            self.reps = {}
            shutil.rmtree(IMAGE_DIR, ignore_errors=True)
            IMAGE_DIR.mkdir(parents=True, exist_ok=True)
            self._save()

    def get(self, rid, default=None):
        with self.lock:
            versions = self.reps.get(rid)
            return versions[-1] if versions else default

    def version(self, rid) -> int:
        with self.lock:
            return len(self.reps.get(rid, []))

    def versions(self, rid):
        with self.lock:
            return list(self.reps.get(rid, []))

    def put(self, rid, value) -> int:
        """Store a new version of `rid` and return its version number."""
        with self.lock:
            self.reps.setdefault(rid, []).append(value)
            self._save()
            return len(self.reps[rid])

    def drop(self, *rids):
        with self.lock:
            for r in rids:
                self.reps.pop(r, None)
            self._save()

    def snapshot(self):
        with self.lock:
            return json.loads(json.dumps(self.reps))

    def _save(self):
        tmp = PROJECT_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps({"reps": self.reps}, indent=1))
        tmp.replace(PROJECT_FILE)


store = Store()
