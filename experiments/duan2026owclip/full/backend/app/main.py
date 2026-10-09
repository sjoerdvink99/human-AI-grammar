"""HTTP API. Each endpoint names the design transformation it implements."""
from __future__ import annotations

import threading
import traceback
from dataclasses import asdict
from pathlib import Path

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import tools, training
from .state import CROPS, IMAGES, NewClass, store

app = FastAPI(title="System X")
FRONTEND = Path(__file__).resolve().parents[2] / "frontend" / "dist"


# ---------------------------------------------------------------- background jobs
class Job:
    def __init__(self):
        self.lock = threading.Lock()
        self.state = {"kind": None, "running": False, "message": "", "progress": 0.0, "error": "", "result": None}

    def start(self, kind: str, fn):
        with self.lock:
            if self.state["running"]:
                raise HTTPException(409, f"A '{self.state['kind']}' job is already running.")
            self.state = {"kind": kind, "running": True, "message": "starting", "progress": 0.0, "error": "", "result": None}

        def progress(msg: str, frac: float):
            self.state.update(message=msg, progress=round(frac, 3))

        def run():
            try:
                self.state["result"] = fn(progress)
            except Exception as e:  # noqa: BLE001
                traceback.print_exc()
                self.state["error"] = str(e)
            finally:
                self.state["running"] = False

        threading.Thread(target=run, daemon=True).start()
        return self.state


job = Job()


def _cls(name: str) -> NewClass:
    if name not in store.classes:
        raise HTTPException(404, f"No class '{name}'")
    return store.classes[name]


def _crop_json(i: int, score: float | None = None) -> dict:
    c = store.crops[i]
    d = {"id": c.id, "image": c.image, "label": c.label, "label_score": round(c.label_score, 3)}
    if score is not None:
        d["score"] = round(score, 4)
    return d


# ---------------------------------------------------------------- overview
@app.get("/api/state")
def get_state():
    labels: dict[str, int] = {}
    for c in store.crops:
        labels[c.label] = labels.get(c.label, 0) + 1
    files = [p.name for p in IMAGES.iterdir() if p.suffix.lower() in tools.IMAGE_EXT]
    return {
        "settings": asdict(store.settings),
        "image_files": len(files),
        "processed_images": sum(1 for v in store.source_images.values() if v.get("proposed")),
        "crops": len(store.crops),
        "label_counts": labels,
        "unknown": labels.get("unknown", 0),
        "classes": [
            {"name": c.name, "origin": c.origin, "trained": c.trained, "phrase_status": c.phrase_status,
             "selected_phrases": len(c.selected_phrases), "curated_simple": len(c.curated_simple),
             "curated_hard": len(c.curated_hard)}
            for c in store.classes.values()
        ],
        "has_projection": bool(store.projection),
        "job": job.state,
        "rounds": len(store.metrics),
    }


@app.get("/api/job")
def get_job():
    return job.state


class SettingsIn(BaseModel):
    known_classes: list[str]
    min_cosine: float
    min_prob: float


@app.post("/api/settings")
def set_settings(s: SettingsIn):
    known = [k.strip().lower() for k in s.known_classes if k.strip()]
    if not known:
        raise HTTPException(400, "At least one known class is required.")
    store.settings.known_classes = list(dict.fromkeys(known))
    store.settings.min_cosine, store.settings.min_prob = s.min_cosine, s.min_prob
    store.save()
    return asdict(store.settings)


# ---------------------------------------------------------------- process 1
@app.post("/api/images")
async def upload_images(files: list[UploadFile] = File(...)):
    n = 0
    for f in files:
        name = Path(f.filename or "").name
        if Path(name).suffix.lower() in tools.IMAGE_EXT:
            (IMAGES / name).write_bytes(await f.read())
            n += 1
    return {"saved": n}


