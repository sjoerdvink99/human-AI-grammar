"""tool_1: the code execution environment.

Reads one JSON job from stdin and writes one JSON result to stdout.
Modes:
  run_graph  execute node functions in dependency order (process 2, 3, 5, 6, 7)
  checks     run the graph, then run assertion checks on node outputs (process 7)
  tests      run unit tests against individual node functions (process 8)
  explore    run the graph, then run ad-hoc exploration code (process 4)
"""
import base64
import contextlib
import io
import json
import math
import os
import sys
import traceback

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

BASE_NS = {"pd": pd, "np": np, "plt": plt, "matplotlib": matplotlib, "math": math}


def fig_to_b64(fig, path=None):
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=90, bbox_inches="tight")
    data = buf.getvalue()
    if path:
        with open(path, "wb") as f:
            f.write(data)
    return base64.b64encode(data).decode()


def jsonable(v, depth=0):
    if depth > 4:
        return repr(v)[:200]
    if v is None or isinstance(v, (bool, str)):
        return v if not isinstance(v, str) else v[:2000]
    if isinstance(v, (int, np.integer)):
        return int(v)
    if isinstance(v, (float, np.floating)):
        f = float(v)
        return None if math.isnan(f) or math.isinf(f) else round(f, 6)
    if isinstance(v, dict):
        return {str(k): jsonable(x, depth + 1) for k, x in list(v.items())[:50]}
    if isinstance(v, (list, tuple, set)):
        return [jsonable(x, depth + 1) for x in list(v)[:50]]
    if isinstance(v, np.ndarray):
        return jsonable(v.tolist()[:50], depth + 1)
    if isinstance(v, pd.Timestamp):
        return v.isoformat()
    return repr(v)[:500]


def summarize(value):
    """node_values: a compact record describing a node output."""
    if isinstance(value, pd.DataFrame):
        head = value.head(15).copy()
        for c in head.columns:
            if not pd.api.types.is_numeric_dtype(head[c]):
                head[c] = head[c].astype(str)
        return {
            "type": "DataFrame",
            "shape": list(value.shape),
            "dtypes": {str(c): str(t) for c, t in value.dtypes.items()},
            "columns": [str(c) for c in head.columns],
            "rows": jsonable(head.values.tolist()),
            "index": [str(i) for i in head.index],
        }
    if isinstance(value, pd.Series):
        return {
            "type": "Series",
            "name": str(value.name),
            "length": int(len(value)),
            "dtype": str(value.dtype),
            "items": [[str(k), jsonable(v)] for k, v in value.head(30).items()],
        }
    if isinstance(value, matplotlib.figure.Figure):
        return {"type": "Figure"}
    return {"type": type(value).__name__, "value": jsonable(value)}


KIND_CHECKS = {
    "DataFrame": lambda v: isinstance(v, pd.DataFrame),
    "Series": lambda v: isinstance(v, pd.Series),
    "Figure": lambda v: isinstance(v, matplotlib.figure.Figure),
    "dict": lambda v: isinstance(v, dict),
    "list": lambda v: isinstance(v, (list, tuple)),
    "int": lambda v: isinstance(v, (int, np.integer)) and not isinstance(v, bool),
    "float": lambda v: isinstance(v, (float, int, np.floating, np.integer)) and not isinstance(v, bool),
    "number": lambda v: isinstance(v, (float, int, np.floating, np.integer)) and not isinstance(v, bool),
    "str": lambda v: isinstance(v, str),
    "bool": lambda v: isinstance(v, (bool, np.bool_)),
    "ndarray": lambda v: isinstance(v, np.ndarray),
    "any": lambda v: True,
}


def validate_type(value, output_type):
    """Output-type validation for the extended output types (process 2/3)."""
    if not output_type:
        return None
    kind = output_type.get("kind", "any")
    check = KIND_CHECKS.get(kind, lambda v: True)
    if not check(value):
        return f"expected output kind {kind} ({output_type.get('spec', '')}) but got {type(value).__name__}"
    cols = output_type.get("columns") or []
    if kind == "DataFrame" and cols:
        missing = [c for c in cols if c not in value.columns]
        if missing:
            return f"DataFrame is missing required columns {missing}; has {list(map(str, value.columns))}"
    return None


def short_tb(code_name):
    lines = traceback.format_exc().splitlines()
    keep = [l for l in lines if code_name in l or not l.startswith("  File")]
    return "\n".join(keep[-12:])


def load_function(node):
    """Compile node code and return the function object (raises on syntax/name errors)."""
    name = f"<node {node['id']}>"
    try:
        compiled = compile(node["code"] or "", name, "exec")
    except SyntaxError as e:
        raise NodeError("syntax", f"SyntaxError line {e.lineno}: {e.msg}\n{(e.text or '').rstrip()}")
    ns = dict(BASE_NS)
    try:
        exec(compiled, ns)
    except Exception:
        raise NodeError("runtime", short_tb(name))
    fn = ns.get(node["func"])
    if not callable(fn):
        raise NodeError("syntax", f"function {node['func']} is not defined in the node code")
    return fn


class NodeError(Exception):
    def __init__(self, stage, message):
        super().__init__(message)
        self.stage = stage
        self.message = message


