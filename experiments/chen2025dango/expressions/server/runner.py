"""tool_4 execute: run model-generated pandas code against the input tables.

stdin:  {"tables": {name: {"columns": [...], "rows": [[...]]}}, "code": "...", "outputs": [names]}
stdout: {"ok": bool, "tables": {name: {"columns": [...], "rows": [[...]]}}, "error": str|None}
"""
import json
import math
import sys
import traceback

import numpy as np
import pandas as pd

MAX_ROWS = 2000


def to_frame(t):
    df = pd.DataFrame(t["rows"], columns=t["columns"])
    for c in df.columns:
        if df[c].dtype == object:
            conv = pd.to_numeric(df[c], errors="coerce")
            if conv.notna().sum() == df[c].notna().sum() and df[c].notna().any():
                df[c] = conv
    return df


def cell(v):
    if v is None:
        return None
    if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
        return None
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, (np.floating,)):
        f = float(v)
        return None if math.isnan(f) or math.isinf(f) else f
    if isinstance(v, (np.bool_, bool)):
        return bool(v)
    if isinstance(v, (int, float, str)):
        return v
    try:
        if pd.isna(v):
            return None
    except (TypeError, ValueError):
        pass
    return str(v)


def from_frame(df):
    if isinstance(df, pd.Series):
        df = df.to_frame()
    # keep meaningful indexes (e.g. from groupby/pivot), drop positional ones
    if isinstance(df.index, pd.MultiIndex) or df.index.name is not None:
        df = df.reset_index()
    if isinstance(df.columns, pd.MultiIndex):
        df.columns = ["_".join(str(x) for x in c if str(x)) for c in df.columns]
    rows = [[cell(v) for v in r] for r in df.head(MAX_ROWS).itertuples(index=False, name=None)]
    return {"columns": [str(c) for c in df.columns], "rows": rows, "totalRows": int(len(df))}


def main():
    req = json.load(sys.stdin)
    tables = {name: to_frame(t) for name, t in req["tables"].items()}
    inputs = set(tables)
    scope = {"pd": pd, "np": np, "tables": tables}
    error = None
    try:
        exec(compile(req["code"], "<python_code>", "exec"), scope)
    except Exception:
        error = traceback.format_exc(limit=3)
    out = {}
    wanted = req.get("outputs") or [k for k in tables if k not in inputs]
    for name in wanted:
        df = tables.get(name, scope.get(name))
        if isinstance(df, (pd.DataFrame, pd.Series)):
            out[name] = from_frame(df)
    json.dump({"ok": error is None, "tables": out, "error": error}, sys.stdout)


if __name__ == "__main__":
    main()
