"""tool_1: deterministic executor for generated code. Runs in a separate process.

Usage: python runner.py <job.json>   -> prints a JSON result on stdout.

Modes
- pipeline: execute node codes in topological order -> node_values, node_plots, errors
- explore:  execute exploration code over stored node values -> statistics, histograms
- checks:   execute check codes over stored node values -> check_results
- tests:    execute test codes against node functions -> test_results
"""
from __future__ import annotations

import contextlib
import io
import json
import os
import pickle
import sys
import traceback
from typing import Any

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402


def base_namespace() -> dict[str, Any]:
    return {"pd": pd, "np": np, "plt": plt, "matplotlib": matplotlib, "__name__": "node"}


def summarize(value: Any) -> dict[str, Any]:
    """node_values record: type + compact, displayable summary of a value."""
    rec: dict[str, Any] = {"type": type(value).__name__}
    try:
        if isinstance(value, pd.DataFrame):
            rec["shape"] = list(value.shape)
            rec["columns"] = [str(c) for c in value.columns]
            rec["dtypes"] = {str(c): str(t) for c, t in value.dtypes.items()}
            head = value.head(10).reset_index() if not isinstance(value.index, pd.RangeIndex) else value.head(10)
            rec["preview"] = json.loads(head.to_json(orient="split", date_format="iso", default_handler=str))
            num = value.select_dtypes("number")
            if not num.empty:
                rec["describe"] = json.loads(num.describe().round(4).to_json(default_handler=str))
        elif isinstance(value, pd.Series):
            rec["shape"] = [len(value)]
            rec["dtype"] = str(value.dtype)
            rec["name"] = str(value.name)
            rec["preview"] = json.loads(value.head(15).to_frame().reset_index().to_json(orient="split", default_handler=str))
        elif isinstance(value, (int, float, np.integer, np.floating, bool, str)) or value is None:
            rec["value"] = value.item() if hasattr(value, "item") else value
        elif isinstance(value, np.ndarray):
            rec["shape"] = list(value.shape)
            rec["repr"] = np.array2string(value, threshold=30)
        elif isinstance(value, dict):
            rec["keys"] = [str(k) for k in list(value)[:30]]
            rec["repr"] = repr(value)[:1500]
        else:
            rec["repr"] = repr(value)[:1500]
    except Exception as e:  # summary must never fail the run
        rec["repr"] = f"<unsummarizable: {e}>"
    return rec


def save_figures(prefix: str, plot_dir: str) -> list[str]:
    paths = []
    for i, num in enumerate(plt.get_fignums()):
        fig = plt.figure(num)
        path = os.path.join(plot_dir, f"{prefix}_{i}.png")
        fig.savefig(path, dpi=90, bbox_inches="tight")
        paths.append(path)
    plt.close("all")
    return paths


def topo_order(graph: dict) -> list[str]:
    ids = [n["id"] for n in graph["nodes"]]
    indeg = {i: 0 for i in ids}
    for e in graph["edges"]:
        if e["target"] in indeg and e["source"] in indeg:
            indeg[e["target"]] += 1
    order, ready = [], [i for i in ids if indeg[i] == 0]
    while ready:
        n = ready.pop(0)
        order.append(n)
        for e in graph["edges"]:
            if e["source"] == n and e["target"] in indeg:
                indeg[e["target"]] -= 1
                if indeg[e["target"]] == 0:
                    ready.append(e["target"])
    if len(order) != len(ids):
        raise ValueError("graph has a cycle")
    return order


def load_values(run_dir: str) -> dict[str, Any]:
    vals = {}
    vdir = os.path.join(run_dir, "values")
    if os.path.isdir(vdir):
        for f in os.listdir(vdir):
            if f.endswith(".pkl"):
                with open(os.path.join(vdir, f), "rb") as fh:
                    vals[f[:-4]] = pickle.load(fh)
    return vals


