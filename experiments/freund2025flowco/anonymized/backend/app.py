"""FastAPI server: one endpoint per user-triggered step of design.json."""
from __future__ import annotations

import copy
import json
import os

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import processes as P
import runner
from llm import ModelError
from state import LOCK, PROJECT, WORK_DIR

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
app = FastAPI(title="System X")


@app.exception_handler(ModelError)
async def _model_err(_: Request, e: ModelError):
    return JSONResponse({"detail": f"model error: {e}"}, status_code=502)


@app.exception_handler(runner.GraphError)
async def _graph_err(_: Request, e: runner.GraphError):
    return JSONResponse({"detail": str(e)}, status_code=400)


@app.exception_handler(ValueError)
async def _value_err(_: Request, e: ValueError):
    return JSONResponse({"detail": str(e)}, status_code=400)


def locked(fn, *a):
    if not LOCK.acquire(blocking=False):
        raise HTTPException(409, "another operation is still running")
    try:
        return fn(*a)
    finally:
        LOCK.release()


def snapshot() -> dict:
    p = PROJECT
    return {
        "dataset": p.dataset_preview(),
        "graph": p.graph,
        "versions": [{k: v[k] for k in ("version", "cause", "time")} for v in p.versions],
        "run": p.run_result,
        "runs": [{k: r.get(k) for k in ("job_id", "version", "cause", "time")} | {"errors": len(r.get("errors", []))} for r in p.run_history],
        "debug_log": p.debug_log,
        "asks": p.asks,
        "tests": p.tests,
        "test_rounds": p.test_rounds,
        "probes": p.probes,
        "probe_rounds": p.probe_rounds,
        "chart_checks": p.chart_checks,
        "repair_strategies": P.REPAIR_STRATEGIES,
    }


class DatasetIn(BaseModel):
    name: str
    csv: str


class GraphIn(BaseModel):
    graph: dict
    mode: str = "compose"  # "compose" (P1) | "direct_edit" (P6 human modify)


class TextIn(BaseModel):
    text: str


class ListIn(BaseModel):
    items: list[str] | None = None


class StrategyIn(BaseModel):
    strategy: str


class VersionIn(BaseModel):
    version: int


@app.get("/api/state")
def get_state():
    return snapshot()


@app.post("/api/dataset")
def post_dataset(d: DatasetIn):
    def f():
        PROJECT.set_dataset(d.name, d.csv.encode())
        return snapshot()
    return locked(f)


@app.post("/api/dataset/sample")
def post_sample():
    path = os.path.join(ROOT, "sample_data", "sales.csv")
    def f():
        PROJECT.set_dataset("sales.csv", open(path, "rb").read())
        return snapshot()
    return locked(f)


@app.post("/api/graph")
def post_graph(g: GraphIn):
    """P1 [human compose] or P6 [human modify]."""
    def f():
        if g.mode == "direct_edit":
            P.p6_save_direct_edit(PROJECT, g.graph)
        else:
            P.p1_compose(PROJECT, g.graph)
        return snapshot()
    return locked(f)


@app.post("/api/p2/specs")
def p2_specs():
    return locked(lambda: (P.p2_generate_specs(PROJECT), snapshot())[1])


@app.post("/api/p2/code")
def p2_code():
    return locked(lambda: (P.p2_generate_code(PROJECT), snapshot())[1])


@app.post("/api/p2/execute")
def p2_execute():
    return locked(lambda: (P.p2_execute(PROJECT), snapshot())[1])


@app.post("/api/p3/debug")
def p3_debug():
    return locked(lambda: {"round": P.p3_debug(PROJECT), "state": snapshot()})


@app.post("/api/p4/ask")
def p4_ask(t: TextIn):
    return locked(lambda: {"item": P.p4_ask(PROJECT, t.text), "state": snapshot()})


@app.post("/api/p5/edit")
def p5_edit(t: TextIn):
    return locked(lambda: {"result": P.p5_language_edit(PROJECT, t.text), "state": snapshot()})


@app.post("/api/p6/sync")
def p6_sync():
    return locked(lambda: {"result": P.p6_sync(PROJECT), "state": snapshot()})


@app.post("/api/p7/expand")
def p7_expand(l: ListIn):
    return locked(lambda: (P.p7_expand(PROJECT, l.items or []), snapshot())[1])


@app.post("/api/p7/translate")
def p7_translate(l: ListIn):
    return locked(lambda: (P.p7_translate(PROJECT, l.items), snapshot())[1])


@app.post("/api/p7/run")
def p7_run():
    return locked(lambda: (P.p7_execute_tests(PROJECT, "P7 tool_1 execute (r20_1)"), snapshot())[1])


@app.post("/api/p7/repair")
def p7_repair(s: StrategyIn):
    return locked(lambda: (P.p7_repair(PROJECT, s.strategy), snapshot())[1])


@app.post("/api/p8/expand")
def p8_expand(l: ListIn):
    return locked(lambda: (P.p8_expand(PROJECT, l.items or []), snapshot())[1])


@app.post("/api/p8/run")
def p8_run(l: ListIn):
    return locked(lambda: (P.p8_generate_and_run(PROJECT, l.items), snapshot())[1])


@app.post("/api/p9/check")
def p9_check(t: TextIn):
    return locked(lambda: {"item": P.p9_check_charts(PROJECT, t.text), "state": snapshot()})


@app.get("/api/versions/{version}")
def get_version(version: int):
    for v in PROJECT.versions:
        if v["version"] == version:
            return v
    raise HTTPException(404, "no such version")


@app.post("/api/revert")
def revert(v: VersionIn):
    def f():
        snap = get_version(v.version)
        PROJECT.commit(copy.deepcopy(snap["graph"]), f"revert to v{v.version}")
        return snapshot()
    return locked(f)


@app.get("/api/export")
def export():
    p = PROJECT
    return {
        "dataset_name": p.dataset_name,
        "dataset_csv": p.dataset.to_csv(index=False) if p.dataset is not None else None,
        "versions": p.versions,
        "tests": p.tests,
        "probes": p.probes,
    }


@app.post("/api/import")
async def import_(req: Request):
    data = json.loads(await req.body())
    def f():
        if data.get("dataset_csv"):
            PROJECT.set_dataset(data.get("dataset_name") or "dataset.csv", data["dataset_csv"].encode())
        PROJECT.versions = data.get("versions", [])
        PROJECT.tests = data.get("tests", [])
        PROJECT.probes = data.get("probes", [])
        PROJECT.run_result = None
        return snapshot()
    return locked(f)


@app.get("/files/{job}/{name}")
def files(job: str, name: str):
    path = os.path.realpath(os.path.join(WORK_DIR, job, name))
    if not path.startswith(os.path.realpath(WORK_DIR) + os.sep) or not os.path.exists(path):
        raise HTTPException(404)
    return FileResponse(path)


DIST = os.path.join(ROOT, "frontend", "dist")
if os.path.isdir(DIST):
    app.mount("/", StaticFiles(directory=DIST, html=True), name="ui")
