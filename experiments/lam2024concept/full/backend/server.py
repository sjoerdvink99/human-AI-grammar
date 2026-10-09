"""FastAPI server exposing the workbench. Run: .venv/bin/uvicorn server:app --port 8000"""
from __future__ import annotations

import os
import threading
import time
import traceback
from pathlib import Path
from typing import Callable

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from concept_induction.session import Session
from concept_induction.types import ConceptSpec, Filter, Settings, Slice

ROOT = Path(__file__).parent
DATA = ROOT / "data"
session = Session(Path(os.environ.get("CI_SESSION_FILE", DATA / "session.json")))
app = FastAPI(title="Concept induction workbench")


# ---------- background jobs (all `~` model steps) ----------
class Job:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.state = {"id": 0, "kind": None, "status": "idle", "messages": [], "error": None,
                      "result": None, "started": None, "finished": None}

    def start(self, kind: str, fn: Callable[[Callable[[str], None]], object]) -> dict:
        with self.lock:
            if self.state["status"] == "running":
                raise HTTPException(409, f"a job is already running ({self.state['kind']})")
            jid = self.state["id"] + 1
            self.state = {"id": jid, "kind": kind, "status": "running", "messages": [], "error": None,
                          "result": None, "started": time.time(), "finished": None}

        def progress(msg: str) -> None:
            self.state["messages"].append({"t": time.time(), "msg": msg})

        def run() -> None:
            try:
                res = fn(progress)
                self.state.update(status="done", result=res, finished=time.time())
            except Exception as e:  # surface errors to the UI
                traceback.print_exc()
                self.state.update(status="error", error=str(e), finished=time.time())

        threading.Thread(target=run, daemon=True).start()
        return dict(self.state)


job = Job()


def _bad(e: Exception) -> HTTPException:
    return HTTPException(400, str(e))


# ---------- state ----------
@app.get("/api/state")
def get_state() -> dict:
    st = session.state
    return {
        "dataset_name": st.dataset_name,
        "columns": st.columns,
        "n_docs": len(st.dataset),
        "docs": [d.model_dump() for d in st.dataset],
        "settings": st.settings.model_dump(),
        "concepts": [c.model_dump(exclude={"subconcepts"}) for c in st.concepts],
        "slices": [s.model_dump() for s in st.slices],
        "matches": st.matches,
        "prevalence": session.prevalence(),
        "rounds": st.rounds,
        "last_round": st.last_round,
        "n_induction_examples": None if st.induction_examples is None else len(st.induction_examples),
    }


@app.get("/api/job")
def get_job() -> dict:
    return job.state


# ---------- process 1 ----------
@app.post("/api/dataset")
async def upload_dataset(file: UploadFile = File(...)) -> dict:
    raw = (await file.read()).decode("utf-8-sig", errors="replace")
    try:
        session.load_csv(file.filename or "dataset.csv", raw)
    except Exception as e:
        raise _bad(e)
    return get_state()


@app.post("/api/dataset/sample")
def load_sample() -> dict:
    p = DATA / "sample_reviews.csv"
    session.load_csv(p.name, p.read_text())
    return get_state()


@app.put("/api/settings")
def put_settings(s: Settings) -> dict:
    try:
        session.update_settings(s)
    except Exception as e:
        raise _bad(e)
    return get_state()


@app.post("/api/prepare")
def prepare() -> dict:
    try:
        session.prepare()
    except Exception as e:
        raise _bad(e)
    return get_state()


# ---------- process 2 ----------
@app.post("/api/induce")
def induce() -> dict:
    if not session.state.dataset:
        raise HTTPException(400, "upload a dataset first")
    return job.start("induction", lambda p: session.run_induction(p))


# ---------- processes 4, 7 ----------
class SliceIn(BaseModel):
    name: str
    filters: list[Filter]


@app.post("/api/slices")
def add_slice(sl: SliceIn) -> dict:
    if not sl.name.strip():
        raise HTTPException(400, "slice needs a name")
    session.add_slice(Slice(name=sl.name.strip(), filters=sl.filters))
    return get_state()


@app.delete("/api/slices/{sid}")
def del_slice(sid: str) -> dict:
    try:
        session.delete_slice(sid)
    except Exception as e:
        raise _bad(e)
    return get_state()


@app.get("/api/slices/{sid}")
def slice_detail(sid: str) -> dict:
    try:
        return session.slice_detail(sid)
    except KeyError:
        raise HTTPException(404, "no such slice")


# ---------- processes 6, 8, 9 ----------
@app.get("/api/concepts/{cid}")
def concept_detail(cid: str) -> dict:
    try:
        return session.concept_detail(cid)
    except KeyError:
        raise HTTPException(404, "no such concept")


class ConceptIn(ConceptSpec):
    origin: str = "custom"


@app.post("/api/concepts")
def add_concept(spec: ConceptIn) -> dict:
    origin = spec.origin if spec.origin in ("custom", "merged", "split") else "custom"
    s = ConceptSpec(name=spec.name, criteria=spec.criteria)
    return job.start("add_concept", lambda p: session.add_concept(s, origin, p).model_dump())


@app.put("/api/concepts/{cid}")
def edit_concept(cid: str, spec: ConceptSpec) -> dict:
    try:
        session.concept(cid)
    except KeyError:
        raise HTTPException(404, "no such concept")
    return job.start("edit_concept", lambda p: session.edit_concept(cid, spec, p).model_dump())


@app.delete("/api/concepts/{cid}")
def delete_concept(cid: str) -> dict:
    session.delete_concept(cid)
    return get_state()


# ---------- processes 10, 11 ----------
class MergeIn(BaseModel):
    concept_ids: list[str]


@app.post("/api/refine/merge")
def merge(body: MergeIn) -> dict:
    try:
        ids = body.concept_ids
        for i in ids:
            session.concept(i)
    except KeyError:
        raise HTTPException(404, "no such concept")
    return job.start("merge", lambda p: (p("Merging concepts (model_4)"), session.merge(ids).model_dump())[1])


class SplitIn(BaseModel):
    concept_id: str


@app.post("/api/refine/split")
def split(body: SplitIn) -> dict:
    try:
        session.concept(body.concept_id)
    except KeyError:
        raise HTTPException(404, "no such concept")
    return job.start("split", lambda p: (p("Splitting concept (model_4)"),
                                         [s.model_dump() for s in session.split(body.concept_id)])[1])


# ---------- process 12 ----------
class ThresholdIn(BaseModel):
    threshold: float


@app.put("/api/threshold")
def threshold(body: ThresholdIn) -> dict:
    if not 0 <= body.threshold <= 1:
        raise HTTPException(400, "threshold must be in [0, 1]")
    session.set_threshold(body.threshold)
    return get_state()


@app.get("/api/export", response_class=PlainTextResponse)
def export() -> str:
    return session.export()


# ---------- static front end (after `npm run build`) ----------
DIST = ROOT.parent / "frontend" / "dist"
if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/")
    def index() -> FileResponse:
        return FileResponse(DIST / "index.html")
