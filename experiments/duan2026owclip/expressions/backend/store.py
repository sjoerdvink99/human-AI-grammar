"""Project state persisted as data/project.json. Images live under data/."""
from __future__ import annotations

import json
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
SOURCES_DIR = DATA / "sources"
CROPS_DIR = DATA / "crops"
SHEETS_DIR = DATA / "sheets"
AUG_DIR = DATA / "augmented"
STATE_FILE = DATA / "project.json"

DEFAULT_VOCAB = ["house", "tree", "car", "sun", "cloud"]

_lock = threading.RLock()


def ensure_dirs() -> None:
    for d in (DATA, SOURCES_DIR, CROPS_DIR, SHEETS_DIR, AUG_DIR):
        d.mkdir(parents=True, exist_ok=True)


def empty_state() -> dict:
    return {
        "known_vocabulary": list(DEFAULT_VOCAB),
        "source_images": [],      # [{id, file, w, h}]
        "object_crops": [],       # [{id, source_id, file, box, detector_label}]
        "recognition_labels": {}, # crop id -> {label, confidence}
        "unknown_images": [],     # [crop id]
        "unknown_embeddings": {}, # crop id -> float[32]
        "clusters": None,         # {k, memberships, coords}
        "classes": {},            # class name -> ClassState
        "active_class": None,
    }


def new_class(name: str) -> dict:
    return {
        "class_name": name,
        "assigned_images": [],   # selected_cluster_images or related_images
        "assigned_via": None,
        "phrase_prompt": None,
        "raw_phrases": None,
        "feature_phrases": [],
        "selected_phrases": [],
        "phrase_rounds": [],     # earlier generations kept for comparison
        "similarity_scores": {},
        "filter_ranges": {"simple": [0.7, 1.0], "hard": [0.35, 0.7]},
        "simple_candidates": [],
        "hard_candidates": [],
        "curated_simple": [],
        "curated_hard": [],
        "phrase_embeddings": [],
        "text_prompt_init": None,
        "training_crops": [],
        "training_targets": [],
        "tuned_text_prompts": None,
        "tuned_visual_prompts": None,
        "training_log": [],
        "performance_metrics": [],
    }


def load() -> dict:
    with _lock:
        ensure_dirs()
        if STATE_FILE.exists():
            state = json.loads(STATE_FILE.read_text())
            base = empty_state()
            base.update(state)
            return base
        return empty_state()


def save(state: dict) -> None:
    with _lock:
        ensure_dirs()
        tmp = STATE_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(state))
        tmp.replace(STATE_FILE)


class Txn:
    """with Txn() as state: ...  — load, mutate, save atomically."""

    def __enter__(self) -> dict:
        _lock.acquire()
        self.state = load()
        return self.state

    def __exit__(self, exc_type, exc, tb):
        try:
            if exc_type is None:
                save(self.state)
        finally:
            _lock.release()
        return False
