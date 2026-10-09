"""tool_2 runner: executes one node's Python logic in an isolated subprocess.

Usage: python3 -I runner.py <job_dir>
job_dir contains job.json {"code": str, "inputs": [file names], "data_dirs": [dirs]} and input_*.json files.
Writes result.json {"ok", "columns", "dtypes", "total_rows", "rows_file" | "error", "stdout"}.
"""
import contextlib
import io
import json
import os
import sys
import traceback

job_dir = sys.argv[1]
with open(os.path.join(job_dir, "job.json")) as f:
    job = json.load(f)

result = {"ok": False}
stdout = io.StringIO()
try:
    import numpy as np
    import pandas as pd

    def load_data(name):
        """Load an available dataset (CSV or JSON records) as a DataFrame."""
        base = os.path.basename(name)
        for d in job["data_dirs"]:
            p = os.path.join(d, base)
            if os.path.exists(p):
                if base.lower().endswith(".json"):
                    return pd.read_json(p, orient="records")
                return pd.read_csv(p)
        available = sorted({f for d in job["data_dirs"] if os.path.isdir(d) for f in os.listdir(d)})
        raise FileNotFoundError(f"dataset {name!r} not found; available: {', '.join(available)}")

    inputs = []
    for fn in job["inputs"]:
        with open(os.path.join(job_dir, fn)) as f:
            inputs.append(pd.DataFrame(json.load(f)))
    scope = {
        "pd": pd,
        "np": np,
        "inputs": inputs,
        "input": inputs[0] if inputs else None,
        "load_data": load_data,
        "output": None,
    }
    with contextlib.redirect_stdout(stdout):
        exec(compile(job["code"], "<node>", "exec"), scope)
    out = scope.get("output")
    if out is None:
        raise ValueError("the node did not assign a value to `output`")
    if isinstance(out, pd.Series):
        out = out.to_frame().reset_index() if out.name is not None else out.reset_index()
    if not isinstance(out, pd.DataFrame):
        out = pd.DataFrame(out if isinstance(out, list) else [out] if isinstance(out, dict) else {"value": [out]})
    if not isinstance(out.index, pd.RangeIndex):
        out = out.reset_index()
    out.columns = [str(c) for c in out.columns]
    rows_file = os.path.join(job_dir, "output.json")
    out.to_json(rows_file, orient="records", date_format="iso")
    result = {
        "ok": True,
        "columns": list(out.columns),
        "dtypes": {c: str(t) for c, t in out.dtypes.items()},
        "total_rows": int(len(out)),
        "rows_file": rows_file,
    }
except Exception:
    result = {"ok": False, "error": traceback.format_exc(limit=6)}
result["stdout"] = stdout.getvalue()[-4000:]
with open(os.path.join(job_dir, "result.json"), "w") as f:
    json.dump(result, f)
