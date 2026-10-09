"""Session state and the nine processes of design.json, wired together."""
from __future__ import annotations

import copy
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from typing import Any

import pandas as pd

from . import ops
from .graph_tools import slug, tool2_apply_edit_calls, unique_id, validate_graph

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "data")
RUN_DIR = os.path.join(DATA_DIR, "run")
SESSION_FILE = os.path.join(DATA_DIR, "session.json")
RUNNER = os.path.join(ROOT, "hai", "runner.py")
EXEC_TIMEOUT = int(os.environ.get("HAI_EXEC_TIMEOUT", "120"))
MAX_REPAIRS = int(os.environ.get("HAI_MAX_REPAIRS", "2"))

LOCK = threading.RLock()


def empty_state() -> dict:
    return {
        "dataset": None,                      # dataset
        "graph": {"nodes": [], "edges": []},  # graph
        "requirements": {},                   # node_requirements*
        "output_types": {},                   # output_types*
        "codes": {},                          # node_codes*
        "node_values": {},                    # node_values
        "node_plots": {},                     # node_plots*
        "versions": {"graph": 1, "requirements": 0, "codes": 0, "values": 0},
        "history": [],                        # earlier versions of graph/requirements/codes
        "repairs": [],                        # P3 log
        "qa": [],                             # P4 rounds
        "edits": [],                          # P5 rounds
        "checks": None,                       # P7 current round
        "tests": None,                        # P8 current round
        "visual": [],                         # P9 rounds
        "log": [],
        "dirty": False,                       # P6: human edits not yet synced to code
    }


STATE: dict = empty_state()


def save() -> None:
    os.makedirs(DATA_DIR, exist_ok=True)
    with open(SESSION_FILE, "w") as fh:
        json.dump(STATE, fh, default=str)


def load() -> None:
    global STATE
    if os.path.exists(SESSION_FILE):
        try:
            with open(SESSION_FILE) as fh:
                STATE = {**empty_state(), **json.load(fh)}
        except Exception:
            STATE = empty_state()


def log(step: str, detail: str = "") -> None:
    STATE["log"].append({"t": time.strftime("%H:%M:%S"), "step": step, "detail": detail})
    STATE["log"] = STATE["log"][-200:]


def snapshot(reason: str) -> None:
    """Keep earlier versions so they stay available after a version change."""
    STATE["history"].append({"reason": reason, "versions": dict(STATE["versions"]),
                             "graph": copy.deepcopy(STATE["graph"]), "requirements": dict(STATE["requirements"]),
                             "codes": dict(STATE["codes"]), "output_types": dict(STATE["output_types"])})
    STATE["history"] = STATE["history"][-30:]


def bump(*keys: str) -> None:
    for k in keys:
        STATE["versions"][k] += 1


# ---------- dataset + P1 ------------------------------------------------------------

def set_dataset(name: str, csv_text: str) -> None:
    df = pd.read_csv(io.StringIO(csv_text))
    os.makedirs(DATA_DIR, exist_ok=True)
    path = os.path.join(DATA_DIR, "dataset.csv")
    df.to_csv(path, index=False)
    STATE.clear()
    STATE.update(empty_state())
    STATE["dataset"] = {
        "name": name, "path": path, "n_rows": int(len(df)),
        "dtypes": {str(c): str(t) for c, t in df.dtypes.items()},
        "head_csv": df.head(8).to_csv(index=False),
        "preview": json.loads(df.head(50).to_json(orient="split", default_handler=str)),
    }
    STATE["graph"] = {"nodes": [{"id": "dataset", "label": name, "description": "Input dataset", "x": 80, "y": 200,
                                 "kind": "dataset"}], "edges": []}
    shutil.rmtree(RUN_DIR, ignore_errors=True)
    log("dataset", f"loaded {name} ({len(df)} rows)")


def human_set_graph(graph: dict, requirements: dict | None = None) -> dict:
    """P1 [human compose] and P6 [human modify]: graph (and requirement text) edited on the canvas."""
    for n in graph["nodes"]:
        n.setdefault("kind", "step")
        n["id"] = n["id"] if n["id"] else unique_id(graph, slug(n.get("label", "step")))
    problems = validate_graph(graph)
    if problems:
        raise ValueError("; ".join(problems))
    structural = _structure(graph) != _structure(STATE["graph"])
    req_changed = requirements is not None and requirements != {k: v for k, v in STATE["requirements"].items()
                                                                if k in requirements}
    if (structural or req_changed) and STATE["codes"]:
        snapshot("before direct edit")
        STATE["dirty"] = True
        if structural:
            bump("graph")
        if req_changed:
            bump("requirements")
    STATE["graph"] = graph
    ids = {n["id"] for n in graph["nodes"]}
    if requirements is not None:
        STATE["requirements"].update({k: v for k, v in requirements.items() if k in ids})
    STATE["requirements"] = {k: v for k, v in STATE["requirements"].items() if k in ids}
    for n in graph["nodes"]:
        if n.get("kind") != "dataset" and n["id"] not in STATE["requirements"] and STATE["codes"]:
            # P6: a node added by hand starts with its description as requirement (editable in the inspector)
            STATE["requirements"][n["id"]] = n.get("description") or n["label"]
    return STATE


