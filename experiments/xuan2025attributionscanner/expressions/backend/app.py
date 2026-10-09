"""FastAPI app wiring the five processes to HTTP endpoints and serving the UI."""
from __future__ import annotations

import json
import os
import threading
import time
from pathlib import Path

import numpy as np
import torch
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import data as data_mod
from .classifier import SmallCNN, train
from .pipeline import (VERDICTS, Analysis, png, run_process_1_and_2, tool5_select_slice,
                       tool5_translate_heatmap, tool6_evaluate_spuriousness, tool7_modify_corrupt,
                       tool7_select_targets, tool7_train)

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
DATA_DIR.mkdir(exist_ok=True)
N_ANALYSIS = int(os.environ.get("N_ANALYSIS", "450"))
N_PRETRAIN = int(os.environ.get("N_PRETRAIN", "1200"))


class Store:
    def __init__(self):
        self.lock = threading.Lock()
        folder = os.environ.get("DATASET_DIR")
        if folder:
            self.dataset = data_mod.load_folder(folder)
            pre = self.dataset  # without a separate pre-training split, classifier_1 is trained on the data itself
        else:
            self.dataset = data_mod.synthetic(N_ANALYSIS, spurious_rate=None, seed=7)       # images_1 + labels_1
            pre = data_mod.synthetic(N_PRETRAIN, spurious_rate=0.95, seed=3)               # biased pre-training split
        self.classes = self.dataset.classes
        self.classifiers: dict[int, SmallCNN] = {1: self._classifier_1(pre)}
        self.train_logs: dict[int, list[dict]] = {}
        self.analyses: dict[int, Analysis] = {}
        self.current = 1
        self.mitigation: dict | None = None
        self.corrupted: np.ndarray | None = None
        self.analyze(1)

    def _classifier_1(self, pre: data_mod.Dataset) -> SmallCNN:
        path = DATA_DIR / f"classifier_1_{len(pre.classes)}_{'folder' if os.environ.get('DATASET_DIR') else 'synthetic'}.pt"
        model = SmallCNN(len(pre.classes))
        if path.exists():
            model.load_state_dict(torch.load(path))
            model.eval()
            return model
        model, _ = train(model, pre.images, pre.labels, epochs=10)
        torch.save(model.state_dict(), path)
        return model

    def analyze(self, version: int, k: int = 10):
        a = run_process_1_and_2(version, self.classifiers[version], self.dataset.images, self.dataset.labels,
                                self.classes, k=k)
        ann_path = DATA_DIR / f"annotations_v{version}_k{k}.json"
        if ann_path.exists():
            saved = json.loads(ann_path.read_text())
            a.annotations = {int(s): v for s, v in saved["annotations"].items() if int(s) in a.regions}
            a.annotation_history = saved.get("history", [])
            a.scores = tool6_evaluate_spuriousness(a.annotations, a.regions)
        a.timings["k"] = k
        self.analyses[version] = a
        self.current = version

    def save_annotations(self, a: Analysis):
        path = DATA_DIR / f"annotations_v{a.version}_k{a.timings.get('k', 10)}.json"
        path.write_text(json.dumps({"annotations": {str(k): v for k, v in a.annotations.items()},
                                    "history": a.annotation_history}, indent=1))

    @property
    def a(self) -> Analysis:
        return self.analyses[self.current]


store: Store | None = None
app = FastAPI(title="System X — slice discovery")


@app.on_event("startup")
def _startup():
    global store
    store = Store()


def state_payload():
    a = store.a
    return {
        "classes": store.classes,
        "versions": sorted(store.classifiers),
        "analyzed": sorted(store.analyses),
        "current": store.current,
        "k": a.timings.get("k", 10),
        "mosaic": a.mosaic,
        "table": a.table,
        "annotations": {str(k): v for k, v in a.annotations.items()},
        "annotation_rounds": len(a.annotation_history),
        "scores": {str(k): v for k, v in a.scores.items()},
        "timings": a.timings,
        "overall_accuracy": float((a.predictions == store.dataset.labels).mean()),
        "train_logs": {str(k): v for k, v in store.train_logs.items()},
        "mitigation": store.mitigation,
    }


@app.get("/api/state")
def get_state():
    return state_payload()


class AnalyzeReq(BaseModel):
    version: int
    k: int = Field(10, ge=2, le=30)


@app.post("/api/analyze")
def analyze(req: AnalyzeReq):
    """Processes 1 and 2 for a classifier version."""
    if req.version not in store.classifiers:
        raise HTTPException(404, "unknown classifier version")
    with store.lock:
        store.analyze(req.version, req.k)
    return state_payload()


