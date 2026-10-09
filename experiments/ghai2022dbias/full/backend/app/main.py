"""FastAPI backend. Each endpoint is one transformation of the design (see README mapping)."""
from __future__ import annotations

import io
from pathlib import Path
from typing import Any, Literal

import numpy as np
import pandas as pd
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import causal_discovery, metrics, paths, sem, simulate, visualize
from .graph import CausalModel, Edge, would_create_cycle
from .sample_data import DATA_DIR, SAMPLES, write_samples
from .session import SESSIONS, EncodedData, Session, new_session

app = FastAPI(title="System X — causal bias auditing")


# ----------------------------------------------------------------- helpers
def get_session(sid: str) -> Session:
    s = SESSIONS.get(sid)
    if not s:
        raise HTTPException(404, "unknown session — reload the dataset")
    return s


def require(cond: Any, msg: str, code: int = 400) -> None:
    if not cond:
        raise HTTPException(code, msg)


def describe_dataset(s: Session) -> dict:
    df = s.dataset
    cols = []
    for c in df.columns:
        nun = int(df[c].nunique())
        is_num = pd.api.types.is_numeric_dtype(df[c])
        col = {
            "name": c,
            "dtype": "numeric" if is_num else "text",
            "n_unique": nun,
            "suggested_nominal": (not is_num) or nun <= 5,
        }
        if nun <= 40:
            col["values"] = sorted(df[c].astype(str).unique().tolist())
        if is_num:
            col["min"], col["max"] = float(df[c].min()), float(df[c].max())
        cols.append(col)
    return {
        "session_id": s.id,
        "name": s.dataset_name,
        "n_rows": int(len(df)),
        "columns": cols,
        "preview": df.head(8).astype(str).to_dict(orient="records"),
    }


def model_payload(s: Session) -> dict:
    m = s.causal_model
    hist = [{"version": i + 1, "bic": h_bic} for i, h_bic in enumerate(s.bic_history)]
    return {
        "model": m.to_json(),
        "version": len(s.causal_model_versions),
        "bic": s.bic_history[-1],
        "history": hist,
        "undirected": sum(1 for e in m.edges if not e.directed),
    }


def debiased_decoded(s: Session) -> pd.DataFrame | None:
    if s.debiased_enc is None:
        return None
    return s.data.decode(s.debiased_enc)


# ----------------------------------------------------------------- dataset_1
@app.get("/api/datasets")
def list_datasets():
    if not all((DATA_DIR / n).exists() for n in SAMPLES):
        write_samples()
    return [{"name": n, "description": d} for n, d in SAMPLES.items()]


class SampleReq(BaseModel):
    name: str


@app.post("/api/dataset/sample")
def load_sample(req: SampleReq):
    require(req.name in SAMPLES, "unknown sample dataset")
    if not (DATA_DIR / req.name).exists():
        write_samples()
    s = new_session(req.name, pd.read_csv(DATA_DIR / req.name))
    return describe_dataset(s)


@app.post("/api/dataset/upload")
async def upload(file: UploadFile = File(...)):
    content = await file.read()
    try:
        df = pd.read_csv(io.BytesIO(content))
    except Exception as e:  # noqa: BLE001
        raise HTTPException(400, f"could not parse CSV: {e}")
    require(df.shape[1] >= 2, "the dataset needs at least two columns")
    require(df.shape[1] <= 40, "at most 40 attributes are supported")
    require(len(df.dropna()) >= 50, "at least 50 complete rows are needed")
    s = new_session(file.filename or "upload.csv", df)
    return describe_dataset(s)


# ----------------------------------------------------------------- process 1
class CausalSettings(BaseModel):
    """causal_settings_1: label attribute, nominal attributes and independence-test p-value."""

    label: str
    nominal: list[str] = []
    p_value: float = Field(0.01, gt=0, lt=1)


