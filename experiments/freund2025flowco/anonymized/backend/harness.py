"""tool_1 execute — sandboxed runner, launched as a subprocess by runner.py.

Usage: python harness.py job.json result.json

Job modes:
  pipeline : run every node's code (r5) in topological order over the dataset (r1)
             -> per-node outputs (r6) + charts (r7)
  query    : run one query script (r12) over stored pipeline outputs -> r13 + r14
  tests    : run test functions (r19) over stored outputs -> r20
  probes   : run probe functions (r23) that may re-run the pipeline on perturbed data -> r24
"""
import contextlib
import io
import json
import os
import pickle
import sys
import traceback

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

SAFE_GLOBALS = {"pd": pd, "np": np, "plt": plt}


def preview(value):
    """Make a JSON-friendly preview of a node output."""
    if isinstance(value, pd.DataFrame):
        head = value.head(20)
        return {
            "kind": "table",
            "shape": list(value.shape),
            "columns": [str(c) for c in head.columns],
            "rows": json.loads(head.to_json(orient="values", date_format="iso", default_handler=str)),
        }
    if isinstance(value, pd.Series):
        return preview(value.to_frame())
    if value is None:
        return {"kind": "none"}
    if isinstance(value, (int, float, np.integer, np.floating, bool, np.bool_)):
        return {"kind": "value", "value": value.item() if hasattr(value, "item") else value}
    try:
        txt = json.dumps(value, default=str)
        if len(txt) > 4000:
            txt = txt[:4000] + "…"
        return {"kind": "object", "value": txt}
    except Exception:
        return {"kind": "object", "value": repr(value)[:4000]}


def load_func(code, name):
    ns = dict(SAFE_GLOBALS)
    exec(compile(code, f"<{name}>", "exec"), ns)
    for fn in ("run", "test", "probe"):
        if fn in ns and callable(ns[fn]):
            return ns[fn]
    raise ValueError(f"{name}: no run/test/probe function defined")


def save_figures(out_dir, prefix):
    paths = []
    for i, num in enumerate(plt.get_fignums()):
        fig = plt.figure(num)
        p = os.path.join(out_dir, f"{prefix}_{i}.png")
        fig.savefig(p, dpi=90, bbox_inches="tight")
        paths.append(os.path.basename(p))
    plt.close("all")
    return paths


def execute_pipeline(nodes, edges, df, out_dir=None, capture=True):
    """Run nodes in the given (topological) order. Returns (outputs, per-node records)."""
    parents = {n["id"]: [e["source"] for e in edges if e["target"] == n["id"]] for n in nodes}
    outputs, records = {}, []
    for n in nodes:
        rec = {"node": n["id"], "label": n.get("label", n["id"]), "status": "ok", "stdout": "", "charts": []}
        missing = [p for p in parents[n["id"]] if p not in outputs]
        if missing:
            rec.update(status="skipped", error=f"upstream step(s) failed: {', '.join(missing)}")
            records.append(rec)
            continue
        buf = io.StringIO()
        try:
            fn = load_func(n.get("code") or "", n["id"])
            with contextlib.redirect_stdout(buf):
                val = fn({p: outputs[p] for p in parents[n["id"]]}, df.copy())
            outputs[n["id"]] = val
            rec["output"] = preview(val)
        except Exception:
            rec.update(status="error", error=traceback.format_exc(limit=4))
        rec["stdout"] = buf.getvalue()[-3000:]
        if out_dir:
            rec["charts"] = save_figures(out_dir, n["id"])
        else:
            plt.close("all")
        records.append(rec)
    return outputs, records


def main():
    job = json.load(open(sys.argv[1]))
    out_dir = job["out_dir"]
    os.makedirs(out_dir, exist_ok=True)
    df = pd.read_pickle(job["dataset"])
    mode = job["mode"]
    result = {}

    if mode == "pipeline":
        outputs, records = execute_pipeline(job["nodes"], job["edges"], df, out_dir)
        with open(os.path.join(out_dir, "outputs.pkl"), "wb") as f:
            pickle.dump({k: v for k, v in outputs.items() if _picklable(v)}, f)
        result = {"nodes": records}

    else:
        outputs = {}
        op = job.get("outputs_pkl")
        if op and os.path.exists(op):
            outputs = pickle.load(open(op, "rb"))

        if mode == "query":
            buf = io.StringIO()
            ns = dict(SAFE_GLOBALS, outputs=outputs, df=df.copy())
            try:
                with contextlib.redirect_stdout(buf):
                    exec(compile(job["code"], "<query>", "exec"), ns)
                result = {"status": "ok", "result": preview(ns.get("result")), "stdout": buf.getvalue()[-4000:]}
            except Exception:
                result = {"status": "error", "error": traceback.format_exc(limit=4), "stdout": buf.getvalue()[-4000:]}
            result["charts"] = save_figures(out_dir, "query")

        elif mode == "tests":
            rows = []
            for t in job["tests"]:
                row = {"id": t["id"], "status": "pass", "message": ""}
                try:
                    fn = load_func(t["code"], t["id"])
                    with contextlib.redirect_stdout(io.StringIO()):
                        fn(outputs, df.copy())
                except AssertionError as e:
                    row.update(status="fail", message=str(e) or "assertion failed")
                except Exception as e:
                    row.update(status="error", message=f"{type(e).__name__}: {e}")
                plt.close("all")
                rows.append(row)
            result = {"tests": rows}

        elif mode == "probes":
            nodes, edges = job["nodes"], job["edges"]

            def pipeline(data):
                outs, _ = execute_pipeline(nodes, edges, data)
                return outs

            rows = []
            for p in job["probes"]:
                row = {"id": p["id"], "verdict": "error", "message": "", "metrics": {}}
                try:
                    fn = load_func(p["code"], p["id"])
                    with contextlib.redirect_stdout(io.StringIO()):
                        r = fn(pipeline, df.copy(), outputs)
                    r = r or {}
                    row["verdict"] = str(r.get("verdict", "unknown"))
                    row["message"] = str(r.get("message", ""))
                    row["metrics"] = json.loads(json.dumps(r.get("metrics", {}), default=str))
                except Exception as e:
                    row["message"] = f"{type(e).__name__}: {e}"
                plt.close("all")
                rows.append(row)
            result = {"probes": rows}

    json.dump(result, open(sys.argv[2], "w"), default=str)


def _picklable(v):
    try:
        pickle.dumps(v)
        return True
    except Exception:
        return False


if __name__ == "__main__":
    main()