def run_pipeline(job: dict) -> dict:
    graph, codes, run_dir = job["graph"], job["codes"], job["run_dir"]
    plot_dir = os.path.join(run_dir, "plots")
    val_dir = os.path.join(run_dir, "values")
    os.makedirs(plot_dir, exist_ok=True)
    os.makedirs(val_dir, exist_ok=True)
    only = set(job.get("only") or [])
    values: dict[str, Any] = load_values(run_dir) if only else {}
    node_values, node_plots, errors = {}, {}, {}
    kinds = {n["id"]: n.get("kind", "step") for n in graph["nodes"]}
    parents = {n["id"]: [e["source"] for e in graph["edges"] if e["target"] == n["id"]] for n in graph["nodes"]}
    for nid in topo_order(graph):
        if only and nid not in only:
            continue
        if kinds[nid] == "dataset":
            values[nid] = pd.read_csv(job["dataset_path"])
        else:
            failed_parent = [p for p in parents[nid] if p not in values]
            if failed_parent:
                node_values[nid] = {"status": "skipped", "reason": f"upstream not available: {failed_parent}"}
                continue
            code = codes.get(nid)
            if not code:
                node_values[nid] = {"status": "skipped", "reason": "no code"}
                continue
            ns = base_namespace()
            stdout = io.StringIO()
            try:
                with contextlib.redirect_stdout(stdout):
                    exec(compile(code, f"<node {nid}>", "exec"), ns)
                    if "run" not in ns:
                        raise NameError("node code must define run(inputs)")
                    inputs = {p: (values[p].copy() if hasattr(values[p], "copy") else values[p]) for p in parents[nid]}
                    values[nid] = ns["run"](inputs)
            except Exception:
                plt.close("all")
                errors[nid] = traceback.format_exc(limit=6)
                node_values[nid] = {"status": "error", "error": errors[nid]}
                continue
            node_plots[nid] = save_figures(nid, plot_dir)
        rec = summarize(values[nid])
        rec["status"] = "ok"
        node_values[nid] = rec
        try:
            with open(os.path.join(val_dir, f"{nid}.pkl"), "wb") as fh:
                pickle.dump(values[nid], fh)
        except Exception:
            pass
    return {"node_values": node_values, "node_plots": node_plots, "errors": errors}


def run_explore(job: dict) -> dict:
    values = load_values(job["run_dir"])
    hist_dir = os.path.join(job["run_dir"], "explore")
    os.makedirs(hist_dir, exist_ok=True)
    ns = base_namespace()
    try:
        exec(compile(job["code"], "<exploration>", "exec"), ns)
        stats = ns["explore"](values)
        stats = json.loads(json.dumps(stats, default=str))
    except Exception:
        plt.close("all")
        return {"error": traceback.format_exc(limit=6)}
    return {"statistics": stats, "histograms": save_figures(job.get("tag", "q"), hist_dir)}


def run_checks(job: dict) -> dict:
    values = load_values(job["run_dir"])
    results = []
    for item in job["checks"]:
        ns = base_namespace()
        try:
            exec(compile(item["code"], "<check>", "exec"), ns)
            out = ns["check"](values)
            passed, msg = (out if isinstance(out, tuple) else (out, ""))
            results.append({"check": item["check"], "status": "pass" if bool(passed) else "fail", "message": str(msg)})
        except AssertionError as e:
            results.append({"check": item["check"], "status": "fail", "message": str(e)})
        except Exception:
            results.append({"check": item["check"], "status": "error", "message": traceback.format_exc(limit=3)})
        plt.close("all")
    return {"results": results}


def run_tests(job: dict) -> dict:
    results = []
    for item in job["tests"]:
        ns = base_namespace()
        try:
            exec(compile(job["codes"][item["node"]], f"<node {item['node']}>", "exec"), ns)
            run_fn = ns["run"]
            tns = base_namespace()
            exec(compile(item["code"], "<test>", "exec"), tns)
            tns["test"](run_fn)
            results.append({"test": item["test"], "node": item["node"], "status": "pass", "message": ""})
        except AssertionError as e:
            results.append({"test": item["test"], "node": item["node"], "status": "fail",
                            "message": str(e) or traceback.format_exc(limit=2)})
        except Exception:
            results.append({"test": item["test"], "node": item["node"], "status": "error",
                            "message": traceback.format_exc(limit=3)})
        plt.close("all")
    return {"results": results}


def main() -> None:
    with open(sys.argv[1]) as fh:
        job = json.load(fh)
    real_stdout = sys.stdout
    sys.stdout = io.StringIO()  # generated code must not corrupt the JSON channel
    try:
        out = {"pipeline": run_pipeline, "explore": run_explore, "checks": run_checks, "tests": run_tests}[job["mode"]](job)
    except Exception:
        out = {"fatal": traceback.format_exc()}
    sys.stdout = real_stdout
    print(json.dumps(out, default=str))


if __name__ == "__main__":
    main()
