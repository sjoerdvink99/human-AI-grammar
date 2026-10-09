"""tool_1 execute: deterministic execution of pipeline code, queries, tests, and probes.

Each call spawns harness.py in a subprocess with a timeout so model-written code
cannot hang or crash the server.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import uuid

from state import WORK_DIR, Project

HARNESS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "harness.py")


class GraphError(ValueError):
    pass


def topo_order(graph: dict) -> list[dict]:
    nodes = {n["id"]: n for n in graph["nodes"]}
    indeg = {i: 0 for i in nodes}
    for e in graph["edges"]:
        if e["source"] not in nodes or e["target"] not in nodes:
            raise GraphError(f"edge refers to unknown node: {e}")
        indeg[e["target"]] += 1
    order, ready = [], [i for i in nodes if indeg[i] == 0]
    while ready:
        i = ready.pop(0)
        order.append(nodes[i])
        for e in graph["edges"]:
            if e["source"] == i:
                indeg[e["target"]] -= 1
                if indeg[e["target"]] == 0:
                    ready.append(e["target"])
    if len(order) != len(nodes):
        raise GraphError("the pipeline graph contains a cycle")
    return order


def _run(job: dict, timeout: int) -> dict:
    job_id = uuid.uuid4().hex[:10]
    out_dir = os.path.join(WORK_DIR, job_id)
    os.makedirs(out_dir, exist_ok=True)
    job["out_dir"] = out_dir
    jp, rp = os.path.join(out_dir, "job.json"), os.path.join(out_dir, "result.json")
    json.dump(job, open(jp, "w"))
    try:
        proc = subprocess.run([sys.executable, HARNESS, jp, rp], capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        return {"job_id": job_id, "fatal": f"execution timed out after {timeout}s"}
    if not os.path.exists(rp):
        return {"job_id": job_id, "fatal": proc.stderr[-2000:] or "runner crashed"}
    res = json.load(open(rp))
    res["job_id"] = job_id
    return res


def _require_dataset(p: Project):
    if p.dataset is None:
        raise GraphError("upload a dataset (CSV) first")


def run_pipeline(p: Project, graph: dict | None = None) -> dict:
    """[tool_1 execute] r1 + r5* -> r6 (record) + r7* (charts)."""
    _require_dataset(p)
    graph = graph or p.graph
    order = topo_order(graph)
    res = _run(
        {"mode": "pipeline", "dataset": p.dataset_path, "nodes": order, "edges": graph["edges"]},
        timeout=int(os.environ.get("EXEC_TIMEOUT", "90")),
    )
    if "fatal" not in res:
        res["charts"] = [
            {"node": r["node"], "label": r["label"], "url": f"/files/{res['job_id']}/{c}"}
            for r in res["nodes"]
            for c in r.get("charts", [])
        ]
        res["errors"] = [r for r in res["nodes"] if r["status"] == "error"]
    return res


def outputs_pkl(run: dict | None) -> str | None:
    if not run or "job_id" not in run:
        return None
    return os.path.join(WORK_DIR, run["job_id"], "outputs.pkl")


def chart_paths(run: dict | None) -> list[str]:
    if not run:
        return []
    return [os.path.join(WORK_DIR, c["url"].split("/files/", 1)[1]) for c in run.get("charts", [])]


def run_query(p: Project, code: str) -> dict:
    """[tool_1 execute] r12 -> r13 (record) + r14* (charts)."""
    _require_dataset(p)
    res = _run({"mode": "query", "dataset": p.dataset_path, "outputs_pkl": outputs_pkl(p.run_result), "code": code}, 60)
    res["charts"] = [f"/files/{res['job_id']}/{c}" for c in res.get("charts", [])]
    res["chart_paths"] = [os.path.join(WORK_DIR, u.split("/files/", 1)[1]) for u in res["charts"]]
    return res


def run_tests(p: Project, tests: list[dict]) -> dict:
    """[tool_1 execute] r19* -> r20 (evaluation record)."""
    _require_dataset(p)
    return _run({"mode": "tests", "dataset": p.dataset_path, "outputs_pkl": outputs_pkl(p.run_result), "tests": tests}, 60)


def run_probes(p: Project, probes: list[dict]) -> dict:
    """[tool_1 execute] r23* -> r24 (evaluation record)."""
    _require_dataset(p)
    order = topo_order(p.graph)
    return _run(
        {
            "mode": "probes",
            "dataset": p.dataset_path,
            "outputs_pkl": outputs_pkl(p.run_result),
            "nodes": order,
            "edges": p.graph["edges"],
            "probes": probes,
        },
        int(os.environ.get("PROBE_TIMEOUT", "180")),
    )