@app.post("/api/{sid}/causal/generate")
def generate_causal_model(sid: str, settings: CausalSettings):
    s = get_session(sid)
    cols = list(s.dataset.columns)
    require(settings.label in cols, "label must be one of the attributes")
    require(all(c in cols for c in settings.nominal), "unknown nominal attribute")
    nominal = sorted(set(settings.nominal) | {settings.label})  # the classification label is nominal
    require(s.dataset[settings.label].nunique() >= 2, "label needs at least two classes")
    for c in cols:
        if c not in nominal:
            require(
                pd.to_numeric(s.dataset[c], errors="coerce").notna().all(),
                f"attribute '{c}' has text values — mark it as nominal",
            )
    s.causal_settings = {"label": settings.label, "nominal": nominal, "p_value": settings.p_value}
    s.data = EncodedData.build(s.dataset, nominal)
    # tool_1 extract -> causal_graph_1
    s.causal_graph = causal_discovery.pc(s.data.enc, settings.p_value, label=settings.label)
    # tool_2 train -> causal_model_1
    model = sem.fit_sem(s.causal_graph, s.data.enc)
    s.causal_model_versions = [model]
    s.bic_history = [sem.bic(model, s.data.enc)]
    s.refined_causal_model = None
    s.debiased_versions, s.debiased_enc, s.rounds = [], None, []
    s.original_metrics = None
    return {
        "causal_graph": s.causal_graph.to_json(),
        **model_payload(s),
    }


# ----------------------------------------------------------------- process 2
class EdgeEdit(BaseModel):
    op: Literal["add", "delete", "reverse", "orient", "set_weight"]
    source: str
    target: str
    weight: float | None = None


@app.post("/api/{sid}/causal/edit")
def refine_edit(sid: str, edit: EdgeEdit):
    """human modify (causal_model_1 -> causal_model_2) followed by tool_3 evaluate (bic_change_1)."""
    s = get_session(sid)
    require(s.causal_model is not None, "generate a causal model first")
    require(s.refined_causal_model is None, "the model was accepted; edits now happen in Debias mode")
    m = s.causal_model.copy()
    a, b = edit.source, edit.target
    require(a in m.nodes and b in m.nodes and a != b, "invalid edge endpoints")
    e = m.find(a, b)
    if edit.op == "add":
        require(e is None, "an edge between these attributes already exists")
        require(not would_create_cycle(m, a, b), f"adding {a} → {b} would create a cycle")
        m.edges.append(Edge(a, b, directed=True))
    elif edit.op == "delete":
        require(e is not None, "no such edge")
        m.edges.remove(e)
    elif edit.op in ("reverse", "orient"):
        require(e is not None, "no such edge")
        if edit.op == "reverse":
            require(e.directed, "only directed edges can be reversed — use orient")
            new_s, new_t = e.target, e.source
        else:
            new_s, new_t = a, b
        m.edges.remove(e)
        require(not would_create_cycle(m, new_s, new_t), f"{new_s} → {new_t} would create a cycle")
        m.edges.append(Edge(new_s, new_t, directed=True))
    else:
        raise HTTPException(400, "set_weight is only available in Debias mode")
    prev_bic = s.bic_history[-1]
    model = sem.fit_sem(m, s.data.enc)  # re-estimate strengths for the new structure
    new_bic = sem.bic(model, s.data.enc)  # tool_3 evaluate
    s.causal_model_versions.append(model)
    s.bic_history.append(new_bic)
    return {**model_payload(s), "bic_change": round(new_bic - prev_bic, 3), "edit": edit.model_dump()}


@app.post("/api/{sid}/causal/undo")
def refine_undo(sid: str):
    """human select: return to the previous causal_model version (closes the loop)."""
    s = get_session(sid)
    require(s.refined_causal_model is None, "the model was accepted")
    require(len(s.causal_model_versions) > 1, "nothing to undo")
    s.causal_model_versions.pop()
    s.bic_history.pop()
    return model_payload(s)


@app.post("/api/{sid}/causal/accept")
def accept_model(sid: str):
    """human select: causal_model -> refined_causal_model_1, switch to Debias mode."""
    s = get_session(sid)
    require(s.causal_model is not None, "generate a causal model first")
    require(all(e.directed for e in s.causal_model.edges), "orient every undirected edge before accepting")
    s.refined_causal_model = s.causal_model.copy()
    s.debiased_versions = [s.refined_causal_model.copy()]
    s.debiased_enc, s.rounds = None, []
    return {"refined_causal_model": s.refined_causal_model.to_json()}