def _structure(g: dict):
    return (sorted((n["id"], n["label"], n.get("description", "")) for n in g["nodes"]),
            sorted((e["source"], e["target"]) for e in g["edges"]))


# ---------- tool_1 --------------------------------------------------------------------

def _run_job(job: dict) -> dict:
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as fh:
        json.dump(job, fh)
        path = fh.name
    try:
        proc = subprocess.run([sys.executable, "-I", RUNNER, path], capture_output=True, text=True,
                              timeout=EXEC_TIMEOUT, cwd=DATA_DIR)
    except subprocess.TimeoutExpired:
        return {"fatal": f"execution timed out after {EXEC_TIMEOUT}s"}
    finally:
        os.unlink(path)
    try:
        return json.loads(proc.stdout.strip().splitlines()[-1])
    except Exception:
        return {"fatal": proc.stderr[-3000:] or "runner produced no output"}


def tool1_execute_pipeline(codes: dict) -> dict:
    """[tool_1 execute]: run every node; returns node_values, node_plots, errors."""
    shutil.rmtree(RUN_DIR, ignore_errors=True)
    os.makedirs(RUN_DIR, exist_ok=True)
    out = _run_job({"mode": "pipeline", "graph": STATE["graph"], "codes": codes,
                    "dataset_path": STATE["dataset"]["path"], "run_dir": RUN_DIR})
    if "fatal" in out:
        raise RuntimeError(out["fatal"])
    return out


def tool1_select_offending(errors: dict, codes: dict) -> dict:
    """P3 [tool_1 select]: pick the first failing node (topological order) -> offending_code + execution_error."""
    order = [n["id"] for n in STATE["graph"]["nodes"]]
    nid = sorted(errors, key=lambda i: order.index(i) if i in order else 999)[0]
    return {"node": nid, "code": codes[nid], "error": errors[nid]}


def execute_and_repair() -> None:
    """tool_1 execute, followed automatically by P3 (repair loop) when a node fails."""
    out = tool1_execute_pipeline(STATE["codes"])
    rounds = 0
    while out["errors"] and rounds < MAX_REPAIRS:
        rounds += 1
        off = tool1_select_offending(out["errors"], STATE["codes"])
        log("P3 tool_1 select", f"node {off['node']} failed")
        new_code = ops.model_repair_code(STATE["requirements"], off, off["error"])
        repair = {"node": off["node"], "error": off["error"], "code_before": off["code"], "code_after": new_code}
        STATE["codes"][off["node"]] = new_code
        bump("codes")
        out = tool1_execute_pipeline(STATE["codes"])
        repair["repaired_output"] = out["node_values"].get(off["node"])
        repair["status"] = "repaired" if off["node"] not in out["errors"] else "still failing"
        STATE["repairs"].append(repair)
        log("P3 model modify + tool_1 execute", f"{off['node']}: {repair['status']}")
    STATE["node_values"] = out["node_values"]
    STATE["node_plots"] = {k: [os.path.relpath(p, DATA_DIR) for p in v] for k, v in out["node_plots"].items()}
    bump("values")
    STATE["dirty"] = False


# ---------- processes ---------------------------------------------------------------

def p2_generate_pipeline() -> None:
    if not STATE["dataset"]:
        raise ValueError("load a dataset first")
    if not ops.step_ids(STATE["graph"]):
        raise ValueError("add at least one analysis node")
    if STATE["codes"]:
        snapshot("before regenerate")
    gen = ops.model_generate_requirements(STATE["dataset"], STATE["graph"])
    STATE["requirements"], STATE["output_types"] = gen["requirements"], gen["output_types"]
    bump("requirements")
    log("P2 model generate", "node requirements + output types")
    save()
    STATE["codes"] = ops.model_generate_codes(STATE["dataset"], STATE["graph"], STATE["requirements"], STATE["output_types"])
    bump("codes")
    log("P2 model generate", "node codes")
    save()
    execute_and_repair()
    log("P2 tool_1 execute", "pipeline executed")


def p4_ask(question: str) -> dict:
    code = ops.model_generate_exploration(STATE["graph"], STATE["node_values"], question)
    tag = f"q{len(STATE['qa'])}"
    out = _run_job({"mode": "explore", "code": code, "run_dir": RUN_DIR, "tag": tag})
    rnd = {"question": question, "exploration_code": code}
    if "error" in out or "fatal" in out:
        rnd["error"] = out.get("error") or out.get("fatal")
        rnd["statistics"], rnd["histograms"] = {}, []
        rnd["answer"] = "The exploration code failed; see the error below."
    else:
        rnd["statistics"] = out["statistics"]
        rnd["histograms"] = [os.path.relpath(p, DATA_DIR) for p in out["histograms"]]
        rnd["answer"] = ops.model_generate_answer(question, out["statistics"], out["histograms"])
    STATE["qa"].append(rnd)
    log("P4", f"answered: {question[:60]}")
    return rnd


