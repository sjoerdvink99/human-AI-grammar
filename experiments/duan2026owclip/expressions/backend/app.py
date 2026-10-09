"""FastAPI app: HTTP routes for every transformation, background jobs for model steps."""
from __future__ import annotations

import io
import threading
import traceback
import uuid

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image
from pydantic import BaseModel

from . import demo, pipeline, store, trainer

app = FastAPI(title="System X")
store.ensure_dirs()

# ---------------------------------------------------------------- jobs (for slow / generative steps)
JOBS: dict[str, dict] = {}


def start_job(name: str, fn) -> dict:
    jid = uuid.uuid4().hex[:10]
    job = {"id": jid, "name": name, "status": "running", "progress": "", "error": None, "result": None}
    JOBS[jid] = job

    def progress(msg: str):
        job["progress"] = msg

    def run():
        try:
            job["result"] = fn(progress)
            job["status"] = "done"
        except Exception as e:  # surfaced to UI
            traceback.print_exc()
            job["status"] = "error"
            job["error"] = str(e)

    threading.Thread(target=run, daemon=True).start()
    return job


@app.get("/api/jobs/{jid}")
def get_job(jid: str):
    if jid not in JOBS:
        raise HTTPException(404)
    return JOBS[jid]


def _guard(fn, *a, **kw):
    try:
        return fn(*a, **kw)
    except (ValueError, KeyError) as e:
        raise HTTPException(400, str(e))


def _cls(name: str) -> None:
    if name not in store.load()["classes"]:
        raise HTTPException(404, f"Unknown class {name!r}")


# ---------------------------------------------------------------- state
@app.get("/api/state")
def get_state():
    s = store.load()
    s["attributes"] = pipeline.ATTRIBUTES
    return s


@app.delete("/api/project")
def reset_project():
    store.save(store.empty_state())
    return {"ok": True}


class Vocab(BaseModel):
    known_vocabulary: list[str]


@app.put("/api/vocabulary")
def put_vocab(v: Vocab):
    with store.Txn() as s:
        s["known_vocabulary"] = [x.strip().lower() for x in v.known_vocabulary if x.strip()]
    return {"ok": True}


# ---------------------------------------------------------------- process 1
@app.post("/api/sources/demo")
def sources_demo():
    srcs = demo.generate()
    with store.Txn() as s:
        s.update(store.empty_state())
        s["source_images"] = srcs
    return {"count": len(srcs)}


@app.post("/api/sources/upload")
async def sources_upload(files: list[UploadFile] = File(...)):
    added = []
    for f in files:
        data = await f.read()
        try:
            im = Image.open(io.BytesIO(data)).convert("RGB")
        except Exception:
            raise HTTPException(400, f"{f.filename} is not an image")
        im.thumbnail((1280, 1280))
        sid = "s" + uuid.uuid4().hex[:8]
        rel = f"sources/{sid}.png"
        im.save(store.DATA / rel)
        added.append({"id": sid, "file": rel, "w": im.width, "h": im.height, "name": f.filename})
    with store.Txn() as s:
        s["source_images"] += added
    return {"count": len(added)}


@app.post("/api/p1/run")
def p1_run():
    if not store.load()["source_images"]:
        raise HTTPException(400, "Add source images first.")
    return start_job("process 1", lambda pr: pipeline.run_process_1(pr))


# ---------------------------------------------------------------- process 2
class ClusterReq(BaseModel):
    k: int | None = None


@app.post("/api/p2/cluster")
def p2_cluster(r: ClusterReq):
    return _guard(pipeline.p2_cluster, r.k)


class LassoReq(BaseModel):
    lasso_region: list[list[float]]


@app.post("/api/p2/lasso")
def p2_lasso(r: LassoReq):
    return {"selected_cluster_images": _guard(pipeline.p2_select_in_lasso, r.lasso_region)}


class AssignReq(BaseModel):
    class_name: str
    image_ids: list[str]
    via: str