@app.post("/api/{sid}/causal/reopen")
def reopen_refine(sid: str):
    """Leave Debias mode and return to refining (debias edits are discarded)."""
    s = get_session(sid)
    s.refined_causal_model = None
    s.debiased_versions, s.debiased_enc, s.rounds = [], None, []
    return model_payload(s)


# ----------------------------------------------------------------- process 3
@app.get("/api/{sid}/distribution")
def distribution(sid: str, node: str | None = None, source: str | None = None, target: str | None = None):
    """focus_1 -> distribution_view_1 (tool_7 translate)."""
    s = get_session(sid)
    require(s.data is not None, "generate a causal model first")
    deb = debiased_decoded(s)
    cols = s.dataset.columns
    if node:
        require(node in cols, "unknown attribute")
        return visualize.node_distribution(node, s.dataset, deb, s.data.nominal)
    require(source in cols and target in cols, "unknown edge")
    return visualize.edge_relationship(source, target, s.dataset, deb, s.data.nominal, s.data.categories)


# ----------------------------------------------------------------- process 4
class Endpoints(BaseModel):
    """endpoints_1"""

    source: str
    outcome: str


@app.post("/api/{sid}/paths")
def find_paths(sid: str, ep: Endpoints):
    """tool_4 extract -> causal_paths_1*. Searches the model currently shown (refined or debiased)."""
    s = get_session(sid)
    m = s.debiased_causal_model or s.refined_causal_model or s.causal_model
    require(m is not None, "generate a causal model first")
    require(ep.source in m.nodes and ep.outcome in m.nodes, "unknown attribute")
    return {"paths": paths.all_directed_paths(m, ep.source, ep.outcome)}


# ----------------------------------------------------------------- process 5
class Condition(BaseModel):
    attr: str
    op: Literal["==", "!=", ">=", "<", ">", "<="] = "=="
    value: Any


class EvaluationSettings(BaseModel):
    """evaluation_settings_1"""

    mode: Literal["attribute", "subgroups"] = "attribute"
    sensitive: str | None = None
    privileged: Any = None  # list of values, or {"op": ">=", "value": x} for numeric attributes
    group_a: list[Condition] = []
    group_b: list[Condition] = []
    classifier: Literal["logistic_regression", "random_forest", "decision_tree", "naive_bayes"] = "logistic_regression"
    favorable: Any


def validate_eval_settings(s: Session, es: EvaluationSettings) -> dict:
    require(s.causal_settings is not None, "generate a causal model first (it sets the label)")
    cols = s.dataset.columns
    label = s.causal_settings["label"]
    require(str(es.favorable) in s.dataset[label].astype(str).unique(), "favorable outcome must be a label value")
    if es.mode == "attribute":
        require(es.sensitive in cols and es.sensitive != label, "choose a sensitive attribute (not the label)")
        require(es.privileged not in (None, [], ""), "choose the privileged group")
    else:
        require(es.group_a and es.group_b, "define both subgroups")
        for c in es.group_a + es.group_b:
            require(c.attr in cols, f"unknown attribute {c.attr}")
    d = es.model_dump()
    d["group_a"] = [c.model_dump() for c in es.group_a]
    d["group_b"] = [c.model_dump() for c in es.group_b]
    return d


def _ranges(s: Session) -> dict[str, float]:
    return {c: float(np.ptp(s.data.enc[c].to_numpy())) or 1.0 for c in s.data.enc.columns}


@app.post("/api/{sid}/evaluate")
def evaluate_original(sid: str, es: EvaluationSettings):
    """tool_6 evaluate: dataset_1 + evaluation_settings_1 -> original_metrics_1."""
    s = get_session(sid)
    settings = validate_eval_settings(s, es)
    try:
        om = metrics.evaluate(s.dataset, s.dataset, s.causal_settings["label"], s.data.nominal, settings)
    except ValueError as e:
        raise HTTPException(400, str(e))
    if settings != s.evaluation_settings:
        s.rounds = []  # earlier rounds were measured with other settings
    s.evaluation_settings, s.original_metrics = settings, om
    return {"original_metrics": om, "evaluation_settings": settings}