def p5_edit(edit_request: str) -> dict:
    calls = ops.model_generate_edit_calls(STATE["graph"], STATE["requirements"], STATE["codes"], edit_request)
    log("P5 model generate", f"{len(calls)} edit calls")
    snapshot("before language edit")
    graph_2, applied = tool2_apply_edit_calls(STATE["graph"], calls)
    STATE["graph"] = graph_2
    bump("graph")
    STATE["requirements"] = ops.model_modify_requirements(graph_2, STATE["requirements"], STATE["codes"])
    bump("requirements")
    STATE["codes"] = ops.model_modify_codes(graph_2, STATE["requirements"], STATE["codes"])
    STATE["output_types"] = {k: v for k, v in STATE["output_types"].items() if k in STATE["codes"]}
    bump("codes")
    execute_and_repair()
    rnd = {"edit_request": edit_request, "graph_edit_calls": calls, "applied": applied}
    STATE["edits"].append(rnd)
    log("P5 tool_1 execute", "pipeline re-executed")
    return rnd


def p6_sync() -> None:
    out = ops.model_sync_codes(STATE["graph"], STATE["requirements"], STATE["codes"], STATE["output_types"])
    STATE["codes"], STATE["output_types"] = out["codes"], out["output_types"]
    bump("graph", "codes")
    log("P6 model modify", "codes synced to direct edits")
    execute_and_repair()


def _run_checks(check_texts: list[str], check_codes: list[str]) -> list[dict]:
    out = _run_job({"mode": "checks", "run_dir": RUN_DIR,
                    "checks": [{"check": c, "code": k} for c, k in zip(check_texts, check_codes)]})
    if "fatal" in out:
        raise RuntimeError(out["fatal"])
    return out["results"]


def p7_checks(checks_1: list[str]) -> dict:
    checks_2 = ops.model_expand_checks(STATE["graph"], STATE["requirements"], STATE["codes"], checks_1)
    STATE["checks"] = {"checks_1": checks_1, "checks_2": checks_2, "check_codes": [], "results": [], "fixes": []}
    save()
    codes = ops.model_translate_checks(STATE["graph"], STATE["requirements"], STATE["codes"], checks_2)
    STATE["checks"]["check_codes"] = codes
    STATE["checks"]["results"] = [_run_checks(checks_2, codes)]
    log("P7", f"{len(checks_2)} checks executed")
    return STATE["checks"]


def p7_fix(fix_request: str) -> dict:
    if fix_request not in ("fix_code", "fix_requirements"):
        raise ValueError("fix_request must be fix_code or fix_requirements")
    c = STATE["checks"]
    snapshot(f"before check fix ({fix_request})")
    out = ops.model_fix_from_checks(STATE["graph"], STATE["requirements"], STATE["codes"], c["check_codes"],
                                    c["results"][-1], fix_request)
    STATE["requirements"], STATE["codes"] = out["requirements"], out["codes"]
    for n in STATE["graph"]["nodes"]:
        if n["id"] in out["descriptions"]:
            n["description"] = out["descriptions"][n["id"]]
    bump("graph", "requirements", "codes")
    execute_and_repair()
    c["results"].append(_run_checks(c["checks_2"], c["check_codes"]))
    c["fixes"].append(fix_request)
    log("P7 model modify + tool_1 execute", f"fix ({fix_request}) and checks re-run")
    return c


def p8_tests(test_cases_1: list[str]) -> dict:
    tests = ops.model_expand_tests(STATE["graph"], STATE["codes"], test_cases_1)
    STATE["tests"] = {"test_cases_1": test_cases_1, "test_cases_2": tests, "test_codes": [], "results": []}
    save()
    codes = ops.model_generate_tests(STATE["graph"], STATE["codes"], tests)
    STATE["tests"]["test_codes"] = codes
    out = _run_job({"mode": "tests", "codes": STATE["codes"],
                    "tests": [{**t, "code": k} for t, k in zip(tests, codes)]})
    if "fatal" in out:
        raise RuntimeError(out["fatal"])
    STATE["tests"]["results"] = out["results"]
    log("P8", f"{len(tests)} tests executed")
    return STATE["tests"]


def p9_visual(visual_check: str) -> dict:
    plots = [{"node": nid, "path": os.path.join(DATA_DIR, p)} for nid, ps in STATE["node_plots"].items() for p in ps]
    if not plots:
        raise ValueError("the pipeline has produced no plots")
    verdict = ops.model_evaluate_plots(plots, visual_check)
    rnd = {"visual_check": visual_check, "verdict": verdict, "values_version": STATE["versions"]["values"]}
    STATE["visual"].append(rnd)
    log("P9 model evaluate", verdict)
    return rnd
