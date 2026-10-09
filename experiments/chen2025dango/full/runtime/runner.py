"""tool_4 execute: run python_code_1 on copies of tables_1.

Usage: python3 runner.py <job.json>
job.json = {"code": "...", "tables": [{"name", "columns", "rows"}]}
Prints one JSON object: {"ok", "error", "stdout", "tables": [...]}  (tables = result_tables_1)
"""
import ast
import contextlib
import io
import json
import os
import sys
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wrangle  # noqa: E402

FORBIDDEN_NAMES = {"open", "exec", "eval", "compile", "__import__", "globals", "locals", "getattr", "setattr",
                   "delattr", "vars", "input", "breakpoint", "exit", "quit", "help", "memoryview", "dir"}
MAX_ROWS = 2000


def vet(code):
    """Reject code that does anything beyond calling the wrangle functions."""
    tree = ast.parse(code)
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for a in node.names:
                if a.name != "wrangle":
                    raise ValueError("import of %r is not allowed (only wrangle)" % a.name)
        elif isinstance(node, ast.ImportFrom):
            if node.module != "wrangle":
                raise ValueError("import from %r is not allowed (only wrangle)" % node.module)
        elif isinstance(node, ast.Name) and node.id in FORBIDDEN_NAMES:
            raise ValueError("use of %r is not allowed" % node.id)
        elif isinstance(node, ast.Attribute) and node.attr.startswith("_"):
            raise ValueError("access to %r is not allowed" % node.attr)
        elif isinstance(node, (ast.While, ast.AsyncFunctionDef, ast.ClassDef, ast.Global, ast.Nonlocal)):
            raise ValueError("%s statements are not allowed" % type(node).__name__)
    return tree


def clean(v):
    if isinstance(v, float) and (v != v or v in (float("inf"), float("-inf"))):
        return None
    return v


def main():
    with open(sys.argv[1]) as f:
        job = json.load(f)
    for t in job["tables"]:
        wrangle._INPUTS[t["name"]] = {"columns": t["columns"], "rows": t["rows"]}
    out = io.StringIO()
    result = {"ok": True, "error": None, "stdout": ""}
    try:
        tree = vet(job["code"])
        import builtins
        env = {"__name__": "__main__", "__builtins__": {k: getattr(builtins, k)
                                                        for k in ("print", "len", "range", "list", "dict", "str", "int", "float",
                                                                  "bool", "round", "abs", "min", "max", "sum", "sorted",
                                                                  "enumerate", "zip", "isinstance", "Exception", "ValueError",
                                                                  "__import__")}}
        with contextlib.redirect_stdout(out):
            exec(compile(tree, "<python_code>", "exec"), env)
    except Exception as e:  # report, but still return what was produced so far
        tb = traceback.extract_tb(e.__traceback__)
        line = next((fr.lineno for fr in reversed(tb) if fr.filename == "<python_code>"), None)
        result["ok"] = False
        result["error"] = ("line %s: " % line if line else "") + "%s: %s" % (type(e).__name__, e)
    result["stdout"] = out.getvalue()[-4000:]
    # unsaved intermediate tables still get a name so they appear in the lineage
    for t in wrangle._REGISTRY:
        if t.name is None:
            wrangle._assign_name(t, "%s_result" % t.op)
    result["tables"] = [{
        "id": t.id, "name": t.name, "version": t.version, "op": t.op, "detail": t.detail,
        "parents": t.parents, "columns": t.columns,
        "rows": [[clean(v) for v in r] for r in t.rows[:MAX_ROWS]],
        "total_rows": len(t.rows),
    } for t in wrangle._REGISTRY]
    sys.stdout.write(json.dumps(result, default=str))


if __name__ == "__main__":
    main()
