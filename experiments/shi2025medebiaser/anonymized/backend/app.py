"""FastAPI backend. Each endpoint is one (or a chain of) design transformation(s)."""
from __future__ import annotations

import csv
import io
import os
import shutil
from typing import Literal

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import sample_data, tools
from .model_assign import assign_labels
from .state import Store, new_round

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMAGE_EXT = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"}

app = FastAPI(title="System X")
store = Store()


def _err(code: int, msg: str):
    raise HTTPException(code, msg)


def _round() -> dict:
    r = store.current_round
    if r is None:
        _err(409, "Finish the setup (Process 1) first.")
    return r


# ------------------------------------------------------------------ state
@app.get("/api/state")
def get_state():
    s = store.s
    return {**s, "truth": store.truth() if s["target"] else {}}


# ------------------------------------------------------------------ Process 1: r1 + r2 -> [tool extract] -> r3
def _ingest(images: list[tuple[str, bytes]], csv_bytes: bytes) -> dict:
    text = csv_bytes.decode("utf-8-sig")
    reader = csv.DictReader(io.StringIO(text))
    rows = [dict(r) for r in reader]
    columns = reader.fieldnames or []
    if "filename" not in columns:
        _err(400, "The metadata CSV needs a 'filename' column that matches the image file names.")
    with store.lock:
        store.reset_dataset()
        names = []
        for name, data in images:
            name = os.path.basename(name)
            if os.path.splitext(name)[1].lower() not in IMAGE_EXT:
                continue
            with open(store.image_path(name), "wb") as f:
                f.write(data)
            names.append(name)
        names.sort()
        store.s["images"] = names
        for n in names:
            shutil.copyfile(store.image_path(n), store.blind_path(n))
        present = set(names)
        store.s["metadata"] = [r for r in rows if r.get("filename") in present]
        store.s["columns"] = columns
        store.s["profile"] = tools.extract_profile(rows, columns, present)
        store.s["profile"]["unmatched_rows"] = len(rows) - len(store.s["metadata"])
        store.save()
    return get_state()


@app.post("/api/dataset")
async def upload_dataset(images: list[UploadFile] = File(...), metadata: UploadFile = File(...)):
    imgs = [(f.filename or "", await f.read()) for f in images]
    return _ingest(imgs, await metadata.read())


@app.post("/api/dataset/sample")
def sample_dataset():
    imgs, csv_bytes = sample_data.generate()
    return _ingest(imgs, csv_bytes)


# ------------------------------------------------------------------ Process 1: r5 + r6 -> [tool decompose] -> [tool train]
class Config(BaseModel):
    task: str = Field(min_length=3, max_length=500)
    train_frac: float = Field(0.6, gt=0.1, lt=0.95)
    val_frac: float = Field(0.2, gt=0.02, lt=0.8)
    seed: int = 42
    grid: int = Field(6, ge=3, le=12)
    annotation_weight: float = Field(0.6, ge=0.0, le=1.0)


class SetupIn(BaseModel):
    target: str
    config: Config


@app.post("/api/setup")
def setup(body: SetupIn):
    s = store.s
    if not s["metadata"]:
        _err(409, "Load a dataset first.")
    if body.target not in s["columns"] or body.target == "filename":
        _err(400, "Choose a label column from the metadata.")
    if body.config.train_frac + body.config.val_frac >= 1:
        _err(400, "train + validation fraction must leave room for a test set.")
    classes = {str(r.get(body.target, "")).strip() for r in s["metadata"]} - {""}
    if not 2 <= len(classes) <= 20:
        _err(400, f"The label column must have 2–20 distinct values (it has {len(classes)}).")
    with store.lock:
        s["target"] = body.target
        s["config"] = body.config.model_dump()
        split = tools.decompose_split(s["metadata"], body.target, body.config.train_frac, body.config.val_frac, body.config.seed)
        s["splits"] = split
        s["models"], s["rounds"] = [], []
        shutil.rmtree(store.overlay_dir, ignore_errors=True)
        m = tools.train_model(split["train"], store.truth(), store.image_path, body.config.grid, source="initial")
        v = store.add_model(m)
        s["active_model"] = v
        s["rounds"].append(new_round(1, v))
        store.save()
    return get_state()


# ------------------------------------------------------------------ Process 2: [model assign] -> r11 -> [tool translate] -> r12
def _assign_and_render(model_version: int, tag: str) -> tuple[list[dict], dict]:
    s = store.s
    model = store.model(model_version)
    preds = assign_labels(s["splits"]["val"], store.blind_path, s["config"]["task"], model)
    tools.render_overlays(preds, store.image_path, model["grid"], os.path.join(store.overlay_dir, tag))
    metrics = tools.evaluate(preds, store.truth(), model)
    return preds, metrics


@app.post("/api/round/assign")
def round_assign():
    r = _round()
    preds, metrics = _assign_and_render(r["model_before"], f"r{r['round']}a")
    with store.lock:
        r.update(predictions=preds, baseline=metrics, cell=None, ranked=None, annotations={},
                 model_after=None, new_predictions=None, metrics=None, reviews=[], approved=[])
        store.save()
    return get_state()


# ------------------------------------------------------------------ Process 2: r13 + r14 -> [tool rank] -> r15
class CellIn(BaseModel):
    true_class: str
    pred_class: str