# ----------------------------------------------------------------- process 6
@app.post("/api/{sid}/debias/edit")
def debias_edit(sid: str, edit: EdgeEdit):
    """human modify (debiased_causal_model) followed by tool_5 execute (debiased_dataset)."""
    s = get_session(sid)
    require(s.refined_causal_model is not None, "accept the causal model first (switch to Debias)")
    m = s.debiased_causal_model.copy()
    a, b = edit.source, edit.target
    require(a in m.nodes and b in m.nodes and a != b, "invalid edge endpoints")
    e = m.find(a, b)
    if edit.op == "delete":
        require(e is not None, "no such edge")
        m.edges.remove(e)
    elif edit.op == "set_weight":
        require(e is not None and e.source == a, "no such edge")
        require(edit.weight is not None and abs(edit.weight) <= 5, "weight must be between -5 and 5")
        e.weight = round(float(edit.weight), 4)
    elif edit.op == "add":
        require(e is None, "an edge between these attributes already exists")
        require(not would_create_cycle(m, a, b), f"adding {a} → {b} would create a cycle")
        w = edit.weight if edit.weight is not None else sem.fit_single_edge(m, s.data.enc, a, b)
        m.edges.append(Edge(a, b, directed=True, weight=round(float(w), 4)))
    else:
        raise HTTPException(400, f"'{edit.op}' is not a debiasing operation")
    return _apply_debias(s, m, edit.model_dump())


def _apply_debias(s: Session, m: CausalModel, edit: dict | None) -> dict:
    enc_new, affected = simulate.simulate(s.refined_causal_model, m, s.data.enc, s.data.nominal)
    s.debiased_versions.append(m)
    s.debiased_enc = enc_new
    dec = s.data.decode(enc_new)
    dist = metrics.distortion(s.dataset, dec, s.data.nominal, _ranges(s))
    return {
        "debiased_causal_model": m.to_json(),
        "version": len(s.debiased_versions) - 1,
        "affected": affected,
        "rows_changed": dist["rows_changed"],
        "edit": edit,
    }


@app.post("/api/{sid}/debias/undo")
def debias_undo(sid: str):
    s = get_session(sid)
    require(len(s.debiased_versions) > 1, "nothing to undo")
    s.debiased_versions.pop()
    m = s.debiased_versions.pop()
    return _apply_debias(s, m, None)


@app.post("/api/{sid}/debias/evaluate")
def debias_evaluate(sid: str):
    """evaluate_choice_1 -> tool_6 evaluate -> debiased_metrics_1."""
    s = get_session(sid)
    require(s.debiased_enc is not None, "make at least one debiasing edit first")
    require(s.evaluation_settings is not None, "set up and run the fairness audit first")
    try:
        dm = metrics.evaluate(
            s.data.decode(s.debiased_enc), s.dataset, s.causal_settings["label"], s.data.nominal,
            s.evaluation_settings, _ranges(s),
        )
    except ValueError as e:
        raise HTTPException(400, str(e))
    refined = {(e.source, e.target): e.weight for e in s.refined_causal_model.edges}
    current = {(e.source, e.target): e.weight for e in s.debiased_causal_model.edges}
    edits = []
    for k in sorted(set(refined) | set(current)):
        if k not in current:
            edits.append(f"deleted {k[0]}→{k[1]}")
        elif k not in refined:
            edits.append(f"added {k[0]}→{k[1]} ({current[k]:+.2f})")
        elif abs((refined[k] or 0) - (current[k] or 0)) > 1e-9:
            edits.append(f"{k[0]}→{k[1]} {refined[k]:+.2f}→{current[k]:+.2f}")
    s.rounds.append({"round": len(s.rounds) + 1, "edits": edits, "metrics": dm})
    return {"debiased_metrics": dm, "original_metrics": s.original_metrics, "rounds": s.rounds}


# ----------------------------------------------------------------- process 7
@app.get("/api/{sid}/export")
def export(sid: str):
    """download_choice_1 -> tool_7 execute -> downloaded_dataset_1."""
    s = get_session(sid)
    deb = debiased_decoded(s)
    require(deb is not None, "there is no debiased dataset yet")
    buf = io.StringIO()
    deb.to_csv(buf, index=False)
    name = Path(s.dataset_name).stem + "_debiased.csv"
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )


# ----------------------------------------------------------------- static frontend
DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/")
    def index():
        return FileResponse(DIST / "index.html")
