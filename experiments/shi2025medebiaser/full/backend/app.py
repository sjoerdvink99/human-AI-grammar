"""System X backend: FastAPI app holding the session state for processes 1–3."""
from __future__ import annotations

import io
import shutil
import subprocess
import sys
import threading
import time
import traceback
from pathlib import Path
from typing import Literal

import numpy as np
import torch
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from PIL import Image
from pydantic import BaseModel, Field

from . import analysis, data, model_provider, models

ROOT = Path(__file__).resolve().parent.parent
RUNS = ROOT / "runs"
SAMPLE = ROOT / "sample_data"


# ---------- representations with input validation ----------

class TrainingConfig(BaseModel):
    """training_config_1: instruction record."""
    epochs: int = Field(8, ge=1, le=200)
    learning_rate: float = Field(1e-3, gt=0, le=1)
    batch_size: int = Field(32, ge=2, le=512)
    image_size: Literal[64, 96, 128, 160, 224] = 128
    val_fraction: float = Field(0.2, gt=0.02, lt=0.5)
    test_fraction: float = Field(0.2, gt=0.02, lt=0.5)
    seed: int = 0
    finetune_epochs: int = Field(4, ge=1, le=100)
    attention_loss_weight: float = Field(2.0, ge=0, le=100)


class TrainRequest(BaseModel):
    model_choice: Literal["simple_cnn", "resnet18", "mobilenet_v3_small"]  # model_choice_1
    training_config: TrainingConfig


class AnnotationIn(BaseModel):
    image: str
    label: str
    polygon: list[list[float]] = Field(min_length=3)


class ApproveIn(BaseModel):
    image: str
    label: str


class ReviewIn(BaseModel):
    technical_review: str


class DecisionIn(BaseModel):
    decision: Literal["accept", "revert", "satisfied"]
    note: str = ""


# ---------- session state ----------

class Session:
    def __init__(self):
        self.reset()

    def reset(self):
        self.dataset: data.Dataset | None = None
        self.label_statistics: dict | None = None
        self.model_choice: str | None = None
        self.training_config: dict | None = None
        self.split: dict[str, list[str]] | None = None
        self.cache: models.ImageCache | None = None
        self.versions: list[dict] = []            # classifier_n history
        self.current_version: int | None = None   # the classifier_1 of the current round
        self.predictions: dict | None = None      # predictions_1 on validation images
        self._models: dict[int, models.CamNet] = {}
        self._cams: dict[int, dict[str, np.ndarray]] = {}  # heatmaps per classifier version
        self.annotations: dict[str, dict] = {}    # key image|label -> annotation_masks_1 / accepted_masks_1
        self.rounds: list[dict] = []
        self.finished = False
        self.job = {"status": "idle", "kind": None, "log": [], "error": None}
        self.lock = threading.Lock()

    # helpers
    def label_tensor(self, ids: list[str]) -> torch.Tensor:
        idx = self.dataset.index()
        return torch.from_numpy(self.dataset.labels[[idx[i] for i in ids]])

    def truth(self, ids: list[str]) -> np.ndarray:
        return self.label_tensor(ids).numpy()

    def model(self, version: int) -> models.CamNet:
        if version not in self._models:
            self._models[version], _ = models.load_classifier(Path(self.versions[version - 1]["path"]))
        return self._models[version]

    def cams(self, version: int, ids: list[str]) -> dict[str, np.ndarray]:
        store = self._cams.setdefault(version, {})
        missing = [i for i in ids if i not in store]
        if missing:
            store.update(models.heatmaps_for(self.model(version), self.cache, missing, len(self.dataset.label_names)))
        return {i: store[i] for i in ids}


S = Session()
app = FastAPI(title="System X")


def run_job(kind: str, fn):
    with S.lock:
        if S.job["status"] == "running":
            raise HTTPException(409, "another job is running")
        S.job = {"status": "running", "kind": kind, "log": [], "error": None, "started": time.time()}

    def wrapper():
        try:
            fn(lambda entry: S.job["log"].append(entry))
            S.job["status"] = "done"
        except Exception as e:  # surface errors to the UI
            traceback.print_exc()
            S.job["status"] = "error"
            S.job["error"] = str(e)

    threading.Thread(target=wrapper, daemon=True).start()
    return {"ok": True}


def require(cond, msg):
    if not cond:
        raise HTTPException(400, msg)


# ---------- process 1 ----------

