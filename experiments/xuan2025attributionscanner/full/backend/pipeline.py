"""Application state and process orchestration.

Each classifier version gets its own `Analysis` (processes 1 + 2 run on it); the
expert's annotations and the spuriousness scores belong to that analysis (process 4);
mitigation (process 5) produces classifier_{n+1}, which is analysed again (validation pass).
"""
from __future__ import annotations

import json
import os
import threading
import time
import traceback
from dataclasses import dataclass, field

import numpy as np

from . import attribution, classifier as clf_mod, dataset, featurevis, mitigate, projection, propagate, slicing, summarize

DATA_DIR = os.environ.get("DATA_DIR", os.path.join(os.path.dirname(__file__), "..", "data"))
ANNOTATION_LABELS = ("core", "spurious", "mislabeled")


@dataclass
class Analysis:
    version: int
    clf: clf_mod.Classifier
    predictions: np.ndarray
    confidences: np.ndarray
    attribution_masks: np.ndarray        # uint8 [N,64,64], mask*255
    weighted_features: np.ndarray
    positions: np.ndarray
    slice_memberships: np.ndarray
    slice_metrics: list[dict]
    slice_regions: list[dict]
    slice_summaries: dict[int, bytes]    # PNG bytes
    overview: dict
    centroids: np.ndarray
    annotations: dict[int, dict] = field(default_factory=dict)  # slice -> {label, note, updated}
    spuriousness_scores: np.ndarray | None = None
    test_report: dict = field(default_factory=dict)
    trained_on: dict = field(default_factory=dict)  # provenance of the classifier

    def mask(self, i: int) -> np.ndarray:
        return self.attribution_masks[i].astype(np.float32) / 255.0


