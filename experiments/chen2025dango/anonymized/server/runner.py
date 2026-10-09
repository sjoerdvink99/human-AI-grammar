"""Deterministic Python runner for tool_2 (evaluate) and tool_4 (execute).

stdin:  {"mode": "evaluate"|"execute", "code": str, "tables": [{"name": str, "csv": str}]}
stdout: JSON result
"""
import io
import json
import sys
import traceback

import numpy as np
import pandas as pd

MAX_ROWS = 200


def frame_to_json(df):
    head = df.head(MAX_ROWS).copy()
    head.columns = [str(c) for c in head.columns]
    records = json.loads(head.to_json(orient="records", date_format="iso", default_handler=str))
    return {"columns": list(head.columns), "rows": records, "rowCount": int(len(df))}


def load_tables(spec):
    return {t["name"]: pd.read_csv(io.StringIO(t["csv"])) for t in spec}


def warnings_for(df):
    w = []
    if len(df) == 0:
        w.append("Result has no rows.")
    for c in df.columns:
        if len(df) and df[c].isna().all():
            w.append(f"Column '{c}' is entirely missing values.")
    if df.columns.duplicated().any():
        w.append("Result has duplicate column names.")
    return w


def evaluate(code, tables):
    errors, warnings, preview = [], [], None
    try:
        compile(code, "<code>", "exec")
    except SyntaxError as e:
        return {"ok": False, "errors": [{"kind": "syntax", "message": f"{e.msg} (line {e.lineno})"}], "warnings": [], "outputPreview": None}
    ns = {"pd": pd, "np": np}
    try:
        exec(compile(code, "<code>", "exec"), ns)
        fn = ns.get("transform")
        if not callable(fn):
            raise NameError("transform(tables) is not defined")
        result = fn(tables)
        if isinstance(result, pd.Series):
            result = result.to_frame()
        if not isinstance(result, pd.DataFrame):
            errors.append({"kind": "type", "message": f"transform returned {type(result).__name__}, expected DataFrame"})
        else:
            warnings = warnings_for(result)
            preview = frame_to_json(result.head(20))
    except Exception as e:  # noqa: BLE001
        tb = traceback.extract_tb(e.__traceback__)
        line = next((f.lineno for f in reversed(tb) if f.filename == "<code>"), None)
        errors.append({"kind": "runtime", "message": f"{type(e).__name__}: {e}", "line": line})
    return {"ok": not errors, "errors": errors, "warnings": warnings, "outputPreview": preview}


def execute(code, tables):
    traced = []

    def trace(name, df, inputs=None, step=None, description=""):
        if isinstance(df, pd.Series):
            df = df.to_frame()
        if not isinstance(df, pd.DataFrame):
            return
        traced.append({"name": str(name), "inputs": [str(i) for i in (inputs or [])], "step": step,
                       "description": str(description or ""), **frame_to_json(df)})

    ns = {"pd": pd, "np": np}
    try:
        exec(compile(code, "<code>", "exec"), ns)
        result = ns["transform_traced"](tables, trace)
        if isinstance(result, pd.Series):
            result = result.to_frame()
        if isinstance(result, pd.DataFrame) and not any(t["name"] == "result" for t in traced):
            prev = traced[-1]["name"] if traced else None
            trace("result", result, [prev] if prev else [], None, "Final result")
        error = None
    except Exception as e:  # noqa: BLE001
        error = f"{type(e).__name__}: {e}"
    sources = [{"name": n, "inputs": [], "step": 0, "description": "Source table", "source": True, **frame_to_json(df)}
               for n, df in tables.items()]
    return {"intermediates": sources + traced, "error": error}


def main():
    req = json.load(sys.stdin)
    try:
        tables = load_tables(req["tables"])
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"fatal": f"Could not read tables: {e}"}))
        return
    out = evaluate(req["code"], tables) if req["mode"] == "evaluate" else execute(req["code"], tables)
    print(json.dumps(out, default=str))


if __name__ == "__main__":
    main()
