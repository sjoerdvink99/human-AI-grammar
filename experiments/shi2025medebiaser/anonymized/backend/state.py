"""Application state, named after the design's representations, persisted as JSON under data/."""
from __future__ import annotations

import json
import os
import shutil
import threading
from typing import Any

DATA_DIR = os.environ.get("SYSX_DATA", os.path.join(os.path.dirname(os.path.dirname(__file__)), "data"))


def empty_state() -> dict[str, Any]:
    return {
        # Process 1
        "images": [],            # r1  artifact visual*      image filenames (files in data/images)
        "metadata": [],          # r2  artifact tabular      rows (dicts) of the metadata CSV
        "columns": [],           #     column order of r2
        "profile": None,         # r3  artifact tabular      per-column profile (r4 is charted client-side)
        "target": None,          # r5  selection categorical label column
        "config": None,          # r6  instruction record    training configuration
        "splits": None,          # r7/r8/r9 artifact visual* {"train": [...], "val": [...], "test": [...]}
        "models": [],            # r10 artifact numeric      every version, index = version - 1
        "active_model": None,    #     version currently in use
        # Processes 2 and 3: one entry per round of the refinement loop
        "rounds": [],
    }


def new_round(number: int, model_version: int) -> dict[str, Any]:
    return {
        "round": number,
        "model_before": model_version,   # r10_1 of this round
        "predictions": None,             # r11 label tabular
        "baseline": None,                # metrics of r11 (to compare with r19)
        "cell": None,                    # r13 / r14
        "ranked": None,                  # r15
        "annotations": {},               # r16 (keys) + r17 (rectangles per image)
        "model_after": None,             # r10_2
        "new_predictions": None,         # r18
        "metrics": None,                 # r19
        "reviews": [],                   # r21 (human_2)
        "decision": None,                # human_1 evaluate: accept | revert | approved_explanations
        "approved": [],                  # r22 (Process 3)
    }


class Store:
    def __init__(self, data_dir: str = DATA_DIR):
        self.dir = data_dir
        self.lock = threading.RLock()
        os.makedirs(self.images_dir, exist_ok=True)
        os.makedirs(self.blind_dir, exist_ok=True)
        path = os.path.join(self.dir, "state.json")
        self.s = json.load(open(path)) if os.path.exists(path) else empty_state()

    images_dir = property(lambda self: os.path.join(self.dir, "images"))
    blind_dir = property(lambda self: os.path.join(self.dir, "blind"))
    overlay_dir = property(lambda self: os.path.join(self.dir, "overlays"))

    def image_path(self, name: str) -> str:
        return os.path.join(self.images_dir, name)

    def blind_path(self, name: str) -> str:
        """Anonymised copy so the filename cannot leak the label to the model."""
        idx = self.s["images"].index(name)
        ext = os.path.splitext(name)[1].lower() or ".png"
        return os.path.join(self.blind_dir, f"x{idx:05d}{ext}")

    def save(self) -> None:
        with self.lock:
            tmp = os.path.join(self.dir, "state.json.tmp")
            with open(tmp, "w") as f:
                json.dump(self.s, f)
            os.replace(tmp, os.path.join(self.dir, "state.json"))

    def reset_dataset(self) -> None:
        for d in (self.images_dir, self.blind_dir, self.overlay_dir):
            shutil.rmtree(d, ignore_errors=True)
            os.makedirs(d, exist_ok=True)
        self.s = empty_state()

    def model(self, version: int) -> dict:
        return self.s["models"][version - 1]

    def add_model(self, m: dict) -> int:
        self.s["models"].append(m)
        m["version"] = len(self.s["models"])
        return m["version"]

    @property
    def current_round(self) -> dict | None:
        return self.s["rounds"][-1] if self.s["rounds"] else None

    def truth(self) -> dict[str, str]:
        t = self.s["target"]
        return {r["filename"]: str(r.get(t, "")).strip() for r in self.s["metadata"]}