def _load_dataset(root: Path, labels_text: str):
    available = {p.name for p in root.iterdir() if p.suffix.lower() in {".png", ".jpg", ".jpeg", ".bmp", ".tif", ".tiff"}}
    images, names, labels = data.parse_labels_csv(labels_text, available)
    S.reset()
    S.dataset = data.Dataset(root, images, names, labels)
    S.label_statistics = data.extract_label_statistics(S.dataset)   # [tool extract]
    return state()


@app.post("/api/dataset/sample")
def load_sample():
    if not (SAMPLE / "labels.csv").exists():
        subprocess.run([sys.executable, str(ROOT / "scripts" / "make_sample_data.py"), str(SAMPLE), "600"], check=True)
    return _load_dataset(SAMPLE / "images", (SAMPLE / "labels.csv").read_text())


@app.post("/api/dataset/upload")
async def upload(images: list[UploadFile] = File(...), labels: UploadFile = File(...)):
    dest = RUNS / "upload" / "images"
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)
    for f in images:
        name = Path(f.filename or "").name
        if not name:
            continue
        content = await f.read()
        try:
            Image.open(io.BytesIO(content)).verify()
        except Exception:
            continue
        (dest / name).write_bytes(content)
    try:
        return _load_dataset(dest, (await labels.read()).decode("utf-8-sig"))
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.post("/api/train")
def train(req: TrainRequest):
    require(S.dataset is not None, "load a dataset first")
    cfg = req.training_config.model_dump()
    S.model_choice, S.training_config = req.model_choice, cfg

    def job(log):
        S.split = data.decompose_split(S.dataset, cfg["val_fraction"], cfg["test_fraction"], cfg["seed"])  # [tool decompose]
        log({"message": f"split: {len(S.split['training_images'])} train / {len(S.split['validation_images'])} validation / {len(S.split['test_images'])} test"})
        S.cache = models.ImageCache(S.dataset.root, cfg["image_size"])
        model = models.train_classifier(S.model_choice, S.cache, S.split["training_images"], S.label_tensor, cfg, log)  # [tool train]
        S.versions, S._models, S._cams, S.rounds, S.annotations, S.finished = [], {}, {}, [], {}, False
        _register_version(model, "initial training", None)
        S.current_version = 1
        _predict_and_explain(log)

    return run_job("train", job)


def _register_version(model, origin: str, parent: int | None) -> int:
    RUNS.mkdir(exist_ok=True)
    v = len(S.versions) + 1
    path = RUNS / f"classifier_{v}.pt"
    models.save_classifier(model, path, {"model_choice": S.model_choice, "label_names": S.dataset.label_names})
    S.versions.append({"version": v, "path": str(path), "origin": origin, "parent": parent, "created": time.time()})
    S._models[v] = model
    return v


def _predict_and_explain(log):
    """Start of process 2: [model assign] predictions_1 + [tool translate] heatmaps_1 on validation images."""
    ids = S.split["validation_images"]
    probs = model_provider.assign(S.model(S.current_version), S.cache, ids, S.dataset.label_names)
    S.predictions = {"version": S.current_version, "images": ids, "probs": probs}
    log({"message": f"predicted {len(ids)} validation images with classifier_{S.current_version}"})
    S.cams(S.current_version, ids)
    log({"message": "computed Grad-CAM heatmaps for every label"})


# ---------- process 2 / 3 ----------

@app.get("/api/predictions")
def predictions():
    require(S.predictions is not None, "no predictions yet")
    p = S.predictions
    truth = S.truth(p["images"])
    return {"version": p["version"], "labels": S.dataset.label_names,
            "rows": [{"image": im, "probabilities": [round(float(x), 4) for x in p["probs"][i]],
                      "ground_truth": truth[i].tolist()} for i, im in enumerate(p["images"])]}


@app.get("/api/rank")
def rank(label: str, criterion: str):
    """[tool rank] for focus_label_1 + ranking_criterion_1."""
    require(S.predictions is not None, "no predictions yet")
    require(label in S.dataset.label_names, "unknown label")
    require(criterion in analysis.RANKING_CRITERIA, "unknown criterion")
    p = S.predictions
    j = S.dataset.label_names.index(label)
    rows = analysis.rank_cases(p["images"], p["probs"], S.truth(p["images"]), j, criterion)
    for r in rows:
        r["annotated"] = f"{r['image']}|{label}" in S.annotations
    return {"label": label, "criterion": criterion, "version": p["version"], "rows": rows}


