"""FastAPI app. Endpoints are named after the design's processes (p1..p7)."""
from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import causal, fairness, store, tool7

app = FastAPI(title="System X")
FRONTEND = Path(__file__).resolve().parent.parent / "frontend"


def _guard(fn):
    try:
        return fn()
    except (ValueError, KeyError) as e:
        raise HTTPException(status_code=400, detail=str(e).strip("'\""))


# ------------------------------------------------------------- r1 dataset

def _table_payload(tid: str) -> dict:
    df = store.get(tid)
    return {"table_id": tid, "columns": store.describe(df), "preview": store.preview(df)}


@app.post("/api/dataset/upload")
async def upload(file: UploadFile = File(...)):
    raw = await file.read()
    return _guard(lambda: _table_payload(store.put(store.read_csv(raw))))


@app.post("/api/dataset/sample")
def sample():
    return _table_payload(store.put(store.sample_dataset()))


@app.get("/api/dataset/{tid}")
def table(tid: str):
    return _guard(lambda: _table_payload(tid))


# ------------------------------------------------------------- P1

class DiscoverySpec(BaseModel):  # r2
    columns: list[str]
    target: str | None = None
    sensitive: list[str] = []
    alpha: float = 0.05
    max_cond: int = 3


class ExtractReq(BaseModel):
    table_id: str
    spec: DiscoverySpec


def _check_spec(df, spec: DiscoverySpec):
    if len(spec.columns) < 2:
        raise ValueError("Choose at least two columns.")
    missing = [c for c in spec.columns if c not in df.columns]
    if missing:
        raise ValueError(f"Unknown columns: {', '.join(missing)}")
    if spec.target and spec.target not in spec.columns:
        raise ValueError("The target must be one of the chosen columns.")
    if any(s not in spec.columns for s in spec.sensitive):
        raise ValueError("Sensitive attributes must be among the chosen columns.")
    if not 0 < spec.alpha < 0.5:
        raise ValueError("alpha must be between 0 and 0.5.")


@app.post("/api/p1/extract")  # tool_1 extract: r1 + r2 -> r3
def p1_extract(req: ExtractReq):
    def run():
        df = store.get(req.table_id)
        _check_spec(df, req.spec)
        return {"r3": causal.extract_cpdag(df, req.spec.model_dump())}

    return _guard(run)


class GraphReq(BaseModel):
    table_id: str
    graph: dict


@app.post("/api/p1/train")  # tool_2 train: r1 + r3 -> r4_1
def p1_train(req: GraphReq):
    def run():
        df = store.get(req.table_id)
        g = causal.train_sem(df, req.graph)
        return {"r4": g, "r5": causal.bic_score(df, g)}

    return _guard(run)


# ------------------------------------------------------------- P2

@app.post("/api/p2/evaluate")  # tool_3 evaluate: r1 + r4_2 -> r5
def p2_evaluate(req: GraphReq):
    def run():
        df = store.get(req.table_id)
        g = causal.fit_weights(df, req.graph)
        return {"r4": g, "r5": causal.bic_score(df, g)}

    return _guard(run)


# ------------------------------------------------------------- P3

class TranslateSelReq(BaseModel):
    table_id: str
    graph: dict  # r6
    selection: dict  # r7


@app.post("/api/p3/translate")  # tool_7 translate: r1 + r6 + r7 -> r8
def p3_translate(req: TranslateSelReq):
    return _guard(lambda: {"r8": tool7.translate_selection(store.get(req.table_id), req.graph, req.selection)})


# ------------------------------------------------------------- P4

class PathsReq(BaseModel):
    graph: dict  # r6
    selection: dict  # r9: {node}
    target: str | None = None


@app.post("/api/p4/extract")  # tool_4 extract: r6 + r9 -> r10*
def p4_extract(req: PathsReq):
    return _guard(lambda: {"r10": causal.extract_paths(req.graph, req.selection["node"], req.target)})


# ------------------------------------------------------------- P5

class FairnessSpec(BaseModel):  # r11
    target: str
    positive: str
    sensitive: str
    privileged: str


class AuditReq(BaseModel):
    table_id: str
    spec: FairnessSpec


@app.post("/api/p5/evaluate")  # tool_6 evaluate -> r12, then tool_7 translate -> r13
def p5_evaluate(req: AuditReq):
    def run():
        r12 = fairness.evaluate(store.get(req.table_id), req.spec.model_dump())
        return {"r12": r12, "r13": tool7.translate_metrics(r12)}

    return _guard(run)


# ------------------------------------------------------------- P6

@app.post("/api/p6/execute")  # tool_5 execute: r1 + r14 -> r15
def p6_execute(req: GraphReq):
    def run():
        df = store.get(req.table_id)
        out = causal.simulate(df, req.graph)
        return _table_payload(store.put(out))

    return _guard(run)


class CompareReq(BaseModel):
    table_id: str  # r1
    debiased_id: str  # r15
    spec: FairnessSpec  # r11
    classifier: str  # r16


@app.post("/api/p6/evaluate")  # tool_6 evaluate -> r17, then tool_7 translate -> r18
def p6_evaluate(req: CompareReq):
    def run():
        r17 = fairness.compare(
            store.get(req.table_id), store.get(req.debiased_id), req.spec.model_dump(), req.classifier
        )
        return {"r17": r17, "r18": tool7.translate_comparison(r17)}

    return _guard(run)


@app.get("/api/classifiers")
def classifiers():
    return [{"key": k, "label": v[0]} for k, v in fairness.CLASSIFIERS.items()]


# ------------------------------------------------------------- P7

@app.get("/api/p7/export/{tid}")  # tool_7 execute: r15 + r19 -> r20
def p7_export(tid: str, fmt: str = "csv"):
    def run():
        data, mime = tool7.execute_export(store.get(tid), fmt)
        return Response(
            data, media_type=mime, headers={"Content-Disposition": f'attachment; filename="debiased.{fmt}"'}
        )

    return _guard(run)


# ------------------------------------------------------------- static

@app.get("/")
def index():
    return FileResponse(FRONTEND / "index.html")


app.mount("/static", StaticFiles(directory=FRONTEND), name="static")
