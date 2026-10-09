"""FastAPI backend for System X — concept-based auditing of an image classifier.

Processes (see design.json / PLAN.md):
  P1 classify + decompose + embed + project   POST /api/process1          (job)
  P2 confusion matrix                         GET  /api/confusion
  P3 brush, pick, name, label examples        POST /api/select_region, /api/concepts/{c}/examples
  P4 expand, embed, train, score, refine      POST /api/concepts/{c}/train (job), /select_by_score, /feedback
  P5 concept impact analysis                  POST /api/concepts/{c}/impact, /impact_notes
  P6 second-model comparison                  POST /api/concepts/{c}/compare (job), /comparison_notes
"""
from __future__ import annotations

import json
import shutil
import threading
import traceback
from pathlib import Path

import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import dataset, model_steps, tools

ROOT = Path(__file__).resolve().parent.parent
RUN = ROOT / "data" / "run"
IMG_DIR, PATCH_DIR, AUG_DIR = RUN / "images", RUN / "patches", RUN / "aug"
STATE_FILE = RUN / "state.json"

lock = threading.RLock()
state: dict = {}
job: dict = {"name": None, "status": "idle", "done": 0, "total": 0, "error": None, "stage": ""}


def save():
    with lock:
        RUN.mkdir(parents=True, exist_ok=True)
        STATE_FILE.write_text(json.dumps(state))


def load():
    global state
    if STATE_FILE.exists():
        state = json.loads(STATE_FILE.read_text())
    else:
        reset_dataset(dataset.generate(IMG_DIR), dataset.CLASSES)


def reset_dataset(images, classes):
    global state
    state = {"classes": classes, "images": images, "patches": [], "concepts": {}, "grid": 2}
    shutil.rmtree(PATCH_DIR, ignore_errors=True)
    shutil.rmtree(AUG_DIR, ignore_errors=True)
    save()


def concept(name: str) -> dict:
    c = state["concepts"].get(name)
    if c is None:
        raise HTTPException(404, f"unknown concept {name}")
    return c


def start_job(name, fn):
    with lock:
        if job["status"] == "running":
            raise HTTPException(409, f"job '{job['name']}' is still running")
        job.update(name=name, status="running", done=0, total=0, error=None, stage="")

    def runner():
        try:
            fn()
            job["status"] = "done"
        except Exception as e:  # surfaced to the UI
            traceback.print_exc()
            job.update(status="error", error=str(e))
        save()
    threading.Thread(target=runner, daemon=True).start()
    return dict(job)


def stage(name, total):
    job.update(stage=name, done=0, total=total)


def tick(n):
    with lock:
        job["done"] += n


app = FastAPI(title="System X")


@app.on_event("startup")
def _startup():
    load()


@app.get("/api/state")
def get_state():
    return {"classes": state["classes"], "images": state["images"], "patches": state["patches"],
            "attributes": model_steps.ATTRIBUTES,
            "concepts": state["concepts"], "job": job}


@app.get("/api/job")
def get_job():
    return job


# ---------------------------------------------------------------- dataset (r1 + r2)
class GenReq(BaseModel):
    per_class: int = 12
    seed: int = 7


@app.post("/api/dataset/generate")
def generate(req: GenReq):
    shutil.rmtree(IMG_DIR, ignore_errors=True)
    reset_dataset(dataset.generate(IMG_DIR, req.per_class, req.seed), dataset.CLASSES)
    return get_state()


@app.post("/api/dataset/upload")
async def upload(files: list[UploadFile] = File(...), labels: str = Form(...),
                 classes: str = Form(...)):
    """Upload images with their true labels. `labels` is a JSON list aligned with `files`;
    `classes` is a comma-separated class set. True labels must belong to the class set."""
    class_list = [c.strip() for c in classes.split(",") if c.strip()]
    label_list = json.loads(labels)
    if len(label_list) != len(files):
        raise HTTPException(400, "one label per file required")
    bad = [l for l in label_list if l not in class_list]
    if bad:
        raise HTTPException(400, f"labels not in class set: {sorted(set(bad))}")
    shutil.rmtree(IMG_DIR, ignore_errors=True)
    IMG_DIR.mkdir(parents=True)
    from PIL import Image
    images = []
    for k, (f, lab) in enumerate(zip(files, label_list)):
        name = f"img_{k:03d}.png"
        im = Image.open(f.file).convert("RGB")
        im.thumbnail((256, 256))
        im.save(IMG_DIR / name)
        images.append({"id": name[:-4], "file": name, "true_label": lab, "meta": {"original": f.filename}})
    reset_dataset(images, class_list)
    return get_state()