def _overlay(image_id: str, cam: np.ndarray | None, size: int) -> bytes:
    im = Image.open(S.dataset.root / image_id).convert("RGB").resize((size, size))
    base = np.asarray(im, dtype=np.float32) / 255.0
    if cam is not None:
        c = np.clip(np.asarray(cam, dtype=np.float32), 0, 1)
        # jet colour map
        r = np.clip(1.5 - np.abs(4 * c - 3), 0, 1)
        g = np.clip(1.5 - np.abs(4 * c - 2), 0, 1)
        b = np.clip(1.5 - np.abs(4 * c - 1), 0, 1)
        heat = np.stack([r, g, b], -1)
        alpha = (0.15 + 0.5 * c)[..., None]
        base = base * (1 - alpha) + heat * alpha
    buf = io.BytesIO()
    Image.fromarray((base * 255).astype(np.uint8)).save(buf, "PNG")
    return buf.getvalue()


@app.get("/api/image/{image_id}")
def image(image_id: str):
    require(S.dataset is not None and image_id in S.dataset.images, "unknown image")
    return FileResponse(S.dataset.root / image_id)


@app.get("/api/heatmap/{version}/{label}/{image_id}")
def heatmap(version: int, label: str, image_id: str):
    """heatmaps_1 rendered as an overlay (Grad-CAM of classifier_<version> for <label>)."""
    require(S.cache is not None and 1 <= version <= len(S.versions), "unknown classifier version")
    require(label in S.dataset.label_names and image_id in S.dataset.images, "unknown label or image")
    cam = S.cams(version, [image_id])[image_id][S.dataset.label_names.index(label)]
    return Response(_overlay(image_id, cam, S.cache.size), media_type="image/png",
                    headers={"Cache-Control": "max-age=3600"})


@app.post("/api/annotations")
def add_annotation(a: AnnotationIn):
    """[human_1 specify] -> annotation_masks_1 (polygon guidance)."""
    require(S.dataset is not None and a.image in S.split["validation_images"], "annotate validation images only")
    require(a.label in S.dataset.label_names, "unknown label")
    poly = [[min(1.0, max(0.0, float(x))), min(1.0, max(0.0, float(y)))] for x, y in a.polygon]
    S.annotations[f"{a.image}|{a.label}"] = {"image": a.image, "label": a.label, "polygon": poly, "source": "drawn"}
    return {"annotations": list(S.annotations.values())}


@app.delete("/api/annotations")
def delete_annotation(image: str, label: str):
    S.annotations.pop(f"{image}|{label}", None)
    return {"annotations": list(S.annotations.values())}


@app.post("/api/approve")
def approve(a: ApproveIn):
    """Process 3: [human_1 select] approved_heatmaps_1 -> [tool translate] accepted_masks_1."""
    require(S.predictions is not None, "no heatmaps yet")
    require(a.image in S.predictions["images"] and a.label in S.dataset.label_names, "unknown image or label")
    cam = S.cams(S.predictions["version"], [a.image])[a.image][S.dataset.label_names.index(a.label)]
    poly = analysis.heatmap_to_polygon(cam)
    S.annotations[f"{a.image}|{a.label}"] = {"image": a.image, "label": a.label, "polygon": poly, "source": "accepted"}
    return {"annotations": list(S.annotations.values()), "polygon": poly}


@app.get("/api/annotations")
def list_annotations():
    return {"annotations": list(S.annotations.values())}


