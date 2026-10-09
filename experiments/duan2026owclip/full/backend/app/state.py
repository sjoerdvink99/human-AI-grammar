"""Application state: one typed field per design representation, persisted under data/."""
from __future__ import annotations

import json
import os
import threading
from dataclasses import asdict, dataclass, field
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
DATA = Path(os.environ.get("DATA_DIR", ROOT / "data"))
IMAGES = DATA / "images"
CROPS = DATA / "crops"
for d in (IMAGES, CROPS):
    d.mkdir(parents=True, exist_ok=True)

DEFAULT_KNOWN = ["person", "car", "bicycle", "motorcycle", "bus", "truck", "chair", "dining table", "bottle", "cup"]


@dataclass
class Crop:
    """One item of object_crops_1 with its recognition_labels_1 entry."""

    id: int
    image: str  # source image file name
    box: list[float]  # x1 y1 x2 y2 in source pixels
    objectness: float
    label: str = "unknown"  # recognition label: a known class or "unknown"
    label_score: float = 0.0
    base_label: str = "unknown"  # label from the zero-shot (pre-tuning) classifier


@dataclass
class NewClass:
    """A class named by the user (class_name_1) and everything annotated for it."""

    name: str
    origin: str  # "cluster" | "related"
    example_ids: list[int] = field(default_factory=list)  # selected_cluster_images_1 / related_images_1
    phrase_prompt: str = ""  # phrase_prompt_1
    raw_phrases: str = ""  # raw_phrases_1
    feature_phrases: list[str] = field(default_factory=list)  # feature_phrases_1
    selected_phrases: list[str] = field(default_factory=list)  # selected_phrases_1
    phrase_status: str = "idle"  # idle | generating | ready | error
    phrase_error: str = ""
    phrase_rounds: list[list[str]] = field(default_factory=list)  # earlier generations
    similarity_ids: list[int] = field(default_factory=list)  # unknown ids the scores refer to
    similarity_scores: list[float] = field(default_factory=list)  # similarity_scores_1
    filter_ranges: dict = field(default_factory=dict)  # filter_ranges_1
    curated_simple: list[int] = field(default_factory=list)  # curated_simple_1
    curated_hard: list[int] = field(default_factory=list)  # curated_hard_1
    trained: bool = False
    training_summary: dict = field(default_factory=dict)


@dataclass
class Settings:
    known_classes: list[str] = field(default_factory=lambda: list(DEFAULT_KNOWN))
    min_cosine: float = 0.23  # below this best-known cosine a crop is unknown
    min_prob: float = 0.5  # softmax confidence required for a known label


class Store:
    def __init__(self):
        self.lock = threading.RLock()
        self.settings = Settings()
        self.source_images: dict[str, dict] = {}  # file -> {w,h,proposed}
        self.crops: list[Crop] = []  # object_crops_1 + recognition_labels_1
        self.emb = np.zeros((0, 512), np.float32)  # CLIP features per crop (unknown_embeddings_1 for unknown ones)
        self.projection: dict = {}  # cluster_memberships_1 + t-SNE coords (cluster_overview_1)
        self.classes: dict[str, NewClass] = {}
        self.detector: dict[str, dict] = {}  # tuned_text_prompts_1 / tuned_visual_prompts_1 per class
        self.metrics: list[dict] = []  # performance_metrics_1 per training round
        self.load()

    # ---- derived representations -------------------------------------------------
    def unknown_ids(self) -> list[int]:
        """unknown_images_1: crops whose recognition label is unknown."""
        return [c.id for c in self.crops if c.label == "unknown"]

    # ---- persistence ---------------------------------------------------------------
    def save(self):
        with self.lock:
            state = {
                "settings": asdict(self.settings),
                "source_images": self.source_images,
                "crops": [asdict(c) for c in self.crops],
                "projection": self.projection,
                "classes": {k: asdict(v) for k, v in self.classes.items()},
                "detector": {
                    k: {kk: (vv.tolist() if isinstance(vv, np.ndarray) else vv) for kk, vv in v.items()}
                    for k, v in self.detector.items()
                },
                "metrics": self.metrics,
            }
            tmp = DATA / "state.json.tmp"
            tmp.write_text(json.dumps(state))
            tmp.replace(DATA / "state.json")
            np.save(DATA / "embeddings.npy", self.emb)

    def load(self):
        p = DATA / "state.json"
        if not p.exists():
            return
        s = json.loads(p.read_text())
        self.settings = Settings(**s.get("settings", {}))
        self.source_images = s.get("source_images", {})
        self.crops = [Crop(**c) for c in s.get("crops", [])]
        self.projection = s.get("projection", {})
        self.classes = {k: NewClass(**v) for k, v in s.get("classes", {}).items()}
        self.detector = {
            k: {kk: (np.array(vv, np.float32) if isinstance(vv, list) else vv) for kk, vv in v.items()}
            for k, v in s.get("detector", {}).items()
        }
        self.metrics = s.get("metrics", [])
        if (DATA / "embeddings.npy").exists():
            self.emb = np.load(DATA / "embeddings.npy")
        if len(self.emb) != len(self.crops):
            self.crops, self.emb = [], np.zeros((0, 512), np.float32)

    def reset(self):
        with self.lock:
            self.settings = Settings()
            self.source_images, self.crops, self.projection = {}, [], {}
            self.emb = np.zeros((0, 512), np.float32)
            self.classes, self.detector, self.metrics = {}, {}, []
            for f in CROPS.glob("*.jpg"):
                f.unlink()
            self.save()


store = Store()
