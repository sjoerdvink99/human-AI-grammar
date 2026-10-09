"""FastAPI app: one endpoint per transformation of the design, in process order."""
from __future__ import annotations

from pathlib import Path
from typing import Optional

import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import tools
from .models import run_model
from .state import FineTuneRequest, Session, Settings, new_session

FRONTEND = Path(__file__).resolve().parent.parent / "frontend"

app = FastAPI(title="System X — attention debugging")
_session: Optional[Session] = None


def S() -> Session:
    global _session
    if _session is None:
        _session = new_session()
    return _session


def need(cond: bool, msg: str) -> None:
    if not cond:
        raise HTTPException(409, msg)


@app.get("/api/state")
def get_state():
    return S().public()


@app.get("/api/dataset")
def get_dataset():
    return S().dataset_table()


# 1. [human specify] -> settings_1
@app.post("/api/settings")
def specify_settings(settings: Settings):
    s = S()
    with s.lock:
        s.reset_round()
        s.settings = settings
        s.stage = "translate"
        return s.public()


# 2. [tool_1 translate] -> attention_maps_1*
@app.post("/api/translate")
def translate():
    s = S()
    with s.lock:
        need(s.settings is not None, "specify settings first")
        s.attention_maps = tools.tool_1_translate(s.classifier, s.dataset, s.settings.model_dump())
        s.stage = "mixture_train"
        return s.public()


# 3. [model_2 train] -> mixture_1
@app.post("/api/mixture/train")
def mixture_train():
    s = S()
    with s.lock:
        need(s.attention_maps is not None, "compute attention maps first")
        s.mixture = run_model(
            "model_2", "train", attention=s.attention_maps["attention"], n_components=s.settings.n_components
        )
        s.stage = "mixture_evaluate"
        return s.public()


# 4. [model_2 evaluate] -> scores_1*
@app.post("/api/mixture/evaluate")
def mixture_evaluate():
    s = S()
    with s.lock:
        need(s.mixture is not None, "train the mixture first")
        s.scores = run_model("model_2", "evaluate", attention=s.attention_maps["attention"], mixture=s.mixture)
        for sc, m in zip(s.scores, s.attention_maps["maps"]):
            sc["id"] = m["id"]
        s.stage = "select"
        return s.public()


# 5. [tool_2 select] -> candidate_views_1*
@app.post("/api/select")
def select():
    s = S()
    with s.lock:
        need(s.scores is not None, "score the attention maps first")
        s.candidate_views = tools.tool_2_select(
            s.dataset, s.attention_maps["indices"], s.attention_maps["attention"], s.scores, s.settings.model_dump()
        )
        # attention maps / mixture / scores are not part of the next state
        s.attention_maps = s.mixture = s.scores = None
        s.annotations = {}
        s.stage = "annotate"
        return s.public()


class Point(BaseModel):
    x: float
    y: float


class ViewAnnotation(BaseModel):
    positive: list[Point] = []
    negative: list[Point] = []


# 6. [human select] -> positive_points_1* + negative_points_1*
@app.post("/api/annotations")
def annotate(annotations: dict[int, ViewAnnotation]):
    s = S()
    with s.lock:
        need(s.candidate_views is not None, "no candidate views")
        ids = {v["id"] for v in s.candidate_views}
        for k, a in annotations.items():
            need(k in ids, f"view {k} is not a candidate view")
            for p in a.positive + a.negative:
                need(0 <= p.x <= 32 and 0 <= p.y <= 32, "points must lie inside the image (0..32 px)")
        s.annotations = {str(k): a.model_dump() for k, a in annotations.items()}
        s.stage = "extract"
        return s.public()


# 7. [tool_2 extract] -> negative_regions_1*
@app.post("/api/extract")
def extract():
    s = S()
    with s.lock:
        need(s.candidate_views is not None and s.stage in ("extract", "evaluate_loss"), "annotate first")
        s.negative_regions = tools.tool_2_extract(s.candidate_views, s.annotations, s.settings.model_dump())
        s.stage = "evaluate_loss"
        return s.public()


# 8. [tool_2 evaluate] -> loss_1
@app.post("/api/loss")
def loss():
    s = S()
    with s.lock:
        need(s.negative_regions is not None, "extract regions first")
        s.loss = tools.tool_2_evaluate(s.classifier, s.dataset, s.negative_regions, s.settings.model_dump())
        s.stage = "fine_tune_request"
        return s.public()


class FineTune(BaseModel):
    request: FineTuneRequest


# 9. [human specify] -> fine_tune_request_1
@app.post("/api/fine_tune_request")
def fine_tune_request(body: FineTune):
    s = S()
    with s.lock:
        need(s.loss is not None, "compute the loss first")
        need(s.loss["n_views"] > 0, "annotate at least one view before fine-tuning")
        s.fine_tune_request = body.request
        s.stage = "train"
        return s.public()


# 10. [model_1 train] -> classifier (loop back to the start state)
@app.post("/api/train")
def train():
    s = S()
    with s.lock:
        need(s.fine_tune_request is not None, "request a fine-tune first")
        regs = s.negative_regions
        net = run_model(
            "model_1",
            "train",
            net=s.classifier,
            ds=s.dataset,
            ann_idx=np.array([r["id"] for r in regs]),
            neg_masks=np.array([r["negative_region"] for r in regs]),
            pos_masks=np.array([r["positive_mask"] for r in regs]),
            request=s.fine_tune_request,
            lambda_neg=s.settings.lambda_neg,
            beta_pos=s.settings.beta_pos,
            lr=s.settings.lr,
            seed=len(s.classifier_versions),
        )
        prev = s.classifier_versions[s.active].version
        s.add_version(net, f"fine-tuned from v{prev} ({s.fine_tune_request}, {len(regs)} views)")
        s.reset_round(keep_settings=True)
        return s.public()


@app.post("/api/discard")
def discard():
    """Leave the round without fine-tuning (back to the start state)."""
    s = S()
    with s.lock:
        s.reset_round(keep_settings=True)
        return s.public()


@app.post("/api/revert/{version}")
def revert(version: int):
    s = S()
    with s.lock:
        idx = [v.version for v in s.classifier_versions]
        need(version in idx, "unknown version")
        s.active = idx.index(version)
        s.reset_round(keep_settings=True)
        return s.public()


app.mount("/static", StaticFiles(directory=FRONTEND), name="static")


@app.get("/")
def index():
    return FileResponse(FRONTEND / "index.html")