@app.post("/api/finetune")
def finetune():
    """[tool train] with guidance, then [model assign] updated_predictions_1, [tool evaluate], [tool translate] comparisons."""
    require(S.current_version is not None, "train a classifier first")
    require(S.annotations, "draw or approve at least one attention region first")
    require(not S.finished, "the physician marked the model as final; retrain to start over")
    guidance_items = list(S.annotations.values())
    cfg = S.training_config
    size = S.cache.size

    def job(log):
        base_v = S.current_version
        guidance = [{"image": g["image"], "label_idx": S.dataset.label_names.index(g["label"]),
                     "mask": analysis.polygon_to_mask(g["polygon"], size)} for g in guidance_items]
        log({"message": f"fine-tuning classifier_{base_v} with {len(guidance)} attention guides"})
        model = models.finetune_classifier(S.model(base_v), S.cache, S.split["training_images"], S.label_tensor,
                                           guidance, cfg, log)
        new_v = _register_version(model, f"fine-tuned in round {len(S.rounds) + 1}", base_v)
        test = S.split["test_images"]
        before = model_provider.assign(S.model(base_v), S.cache, test, S.dataset.label_names)
        after = model_provider.assign(model, S.cache, test, S.dataset.label_names)   # updated_predictions_1
        truth = S.truth(test)
        metrics = analysis.evaluate(before, after, truth, S.dataset.label_names)       # performance_metrics_1
        log({"message": "evaluated on held-out test images"})
        # attention_comparisons_1: guided images plus test images positive for the guided labels
        comp = [{"image": g["image"], "label": g["label"], "set": "validation (guided)", "polygon": g["polygon"]}
                for g in guidance_items]
        guided_labels = sorted({g["label"] for g in guidance_items})
        for l in guided_labels:
            j = S.dataset.label_names.index(l)
            pos = [i for i, im in enumerate(test) if truth[i, j] == 1][:6]
            comp += [{"image": test[i], "label": l, "set": "test",
                      "before_probability": round(float(before[i, j]), 3),
                      "after_probability": round(float(after[i, j]), 3)} for i in pos]
        ids = sorted({c["image"] for c in comp})
        cam_b, cam_a = S.cams(base_v, ids), S.cams(new_v, ids)
        for c in comp:
            j = S.dataset.label_names.index(c["label"])
            if c.get("polygon"):
                m = analysis.polygon_to_mask(c["polygon"], size).astype(np.float32)
                c["inside_before"] = round(float((cam_b[c["image"]][j] * m).sum() / (cam_b[c["image"]][j].sum() + 1e-6)), 3)
                c["inside_after"] = round(float((cam_a[c["image"]][j] * m).sum() / (cam_a[c["image"]][j].sum() + 1e-6)), 3)
        S.rounds.append({"round": len(S.rounds) + 1, "base_version": base_v, "candidate_version": new_v,
                         "guidance": guidance_items, "performance_metrics": metrics,
                         "attention_comparisons": comp, "technical_review": "", "decision": None,
                         "decision_note": "", "log": list(S.job["log"])})
        log({"message": f"round {len(S.rounds)} ready for review"})

    return run_job("finetune", job)


@app.post("/api/rounds/{n}/review")
def review(n: int, r: ReviewIn):
    """[human_2 evaluate] -> technical_review_1."""
    require(1 <= n <= len(S.rounds), "unknown round")
    S.rounds[n - 1]["technical_review"] = r.technical_review
    return {"ok": True}


@app.post("/api/rounds/{n}/decision")
def decide(n: int, d: DecisionIn):
    """[human_1 evaluate]: closes the loop back to process 2's start state."""
    require(1 <= n <= len(S.rounds), "unknown round")
    rd = S.rounds[n - 1]
    require(rd["decision"] is None, "this round already has a decision")
    require(n == len(S.rounds), "only the latest round can be decided")
    rd["decision"], rd["decision_note"] = d.decision, d.note

    def job(log):
        if d.decision in ("accept", "satisfied"):
            S.current_version = rd["candidate_version"]   # classifier_2 becomes the next round's classifier_1
        else:
            S.current_version = rd["base_version"]        # revert: keep previous classifier
        S.annotations = {}
        S.finished = d.decision == "satisfied"
        _predict_and_explain(log)

    return run_job("decision", job)


@app.get("/api/job")
def job_status():
    return S.job


@app.get("/api/state")
def state():
    return {
        "dataset": None if S.dataset is None else {"n_images": len(S.dataset.images), "labels": S.dataset.label_names,
                                                   "root": str(S.dataset.root)},
        "label_statistics": S.label_statistics,
        "model_choices": models.MODEL_CHOICES,
        "ranking_criteria": analysis.RANKING_CRITERIA,
        "model_choice": S.model_choice,
        "training_config": S.training_config,
        "default_training_config": TrainingConfig().model_dump(),
        "split": None if S.split is None else {k: len(v) for k, v in S.split.items()},
        "versions": S.versions,
        "current_version": S.current_version,
        "has_predictions": S.predictions is not None,
        "annotations": list(S.annotations.values()),
        "rounds": [{k: v for k, v in r.items() if k != "log"} for r in S.rounds],
        "finished": S.finished,
        "job": S.job,
        "model_provider": model_provider.PROVIDER,
        "image_size": S.cache.size if S.cache else None,
    }


app.mount("/", StaticFiles(directory=ROOT / "frontend", html=True), name="frontend")