class App:
    def __init__(self, n_train: int = 3000, n_test: int = 600, k: int = 16, fv_steps: int = 160):
        self.lock = threading.RLock()
        self.splits = dataset.load(n_train, n_test)
        self.images = self.splits.train.images           # images_1
        self.labels = self.splits.train.labels           # labels_1
        self.class_names = self.splits.train.class_names
        self.k = k
        self.fv_steps = fv_steps
        self.analyses: dict[int, Analysis] = {}
        self.corrupted: dict[int, np.ndarray] = {}       # corrupted_images used to train version v
        self.busy = False
        self.step = ""
        self.log: list[str] = []
        self.error: str | None = None
        os.makedirs(DATA_DIR, exist_ok=True)

    # ---------- job helpers ----------
    def _log(self, msg: str):
        self.step = msg
        self.log.append(time.strftime("%H:%M:%S ") + msg)
        self.log = self.log[-200:]

    def run_job(self, fn, *args, background: bool = True):
        if self.busy:
            raise RuntimeError("another job is running")
        self.busy, self.error = True, None

        def wrapped():
            try:
                fn(*args)
            except Exception as e:  # surfaced to the UI
                self.error = f"{type(e).__name__}: {e}"
                self._log("ERROR " + self.error)
                traceback.print_exc()
            finally:
                self.busy = False
                self.step = ""

        if background:
            threading.Thread(target=wrapped, daemon=True).start()
        else:
            wrapped()

    # ---------- start-up ----------
    def bootstrap(self):
        self._log(f"training classifier_1 on {len(self.labels)} images")
        clf = clf_mod.train(self.images, self.labels, self.class_names, 1, log=self._log)
        self.analyze(clf, {"data": "original images_1"})

    @property
    def latest(self) -> int:
        return max(self.analyses) if self.analyses else 0

    # ---------- process 1 + 2 ----------
    def analyze(self, clf: clf_mod.Classifier, trained_on: dict, k: int | None = None):
        k = k or self.k
        v = clf.version
        # process 1: Explainable Data Slice Finding
        self._log(f"[model extract] features with classifier_{v}")
        features = clf.extract(self.images)
        self._log("[model assign] predictions + confidences")
        predictions, confidences = clf.assign(features)
        self._log("[tool_1 extract] Grad-CAM attribution masks")
        masks = attribution.gradcam_extract(clf, features, predictions)
        self._log("[tool_1 compose] attribution-weighted features")
        weighted = attribution.compose_weighted_features(features, masks)
        del features
        self._log("[tool_2 translate] UMAP projection")
        positions = projection.project_umap(weighted)
        self._log(f"[tool_3 assign] KMeans slices (k={k})")
        memberships = slicing.assign_slices(positions, k)
        # process 2: Slice Summarization
        self._log("[tool_5 evaluate] slice metrics")
        metrics = summarize.evaluate_slices(memberships, predictions, confidences, self.labels, self.class_names)
        self._log("[tool_4 extract] slice regions")
        regions = summarize.extract_slice_regions(positions, memberships)
        self._log("[tool_4 translate] feature visualization per slice")
        from .inspect_slice import png
        summaries = {s: png(img, 2) for s, img in
                     featurevis.visualize_slices(clf, weighted, memberships, steps=self.fv_steps).items()}
        self._log("[tool_5 compose] mosaic + slice table")
        overview = summarize.compose_overview(
            metrics, regions, {s: f"/api/summaries/{v}/{s}.png" for s in summaries})
        a = Analysis(v, clf, predictions, confidences, (masks * 255).astype(np.uint8), weighted, positions,
                     memberships, metrics, regions, summaries, overview,
                     propagate.slice_centroids(weighted, memberships), trained_on=trained_on)
        a.test_report = self.test_report(clf)
        a.annotations = self._load_annotations(v, k)
        self._update_scores(a)
        with self.lock:
            self.analyses[v] = a
        self._log(f"classifier_{v} analysed: {len(metrics)} slices, test accuracy {a.test_report['accuracy']:.3f}")

    def test_report(self, clf: clf_mod.Classifier) -> dict:
        t = self.splits.test
        pred, _ = clf.assign(clf.extract(t.images))
        rep = {"accuracy": float((pred == t.labels).mean()), "n": int(len(t.labels)), "groups": []}
        if "tag" in t.meta:  # synthetic data: report groups where the planted shortcut points the wrong way
            c = pred == t.labels
            tag, st = t.meta["tag"], t.meta["stripes"]
            for name, m in [("red tag, not a circle", tag & (t.labels != 0)),
                            ("circle without red tag", ~tag & (t.labels == 0)),
                            ("stripes, not a triangle", st & (t.labels != 2)),
                            ("triangle without stripes", ~st & (t.labels == 2))]:
                rep["groups"].append({"group": name, "n": int(m.sum()), "accuracy": float(c[m].mean()) if m.any() else None})
        return rep

    def reslice(self, version: int, k: int):
        a = self.analyses[version]
        self.analyze(a.clf, a.trained_on, k)

    # ---------- process 4 ----------
    def _ann_path(self, v: int, k: int) -> str:
        return os.path.join(DATA_DIR, f"annotations_v{v}_k{k}.json")

    def _load_annotations(self, v: int, k: int) -> dict[int, dict]:
        p = self._ann_path(v, k)
        if os.environ.get("PERSIST_ANNOTATIONS", "1") == "1" and os.path.exists(p):
            with open(p) as f:
                return {int(s): r for s, r in json.load(f).items()}
        return {}

    def _update_scores(self, a: Analysis):
        a.spuriousness_scores = propagate.propagate_spuriousness(
            a.centroids, {s: r["label"] for s, r in a.annotations.items()})

    def annotate(self, version: int, slice_id: int, label: str | None, note: str = "") -> Analysis:
        """[human assign] / [human modify] followed by [tool_6 evaluate]."""
        with self.lock:
            a = self.analyses[version]
            if slice_id not in {m["slice"] for m in a.slice_metrics}:
                raise KeyError(f"unknown slice {slice_id}")
            if label is None:
                a.annotations.pop(slice_id, None)
            else:
                if label not in ANNOTATION_LABELS:
                    raise ValueError(f"label must be one of {ANNOTATION_LABELS}")
                a.annotations[slice_id] = {"label": label, "note": note.strip()[:2000],
                                           "updated": time.strftime("%Y-%m-%d %H:%M:%S")}
            self._update_scores(a)
            if os.environ.get("PERSIST_ANNOTATIONS", "1") == "1":
                k = int(a.slice_memberships.max()) + 1
                with open(self._ann_path(version, k), "w") as f:
                    json.dump(a.annotations, f, indent=1)
            return a

    # ---------- process 5 ----------
    def mitigation_preview(self, version: int, threshold: float) -> dict:
        a = self.analyses[version]
        ann = {s: r["label"] for s, r in a.annotations.items()}
        targets = mitigate.select_target_slices(a.spuriousness_scores, ann, threshold)
        hit = np.isin(a.slice_memberships, targets)
        sample = np.where(hit)[0][:: max(1, int(hit.sum()) // 12)][:12].tolist() if hit.any() else []
        return {"target_slices": targets, "n_images": int(hit.sum()), "sample": sample}

    def mitigate(self, version: int, threshold: float, mask_threshold: float = 0.7):
        a = self.analyses[version]
        ann = {s: r["label"] for s, r in a.annotations.items()}
        self._log(f"[tool_7 select] slices with spuriousness >= {threshold}")
        targets = mitigate.select_target_slices(a.spuriousness_scores, ann, threshold)
        if not targets:
            raise ValueError("no slice reaches the spuriousness threshold")
        self._log(f"[tool_7 modify] corrupting spurious regions in slices {targets}")
        masks = a.attribution_masks.astype(np.float32) / 255.0
        corrupted, hit = mitigate.corrupt_images(self.images, masks, a.slice_memberships, targets, mask_threshold)
        new_v = self.latest + 1
        self.corrupted[new_v] = corrupted
        self._log(f"[tool_7 train] retraining -> classifier_{new_v} ({int(hit.sum())} images corrupted)")
        clf = mitigate.retrain(corrupted, self.labels, self.class_names, new_v, log=self._log)
        self.analyze(clf, {"data": f"images_1 with {int(hit.sum())} images corrupted",
                           "from_version": version, "target_slices": targets, "threshold": threshold,
                           "mask_threshold": mask_threshold})