# ---------------------------------------------------------------- P1
def run_process1():
    imgs = state["images"]
    # [model_1 assign] r1 -> r3
    stage("model_1 assign: classifying images", len(imgs))
    preds = model_steps.assign_labels(
        [{"id": i["id"], "path": str(IMG_DIR / i["file"])} for i in imgs], state["classes"], tick)
    for i in imgs:
        i["pred_label"] = preds[i["id"]]["label"]
        i["confidence"] = preds[i["id"]]["confidence"]
    save()
    # [tool_1 decompose] r1 -> r4
    stage("tool_1 decompose: cutting patches", 1)
    patches = tools.decompose(imgs, IMG_DIR, PATCH_DIR, state.get("grid", 2))
    tick(1)
    # [model_1 extract] r4 -> r5
    stage("model_1 extract: patch features", len(patches))
    feats = model_steps.extract_features(
        [{"id": p["id"], "path": str(PATCH_DIR / p["file"])} for p in patches], tick)
    for p in patches:
        p["features"] = feats[p["id"]]
    # [tool_2 translate] r5 -> r6
    stage("tool_2 translate: projecting", 1)
    xy = tools.project(np.array([p["features"] for p in patches]))
    for p, (x, y) in zip(patches, xy):
        p["xy"] = [float(x), float(y)]
    tick(1)
    with lock:
        state["patches"] = patches
        state["concepts"] = {}
    # [tool_2 compose] r6 -> r7 is rendered by the frontend from state.patches


@app.post("/api/process1")
def process1():
    return start_job("process1", run_process1)


# ---------------------------------------------------------------- P2
@app.get("/api/confusion")
def confusion():
    """[tool_4 evaluate] r3 + r2 -> r8; the frontend translates it into the heat-map r9."""
    return tools.confusion_matrix(state["images"], state["classes"])


# ---------------------------------------------------------------- P3
class Region(BaseModel):
    x0: float
    y0: float
    x1: float
    y1: float


@app.post("/api/select_region")
def select_region(r: Region):
    """[tool_2 select] r7 + r10 -> r11."""
    return tools.select_in_region(state["patches"], r.model_dump())


class Examples(BaseModel):
    patch_ids: list[str]
    label: str  # positive | negative | remove
    description: str = ""


@app.post("/api/concepts/{name}/examples")
def assign_examples(name: str, req: Examples):
    """[human assign] r12 + r13 -> r14 examples + r15 labels."""
    name = name.strip()
    if not name:
        raise HTTPException(400, "concept name required")
    if req.label not in ("positive", "negative", "remove"):
        raise HTTPException(400, "label must be positive, negative or remove")
    valid = {p["id"] for p in state["patches"]}
    with lock:
        c = state["concepts"].setdefault(name, {"name": name, "description": "", "examples": [],
                                                "rounds": [], "aug_features": {}})
        if req.description:
            c["description"] = req.description
        ex = {e["patch_id"]: e for e in c["examples"]}
        for pid in req.patch_ids:
            if pid not in valid:
                continue
            if req.label == "remove":
                ex.pop(pid, None)
            else:
                ex[pid] = {"patch_id": pid, "label": req.label}
        c["examples"] = list(ex.values())
    save()
    return c


@app.delete("/api/concepts/{name}")
def delete_concept(name: str):
    state["concepts"].pop(name, None)
    save()
    return {"ok": True}


# ---------------------------------------------------------------- P4
def run_train(name):
    c = concept(name)
    examples = list(c["examples"])
    # [tool_3 expand] r14 + r15 -> r16
    stage("tool_3 expand: augmenting examples", 1)
    augmented = tools.expand(examples, PATCH_DIR, AUG_DIR)
    tick(1)
    # [model_1 extract] r16 -> r17 (originals reuse r5 unchanged)
    by_id = {p["id"]: p for p in state["patches"]}
    need = [a for a in augmented if a["aug"] != "original" and a["id"] not in c["aug_features"]]
    stage("model_1 extract: features of augmented examples", len(need))
    if need:
        c["aug_features"].update(model_steps.extract_features(need, tick))
    train_set = [{"features": by_id[a["id"]]["features"] if a["aug"] == "original"
                  else c["aug_features"][a["id"]], "label": a["label"]} for a in augmented]
    # [model_2 train] r17 + r15 -> r18
    stage("model_2 train: learning concept vector", 1)
    prev = c["rounds"][-1]["vector"] if c["rounds"] else None
    vector = model_steps.train_concept(name + (f" ({c['description']})" if c["description"] else ""),
                                       train_set, prev and {"weights": prev["weights"], "bias": prev["bias"]})
    tick(1)
    # [model_2 evaluate] r18 + r5 -> r19
    stage("model_2 evaluate: scoring all patches", len(state["patches"]))
    scores = model_steps.evaluate_concept(name, vector, state["patches"])
    job["done"] = len(state["patches"])
    with lock:
        c["rounds"].append({"round": len(c["rounds"]) + 1, "vector": vector, "scores": scores,
                            "n_pos": sum(e["label"] == "positive" for e in examples),
                            "n_neg": sum(e["label"] == "negative" for e in examples),
                            "n_augmented": len(augmented), "feedback": ""})


@app.post("/api/concepts/{name}/train")
def train(name: str):
    c = concept(name)
    if not any(e["label"] == "positive" for e in c["examples"]):
        raise HTTPException(400, "label at least one positive example first")
    return start_job(f"train:{name}", lambda: run_train(name))