@app.post("/api/round/rank")
def round_rank(body: CellIn):
    r = _round()
    if not r["predictions"]:
        _err(409, "Run the model first.")
    rows = {row["filename"]: row for row in store.s["metadata"]}
    ranked = tools.rank_cell(r["predictions"], store.truth(), body.true_class, body.pred_class, rows)
    with store.lock:
        r["cell"] = body.model_dump()
        r["ranked"] = ranked
        store.save()
    return get_state()


# ------------------------------------------------------------------ Process 2: r16 (picked) + r17 (rectangles)
class Box(BaseModel):
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    w: float = Field(gt=0, le=1)
    h: float = Field(gt=0, le=1)


class AnnotationsIn(BaseModel):
    annotations: dict[str, list[Box]]


@app.post("/api/round/annotations")
def round_annotations(body: AnnotationsIn):
    r = _round()
    valid = set(store.s["images"])
    ann = {f: [b.model_dump() for b in boxes] for f, boxes in body.annotations.items() if f in valid}
    with store.lock:
        r["annotations"] = ann
        store.save()
    return get_state()


# ------------------------------------------------------------------ Process 2: [tool train] -> r10_2 -> [model assign] -> r18
#                                                                    -> [tool evaluate] -> r19 -> [tool translate] -> r20
def _train_from(guidance: list[dict], source: str, base_version: int) -> int:
    s = store.s
    cfg = s["config"]
    m = tools.train_model(s["splits"]["train"], store.truth(), store.image_path, cfg["grid"],
                          prev=store.model(base_version), guidance=guidance,
                          weight=cfg["annotation_weight"], source=source)
    return store.add_model(m)


@app.post("/api/round/refine")
def round_refine():
    r = _round()
    ann = {f: b for f, b in r["annotations"].items() if b}
    if not ann:
        _err(409, "Draw at least one region on a selected image first.")
    grid = store.s["config"]["grid"]
    guidance = [{"filename": f, "mask": tools.boxes_to_mask(b, grid).tolist()} for f, b in ann.items()]
    with store.lock:
        v = _train_from(guidance, f"round {r['round']} annotations", r["model_before"])
        r["model_after"] = v
        store.save()
    preds, metrics = _assign_and_render(v, f"r{r['round']}b")
    with store.lock:
        r.update(new_predictions=preds, metrics=metrics, reviews=[], decision=None)
        store.save()
    return get_state()


# ------------------------------------------------------------------ Process 2: [human_2 evaluate] -> r21
class ReviewIn(BaseModel):
    reviewer: str = Field("reviewer", max_length=80)
    text: str = Field(min_length=1, max_length=4000)


@app.post("/api/round/review")
def round_review(body: ReviewIn):
    r = _round()
    if not r["metrics"]:
        _err(409, "There is no refined model to review yet.")
    with store.lock:
        r["reviews"].append(body.model_dump())
        store.save()
    return get_state()


# ------------------------------------------------------------------ Process 2: [human_1 evaluate] -> back to the round start
class DecisionIn(BaseModel):
    decision: Literal["accept", "revert"]


@app.post("/api/round/decision")
def round_decision(body: DecisionIn):
    r = _round()
    if not r["metrics"]:
        _err(409, "Retrain and evaluate first.")
    if not r["reviews"]:
        _err(409, "Wait for the reviewer's feedback before deciding.")
    with store.lock:
        r["decision"] = body.decision
        keep = r["model_after"] if body.decision == "accept" else r["model_before"]
        store.s["active_model"] = keep
        store.s["rounds"].append(new_round(r["round"] + 1, keep))
        store.save()
    return get_state()


# ------------------------------------------------------------------ Process 3: r12 -> [human select] -> r22 -> [tool translate] -> r23 -> [tool train] -> r10_2
class ApproveIn(BaseModel):
    approved: list[str]


@app.post("/api/round/approve")
def round_approve(body: ApproveIn):
    r = _round()
    if not r["predictions"]:
        _err(409, "Run the model first so there are saliency maps to approve.")
    masks = tools.saliency_to_masks(r["predictions"], body.approved, store.s["config"]["grid"])
    if not masks:
        _err(400, "Select at least one saliency map with evidence cells.")
    with store.lock:
        v = _train_from(masks, f"round {r['round']} approved explanations", r["model_before"])
        r["approved"] = [m["filename"] for m in masks]
        r["model_after"] = v
        r["decision"] = "approved_explanations"
        store.s["active_model"] = v
        store.s["rounds"].append(new_round(r["round"] + 1, v))  # Process 2 continues with r10_2
        store.save()
    return get_state()


# ------------------------------------------------------------------ files
@app.get("/api/images/{name}")
def image(name: str):
    if name not in store.s["images"]:
        _err(404, "unknown image")
    return FileResponse(store.image_path(name))


@app.get("/api/overlays/{tag}/{name}")
def overlay(tag: str, name: str):
    path = os.path.join(store.overlay_dir, os.path.basename(tag), os.path.splitext(os.path.basename(name))[0] + ".png")
    if not os.path.exists(path):
        _err(404, "no overlay")
    return FileResponse(path)


app.mount("/", StaticFiles(directory=os.path.join(ROOT, "frontend"), html=True), name="frontend")