@app.post("/api/assign")
def assign(r: AssignReq):
    return _guard(pipeline.assign_class_name, r.class_name, r.image_ids, r.via)


# ---------------------------------------------------------------- process 3
class SampleReq(BaseModel):
    n: int = 12


@app.post("/api/p3/sample")
def p3_sample(r: SampleReq):
    return {"sampled_images": pipeline.p3_sample(r.n)}


class MatchReq(BaseModel):
    seed_image: str
    k: int = 10


@app.post("/api/p3/match")
def p3_match(r: MatchReq):
    return {"related_images": _guard(pipeline.p3_match, r.seed_image, r.k)}


# ---------------------------------------------------------------- classes
class ActiveReq(BaseModel):
    name: str


@app.post("/api/classes/active")
def set_active(r: ActiveReq):
    _cls(r.name)
    with store.Txn() as s:
        s["active_class"] = r.name
    return {"ok": True}


@app.delete("/api/classes/{name}")
def delete_class(name: str):
    with store.Txn() as s:
        s["classes"].pop(name, None)
        if s["active_class"] == name:
            s["active_class"] = next(iter(s["classes"]), None)
    return {"ok": True}


# ---------------------------------------------------------------- process 4
class ClassReq(BaseModel):
    class_name: str


@app.post("/api/p4/generate")
def p4_generate(r: ClassReq):
    _cls(r.class_name)
    return start_job("process 4", lambda pr: pipeline.run_process_4(r.class_name))


class PhraseSel(BaseModel):
    class_name: str
    selected_phrases: list[str]


@app.put("/api/p4/selected")
def p4_selected(r: PhraseSel):
    _cls(r.class_name)
    with store.Txn() as s:
        cls = s["classes"][r.class_name]
        allowed = set(cls["feature_phrases"])
        cls["selected_phrases"] = [p for p in r.selected_phrases if p in allowed]
        return cls


# ---------------------------------------------------------------- process 5
@app.post("/api/p5/score")
def p5_score(r: ClassReq):
    _cls(r.class_name)
    if not store.load()["unknown_images"]:
        raise HTTPException(400, "No unknown images; run process 1 first.")
    return start_job("process 5", lambda pr: len(pipeline.p5_score(r.class_name, pr)))


class FilterReq(BaseModel):
    class_name: str
    filter_ranges: dict[str, list[float]]


@app.post("/api/p5/filter")
def p5_filter(r: FilterReq):
    _cls(r.class_name)
    return _guard(pipeline.p5_filter, r.class_name, r.filter_ranges)


class CuratedReq(BaseModel):
    class_name: str
    curated_simple: list[str]
    curated_hard: list[str]


@app.put("/api/p5/curated")
def p5_curated(r: CuratedReq):
    _cls(r.class_name)
    with store.Txn() as s:
        cls = s["classes"][r.class_name]
        cls["curated_simple"] = [i for i in r.curated_simple if i in cls["simple_candidates"]]
        cls["curated_hard"] = [i for i in r.curated_hard if i in cls["hard_candidates"]]
        return cls


# ---------------------------------------------------------------- processes 6 and 7
@app.post("/api/p6/train")
def p6_train(r: ClassReq):
    _cls(r.class_name)
    return start_job("process 6", lambda pr: bool(trainer.run_process_6(r.class_name, pr)))


@app.post("/api/p7/evaluate")
def p7_evaluate(r: ClassReq):
    _cls(r.class_name)
    return {"performance_metrics": _guard(trainer.evaluate_prompts, r.class_name)}


# ---------------------------------------------------------------- static
app.mount("/data", StaticFiles(directory=store.DATA), name="data")
FRONTEND = store.ROOT / "frontend"
app.mount("/static", StaticFiles(directory=FRONTEND), name="static")


@app.get("/")
def index():
    return FileResponse(FRONTEND / "index.html")