class ScoreFilter(BaseModel):
    min: float = 0.5
    max: float = 1.0
    limit: int = 60
    round: int | None = None


def _round(c, r=None):
    if not c["rounds"]:
        raise HTTPException(400, "concept not trained yet")
    return c["rounds"][(r or len(c["rounds"])) - 1]


@app.post("/api/concepts/{name}/select_by_score")
def select_by_score(name: str, f: ScoreFilter):
    """[tool_2 select] r20 + r21 -> r22."""
    rd = _round(concept(name), f.round)
    sel = tools.select_by_score(state["patches"], rd["scores"], f.model_dump())
    return [{**p, "score": rd["scores"][p["id"]]} for p in sel]


class Text(BaseModel):
    text: str
    round: int | None = None


@app.post("/api/concepts/{name}/feedback")
def feedback(name: str, t: Text):
    """[human evaluate] r22 -> r23 (stored with the round it judges)."""
    _round(concept(name), t.round)["feedback"] = t.text
    save()
    return {"ok": True}


# ---------------------------------------------------------------- P5
class ImpactReq(BaseModel):
    threshold: float = 0.6
    round: int | None = None


@app.post("/api/concepts/{name}/impact")
def impact(name: str, req: ImpactReq):
    c = concept(name)
    rd = _round(c, req.round)
    if not all(i.get("pred_label") for i in state["images"]):
        raise HTTPException(400, "run process 1 first")
    # [tool_4 select] r19 -> r24
    sel = tools.select_concept_patches(state["patches"], rd["scores"], req.threshold)
    # [tool_1 extract] r24 -> r25
    imgs = tools.extract_images(sel, state["images"])
    ids = {i["id"] for i in imgs}
    # [tool_4 evaluate] -> r26 + r27
    per_image, table = tools.evaluate_concept_impact(state["images"], state["patches"], rd["scores"],
                                                     ids, state["classes"])
    c["impact"] = {"round": rd["round"], "threshold": req.threshold,
                   "patch_ids": [p["id"] for p in sel], "image_ids": sorted(ids),
                   "image_scores": per_image, "table": table,
                   "notes": c.get("impact", {}).get("notes", "")}
    c.pop("comparison", None)
    save()
    return c["impact"]


@app.post("/api/concepts/{name}/impact_notes")
def impact_notes(name: str, t: Text):
    """[human evaluate] r28 -> r29."""
    c = concept(name)
    if "impact" not in c:
        raise HTTPException(400, "run the impact analysis first")
    c["impact"]["notes"] = t.text
    save()
    return {"ok": True}


# ---------------------------------------------------------------- P6
class Model3Config(BaseModel):
    model: str = "sonnet"
    guidance: str = ""


def run_compare(name, cfg: dict):
    c = concept(name)
    imgs = [i for i in state["images"] if i["id"] in set(c["impact"]["image_ids"])]
    stage(f"model_3 assign ({cfg['model']}): relabelling concept images", len(imgs))
    # [model_3 assign] r25 + r30 -> r31
    labels = model_steps.assign_labels_model3(
        [{"id": i["id"], "path": str(IMG_DIR / i["file"])} for i in imgs], state["classes"], cfg)
    job["done"] = len(imgs)
    rows = tools.compare_models(imgs, labels)                         # r32
    summary = tools.summarize_comparison(rows, state["classes"])      # r33
    c["comparison"] = {"config": cfg, "labels": labels, "rows": rows, "summary": summary, "notes": ""}


@app.post("/api/concepts/{name}/compare")
def compare(name: str, cfg: Model3Config):
    c = concept(name)
    if not c.get("impact") or not c["impact"]["image_ids"]:
        raise HTTPException(400, "run the impact analysis (with at least one concept image) first")
    if cfg.model not in ("haiku", "sonnet", "opus"):
        raise HTTPException(400, "model must be haiku, sonnet or opus")
    return start_job(f"compare:{name}", lambda: run_compare(name, cfg.model_dump()))


@app.post("/api/concepts/{name}/comparison_notes")
def comparison_notes(name: str, t: Text):
    """[human evaluate] r34 -> r35."""
    c = concept(name)
    if "comparison" not in c:
        raise HTTPException(400, "run the comparison first")
    c["comparison"]["notes"] = t.text
    save()
    return {"ok": True}


# ---------------------------------------------------------------- static
RUN.mkdir(parents=True, exist_ok=True)
for d in (IMG_DIR, PATCH_DIR, AUG_DIR):
    d.mkdir(parents=True, exist_ok=True)
app.mount("/files/images", StaticFiles(directory=IMG_DIR), name="images")
app.mount("/files/patches", StaticFiles(directory=PATCH_DIR), name="patches")
app.mount("/static", StaticFiles(directory=ROOT / "frontend"), name="static")


@app.get("/")
def index():
    return FileResponse(ROOT / "frontend" / "index.html")