@app.post("/api/images/sample")
def fetch_sample(n: int = 200):
    import importlib.util

    spec = importlib.util.spec_from_file_location("fetch_sample", Path(__file__).resolve().parents[1] / "scripts" / "fetch_sample.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return job.start("sample", lambda p: {"images": mod.fetch(n, lambda a, b: p(f"downloading {a}/{b}", a / b))})


@app.post("/api/process")
def process():
    """source_images_1 -> model_1 extract -> model_2 assign -> tool_2 select -> model_2 translate."""
    return job.start("process", tools.process_images)


@app.post("/api/reset")
def reset():
    if job.state["running"]:
        raise HTTPException(409, "A job is running.")
    store.reset()
    return {"ok": True}


# ---------------------------------------------------------------- process 2
@app.get("/api/clusters")
def get_clusters():
    return store.projection or {"k": 0, "points": []}


class ClusterIn(BaseModel):
    k: int = 8


@app.post("/api/clusters")
def make_clusters(body: ClusterIn):
    """[tool_1 assign] K-means + [tool_1 translate] t-SNE."""
    try:
        return tools.cluster_and_project(body.k)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e


class LassoIn(BaseModel):
    polygon: list[list[float]]


@app.post("/api/lasso")
def lasso(body: LassoIn):
    """[tool_2 select] lasso_region_1 -> selected_cluster_images_1."""
    return [_crop_json(i) for i in tools.select_in_lasso(body.polygon)]


# ---------------------------------------------------------------- process 3
@app.get("/api/sample")
def sample(n: int = 48, seed: int | None = None):
    """[tool_2 select] sampled_images_1."""
    return [_crop_json(i) for i in tools.sample_unknown(n, seed)]


@app.get("/api/related/{crop_id}")
def related(crop_id: int, k: int = 100):
    """[tool_2 match] seed_image_1 -> related_images_1."""
    if not 0 <= crop_id < len(store.crops):
        raise HTTPException(404, "No such crop")
    return [_crop_json(r["id"], r["score"]) for r in tools.match_related(crop_id, k)]


# ---------------------------------------------------------------- naming (human assign) -> processes 4 and 5
class ClassIn(BaseModel):
    name: str
    origin: str
    example_ids: list[int] = []


@app.post("/api/classes")
def create_class(body: ClassIn):
    """[human assign] class_name_1; starts process 4 (phrases) and process 5 (similarity)."""
    try:
        name = tools.validate_class_name(body.name)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    cls = NewClass(name=name, origin=body.origin, example_ids=body.example_ids)
    with store.lock:
        store.classes[name] = cls
        tools.compute_similarity(cls)  # process 5: model_2 evaluate
    store.save()
    threading.Thread(target=tools.generate_phrases, args=(name,), daemon=True).start()  # process 4
    return class_detail(name)


@app.get("/api/classes/{name}")
def class_detail(name: str):
    c = _cls(name)
    d = asdict(c)
    d.pop("similarity_ids")
    d.pop("similarity_scores")
    d["training_summary"] = {k: v for k, v in c.training_summary.items() if k not in ("val_ids", "val_neg_ids")}
    return d


@app.delete("/api/classes/{name}")
def delete_class(name: str):
    c = _cls(name)
    if c.trained:
        raise HTTPException(400, "Trained classes are part of the detector and cannot be deleted.")
    del store.classes[name]
    store.save()
    return {"ok": True}


@app.post("/api/classes/{name}/phrases/generate")
def regenerate_phrases(name: str):
    """[tool_2 compose] -> [model_3 generate]~ -> [tool_2 decompose], again."""
    c = _cls(name)
    if c.phrase_status == "generating":
        raise HTTPException(409, "Already generating.")
    c.phrase_status = "generating"
    threading.Thread(target=tools.generate_phrases, args=(name,), daemon=True).start()
    return {"status": "generating"}


class PhraseSel(BaseModel):
    selected: list[str]


@app.post("/api/classes/{name}/phrases/select")
def select_phrases(name: str, body: PhraseSel):
    """[human select] feature_phrases_1 -> selected_phrases_1."""
    c = _cls(name)
    c.selected_phrases = [p for p in body.selected if p in c.feature_phrases]
    store.save()
    return {"selected_phrases": c.selected_phrases}


@app.get("/api/classes/{name}/similarity")
def similarity(name: str):
    """similarity_scores_1 (the client draws similarity_distribution_1)."""
    c = _cls(name)
    return {"scores": c.similarity_scores, "ranges": c.filter_ranges}


@app.post("/api/classes/{name}/similarity/recompute")
def recompute_similarity(name: str):
    c = _cls(name)
    tools.compute_similarity(c)
    store.save()
    return similarity(name)


class RangesIn(BaseModel):
    simple: list[float]
    hard: list[float]


@app.post("/api/classes/{name}/candidates")
def candidates(name: str, body: RangesIn):
    """[human specify] filter_ranges_1 -> [tool_2 select] simple/hard candidates."""
    c = _cls(name)
    res = tools.select_by_ranges(c, {"simple": body.simple, "hard": body.hard})
    store.save()
    return {k: [_crop_json(x["id"], x["score"]) for x in v] for k, v in res.items()}


class CurateIn(BaseModel):
    curated_simple: list[int]
    curated_hard: list[int]


@app.post("/api/classes/{name}/curate")
def curate(name: str, body: CurateIn):
    """[human select] x2: curated_simple_1 and curated_hard_1."""
    c = _cls(name)
    valid = set(c.similarity_ids)
    c.curated_simple = [i for i in body.curated_simple if i in valid]
    c.curated_hard = [i for i in body.curated_hard if i in valid and i not in set(c.curated_simple)]
    store.save()
    return {"curated_simple": c.curated_simple, "curated_hard": c.curated_hard}


# ---------------------------------------------------------------- processes 6 and 7
@app.post("/api/classes/{name}/train")
def train(name: str):
    c = _cls(name)
    if c.trained:
        raise HTTPException(400, "This class is already part of the detector.")
    if not c.selected_phrases or not (c.curated_simple or c.curated_hard):
        raise HTTPException(400, "Select phrases and keep images before training.")
    return job.start("train", lambda p: training.run_training(name, p))


@app.get("/api/metrics")
def metrics():
    return store.metrics


@app.get("/api/detections")
def detections(label: str, n: int = 48):
    """Per-class detection results of the updated detector."""
    items = sorted((c for c in store.crops if c.label == label), key=lambda c: -c.label_score)[:n]
    return [_crop_json(c.id) for c in items]


@app.get("/api/images/{image}/detections")
def image_detections(image: str):
    info = store.source_images.get(image)
    if not info:
        raise HTTPException(404, "Unknown image")
    return {
        "image": image, "w": info["w"], "h": info["h"],
        "boxes": [{"id": c.id, "box": c.box, "label": c.label, "score": round(c.label_score, 3)}
                  for c in store.crops if c.image == image],
    }


# ---------------------------------------------------------------- files
app.mount("/files/images", StaticFiles(directory=IMAGES), name="images")
app.mount("/files/crops", StaticFiles(directory=CROPS), name="crops")

if FRONTEND.exists():
    app.mount("/assets", StaticFiles(directory=FRONTEND / "assets"), name="assets")

    @app.get("/{path:path}")
    def spa(path: str):
        return FileResponse(FRONTEND / "index.html")