def run_graph(job, out_dir=None, capture_plots=True):
    data_path = job["dataset_path"]
    values, results = {}, {}
    for node in job["nodes"]:
        nid = node["id"]
        parents = node.get("parents", [])
        if any(p not in values for p in parents):
            results[nid] = {"status": "blocked", "message": "an upstream node did not produce a value"}
            continue
        stdout = io.StringIO()
        try:
            fn = load_function(node)
            args = [values[p] for p in parents] if parents else [data_path]
            plt.close("all")
            try:
                with contextlib.redirect_stdout(stdout):
                    value = fn(*args)
            except Exception:
                raise NodeError("runtime", short_tb(f"<node {nid}>"))
            if node.get("kind") == "plot" and value is None and plt.get_fignums():
                value = plt.gcf()
            if hasattr(value, "figure") and not isinstance(value, matplotlib.figure.Figure) and \
                    (node.get("outputType") or {}).get("kind") == "Figure":
                value = value.figure
            err = validate_type(value, node.get("outputType"))
            if err:
                raise NodeError("type", err)
            values[nid] = value
            res = {"status": "ok", "summary": summarize(value), "stdout": stdout.getvalue()[-2000:]}
            if isinstance(value, matplotlib.figure.Figure) and capture_plots:
                path = os.path.join(out_dir, f"plot_{nid}.png") if out_dir else None
                res["plot"] = fig_to_b64(value, path)
                res["plotPath"] = path
            results[nid] = res
        except NodeError as e:
            results[nid] = {"status": "error", "stage": e.stage, "message": e.message,
                            "stdout": stdout.getvalue()[-2000:]}
    plt.close("all")
    return values, results


def run_checks(job):
    values, results = run_graph(job, job.get("out_dir"), capture_plots=False)
    parents_of = {n["id"]: n.get("parents", []) for n in job["nodes"]}
    out = []
    for chk in job["checks"]:
        nid = chk["nodeId"]
        entry = {"nodeId": nid, "index": chk["index"]}
        if nid not in values:
            entry.update(passed=False, message="node has no value (it failed or was blocked)")
            out.append(entry)
            continue
        try:
            ns = dict(BASE_NS)
            exec(compile(chk["code"], f"<check {nid}#{chk['index']}>", "exec"), ns)
            inputs = [values.get(p) for p in parents_of.get(nid, [])]
            ns["check"](values[nid], inputs)
            entry.update(passed=True, message="")
        except AssertionError as e:
            entry.update(passed=False, message=str(e) or "assertion failed")
        except Exception as e:
            entry.update(passed=False, message=f"{type(e).__name__}: {e}")
        out.append(entry)
    return {"nodeResults": results, "checkResults": out}


def run_tests(job):
    out = []
    for t in job["tests"]:
        entry = {"nodeId": t["nodeId"], "index": t["index"]}
        stdout = io.StringIO()
        try:
            ns = dict(BASE_NS)
            ns["data_path"] = job["dataset_path"]
            exec(compile(t["nodeCode"], f"<node {t['nodeId']}>", "exec"), ns)
            exec(compile(t["code"], f"<test {t['nodeId']}#{t['index']}>", "exec"), ns)
            with contextlib.redirect_stdout(stdout):
                ns["test"]()
            entry.update(passed=True, message="")
        except AssertionError as e:
            entry.update(passed=False, message=str(e) or "assertion failed")
        except Exception as e:
            entry.update(passed=False, message=f"{type(e).__name__}: {e}")
        plt.close("all")
        out.append(entry)
    return {"testResults": out}


def run_explore(job):
    values, _ = run_graph(job, None, capture_plots=False)
    plt.close("all")
    labels = {n["id"]: n.get("var", n["id"]) for n in job["nodes"]}
    ns = dict(BASE_NS)
    ns["values"] = {labels[k]: v for k, v in values.items()}
    ns["data_path"] = job["dataset_path"]
    ns["statistics"] = {}
    stdout = io.StringIO()
    error = None
    try:
        with contextlib.redirect_stdout(stdout):
            exec(compile(job["code"], "<exploration>", "exec"), ns)
    except Exception:
        error = short_tb("<exploration>")
    histograms = []
    for i, num in enumerate(plt.get_fignums()):
        path = os.path.join(job["out_dir"], f"explore_{i}.png")
        histograms.append({"b64": fig_to_b64(plt.figure(num), path), "path": path})
    plt.close("all")
    return {"statistics": jsonable(ns.get("statistics", {})), "stdout": stdout.getvalue()[-3000:],
            "error": error, "histograms": histograms}


def main():
    job = json.load(sys.stdin)
    mode = job.get("mode")
    real_stdout = sys.stdout
    sys.stdout = io.StringIO()  # stray prints must not corrupt the JSON
    try:
        if mode == "run_graph":
            _, results = run_graph(job, job.get("out_dir"))
            result = {"nodeResults": results}
        elif mode == "checks":
            result = run_checks(job)
        elif mode == "tests":
            result = run_tests(job)
        elif mode == "explore":
            result = run_explore(job)
        elif mode == "profile":
            df = pd.read_csv(job["dataset_path"])
            result = {"profile": summarize(df)}
        else:
            result = {"error": f"unknown mode {mode}"}
    except Exception:
        result = {"error": traceback.format_exc()}
    sys.stdout = real_stdout
    json.dump(result, sys.stdout)


if __name__ == "__main__":
    main()
