"""HTTP API. Each route names the design step it implements."""
from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

import causal
import fairness
import views
from store import STORE, encode, guess_types, load_csv, normalize, sample_dataset

app = FastAPI(title="System X")
FRONTEND = Path(__file__).resolve().parent.parent / "frontend"


@app.exception_handler(ValueError)
async def value_error(_: Request, exc: ValueError):
    from fastapi.responses import JSONResponse

    return JSONResponse(status_code=400, content={"detail": str(exc)})


def _require_dataset():
    if STORE.dataset is None:
        raise HTTPException(400, "Load a dataset first.")
    return STORE.dataset


def _dataset_payload() -> dict:
    df = STORE.dataset
    return {
        "name": STORE.dataset_name,
        "columns": list(df.columns),
        "types": STORE.types,
        "rows": len(df),
        "categories": {c: sorted(df[c].astype(str).unique().tolist()) for c, t in STORE.types.items() if t == "categorical"},
        "preview": df.head(200).to_dict(orient="records"),
    }


def _set_dataset(df, name: str) -> dict:
    types = guess_types(df)
    STORE.dataset = normalize(df, types)
    STORE.types = types
    STORE.dataset_name = name
    STORE.debiased_dataset = None
    return _dataset_payload()


# ------------------------------------------------------------------ dataset_1


class CsvUpload(BaseModel):
    name: str = "upload.csv"
    text: str


@app.post("/api/dataset")
def upload_dataset(body: CsvUpload):
    return _set_dataset(load_csv(body.text), body.name)


@app.post("/api/dataset/sample")
def use_sample():
    return _set_dataset(sample_dataset(), "sample_hiring.csv")


# ------------------------------------------------------------------ process 1


class CausalSettings(BaseModel):
    """causal_settings_1"""

    types: dict[str, str]
    variables: list[str]
    alpha: float = Field(0.05, gt=0, lt=1)
    max_cond: int = Field(3, ge=0, le=6)
    roots: list[str] = []


@app.post("/api/causal/discover")
def discover(settings: CausalSettings):
    """[human specify] -> [tool_1 extract] -> [tool_2 train]"""
    df = _require_dataset()
    if len(settings.variables) < 2:
        raise HTTPException(400, "Choose at least two variables.")
    for c, t in settings.types.items():
        if c not in df.columns or t not in ("numeric", "categorical"):
            raise HTTPException(400, f"Bad type for {c}.")
    types = {**STORE.types, **settings.types}
    STORE.dataset = normalize(STORE.dataset, types)
    STORE.types = types
    enc = encode(STORE.dataset, types, settings.variables)
    causal_graph = causal.pc_algorithm(enc, settings.alpha, settings.max_cond, settings.roots)
    causal_model = causal.train_model(enc, causal_graph)
    return {"causal_graph": causal_graph, "causal_model": causal_model, "dataset": _dataset_payload()}


# ------------------------------------------------------------------ process 2


class ScoreRequest(BaseModel):
    nodes: list[str]
    previous_edges: list[dict[str, Any]]
    edges: list[dict[str, Any]]


@app.post("/api/model/score")
def score(body: ScoreRequest):
    """[tool_3 evaluate] -> bic_change_1"""
    df = _require_dataset()
    enc = encode(df, STORE.types, body.nodes)
    return causal.score_model(enc, body.previous_edges, body.edges)


# ------------------------------------------------------------------ process 3


@app.post("/api/distribution")
def distribution(focus: dict[str, Any]):
    """focus_1 -> [tool_7 translate] -> distribution_view_1 (data; drawn in the browser)"""
    return views.distribution(_require_dataset(), STORE.types, focus)


# ------------------------------------------------------------------ process 4


class PathRequest(BaseModel):
    edges: list[dict[str, Any]]
    source: str
    target: str


@app.post("/api/paths")
def paths(body: PathRequest):
    """endpoints_1 -> [tool_4 extract] -> causal_paths_1*"""
    if body.source == body.target:
        raise HTTPException(400, "Choose two different variables.")
    return {"paths": causal.all_paths(body.edges, body.source, body.target)}


# ------------------------------------------------------------------ processes 5 and 6


class EvaluationSettings(BaseModel):
    """evaluation_settings_1"""

    label: str
    positive: str
    sensitive: str
    privileged: str
    classifier: str = "logistic_regression"
    test_size: float = Field(0.3, gt=0.05, lt=0.9)
    drop_sensitive: bool = True
    seed: int = 0


class EvaluateRequest(BaseModel):
    settings: EvaluationSettings
    target: str = "original"  # original | debiased
    evaluate_choice: str = "debiased_label"  # evaluate_choice_1: debiased_label | original_label


@app.post("/api/evaluate")
def evaluate(body: EvaluateRequest):
    """[tool_6 evaluate] -> original_metrics_1 / debiased_metrics_1"""
    df = _require_dataset()
    s = body.settings.model_dump()
    for key in ("label", "sensitive"):
        if s[key] not in df.columns:
            raise HTTPException(400, f"Unknown column {s[key]}.")
    if body.target == "original":
        return {"metrics": fairness.evaluate(df, STORE.types, s)}
    if STORE.debiased_dataset is None:
        raise HTTPException(400, "Generate a debiased dataset first.")
    if body.evaluate_choice not in ("debiased_label", "original_label"):
        raise HTTPException(400, "Unknown evaluate choice.")
    deb = STORE.debiased_dataset
    label_df = df if body.evaluate_choice == "original_label" else deb
    metrics = fairness.evaluate(deb, STORE.types, s, label_df=label_df, group_df=df)
    metrics["data_distortion"] = round(fairness.distortion(df, deb, STORE.types), 4)
    return {"metrics": metrics}


class DebiasRequest(BaseModel):
    refined: dict[str, Any]
    debiased: dict[str, Any]


@app.post("/api/debias")
def debias(body: DebiasRequest):
    """debiased_causal_model_1 -> [tool_5 execute] -> debiased_dataset_1"""
    df = _require_dataset()
    deb = causal.debias_dataset(df, STORE.types, body.refined, body.debiased)
    STORE.debiased_dataset = deb
    changed = {
        c: int((df[c].astype(str) != deb[c].astype(str)).sum()) for c in df.columns
    }
    return {"rows": len(deb), "changed_cells": changed, "preview": deb.head(200).to_dict(orient="records")}


# ------------------------------------------------------------------ process 7


@app.get("/api/download")
def download(format: str = "csv"):
    """download_choice_1 -> [tool_7 execute] -> downloaded_dataset_1"""
    if STORE.debiased_dataset is None:
        raise HTTPException(400, "Generate a debiased dataset first.")
    base = Path(STORE.dataset_name or "dataset").stem + "_debiased"
    if format == "csv":
        return Response(STORE.debiased_dataset.to_csv(index=False), media_type="text/csv",
                        headers={"Content-Disposition": f'attachment; filename="{base}.csv"'})
    if format == "json":
        return Response(STORE.debiased_dataset.to_json(orient="records", indent=1), media_type="application/json",
                        headers={"Content-Disposition": f'attachment; filename="{base}.json"'})
    raise HTTPException(400, "Format must be csv or json.")


@app.get("/")
def index():
    return FileResponse(FRONTEND / "index.html")


app.mount("/static", StaticFiles(directory=FRONTEND), name="static")