@app.get("/api/summary/{s}.png")
def summary(s: int, v: int | None = None):
    a = store.analyses.get(v or store.current)
    if a is None or s not in a.summaries:
        raise HTTPException(404)
    return Response(a.summaries[s]["png"], media_type="image/png")


@app.get("/api/slices/{s}")
def select_slice(s: int):
    """Process 3, tool_5 select: images and masks of the selected slice."""
    a = store.a
    if s not in a.regions:
        raise HTTPException(404)
    idx = tool5_select_slice(s, a.memberships, len(store.dataset.images))
    labels = store.dataset.labels
    items = [{"i": i, "label": store.classes[labels[i]], "prediction": store.classes[a.predictions[i]],
              "confidence": float(a.confidences[i]), "correct": bool(labels[i] == a.predictions[i])} for i in idx]
    items.sort(key=lambda r: (r["correct"], -r["confidence"]))
    metrics = next(m for m in a.metrics if m["slice"] == s)
    return {"slice": s, "items": items, "metrics": metrics,
            "annotation": a.annotations.get(s), "score": a.scores.get(s)}


@app.get("/api/image/{i}.png")
def image(i: int):
    if not 0 <= i < len(store.dataset.images):
        raise HTTPException(404)
    return Response(png(store.dataset.images[i]), media_type="image/png")


@app.get("/api/heatmap/{i}.png")
def heatmap(i: int, v: int | None = None):
    """Process 3, tool_5 translate: slice image + mask -> heatmap."""
    a = store.analyses.get(v or store.current)
    if a is None or not 0 <= i < len(store.dataset.images):
        raise HTTPException(404)
    return Response(tool5_translate_heatmap(store.dataset.images[i], a.masks[i]), media_type="image/png")


@app.get("/api/corrupted/{i}.png")
def corrupted(i: int):
    if store.corrupted is None or not 0 <= i < len(store.corrupted):
        raise HTTPException(404)
    return Response(png(store.corrupted[i]), media_type="image/png")


class AnnotationReq(BaseModel):
    slice: int
    verdict: str
    concept: str = Field("", max_length=200)
    note: str = Field("", max_length=1000)


@app.post("/api/annotations")
def annotate(req: AnnotationReq):
    """Process 4: human assign / human modify, followed by tool_6 evaluate."""
    if req.verdict not in VERDICTS:
        raise HTTPException(422, f"verdict must be one of {VERDICTS}")
    a = store.a
    if req.slice not in a.regions:
        raise HTTPException(404)
    with store.lock:
        prev = a.annotations.get(req.slice)
        rec = {"slice": req.slice, "verdict": req.verdict, "concept": req.concept.strip(),
               "note": req.note.strip(), "revision": (prev["revision"] + 1) if prev else 1, "time": time.time()}
        a.annotation_history.append({"op": "modify" if prev else "assign", "previous": prev, "record": rec})
        a.annotations[req.slice] = rec
        a.scores = tool6_evaluate_spuriousness(a.annotations, a.regions)
        store.save_annotations(a)
    return state_payload()


@app.delete("/api/annotations/{s}")
def delete_annotation(s: int):
    a = store.a
    with store.lock:
        prev = a.annotations.pop(s, None)
        if prev:
            a.annotation_history.append({"op": "remove", "previous": prev, "record": None})
        a.scores = tool6_evaluate_spuriousness(a.annotations, a.regions)
        store.save_annotations(a)
    return state_payload()


class MitigateReq(BaseModel):
    threshold: float = Field(0.8, ge=0, le=1)
    quantile: float = Field(0.8, ge=0.5, le=0.99)
    epochs: int = Field(8, ge=1, le=30)


@app.post("/api/mitigate")
def mitigate(req: MitigateReq):
    """Process 5: tool_7 select -> tool_7 modify -> tool_7 train."""
    a = store.a
    targets = tool7_select_targets(a.scores, a.annotations, req.threshold)
    if not targets:
        raise HTTPException(400, "No target slices: annotate at least one slice as spurious or lower the threshold.")
    with store.lock:
        corrupted_imgs, hit = tool7_modify_corrupt(store.dataset.images, a.masks, a.memberships, targets, req.quantile)
        base = store.classifiers[a.version]
        new_model, log = tool7_train(base, corrupted_imgs, store.dataset.labels, req.epochs)
        new_version = max(store.classifiers) + 1
        store.classifiers[new_version] = new_model
        store.train_logs[new_version] = log
        store.corrupted = corrupted_imgs
        store.mitigation = {"from_version": a.version, "new_version": new_version, "targets": targets,
                            "corrupted": np.where(hit)[0].tolist()[:48], "n_corrupted": int(hit.sum()),
                            "params": req.model_dump(), "log": log}
    return state_payload()


@app.get("/")
def index():
    return FileResponse(ROOT / "static" / "index.html")


app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")
