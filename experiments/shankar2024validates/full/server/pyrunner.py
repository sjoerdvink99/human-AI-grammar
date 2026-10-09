"""tool_2 execute: run one candidate assertion against many pipeline outputs.

stdin:  {"code": "<python source defining assertion(output, inputs)>", "items": [{"id", "inputs", "output"}]}
stdout: {"error": null | "<compile error>", "results": [{"id", "pass": bool | null, "error": str | null}]}
"""
import ast
import contextlib
import io
import json
import sys


def main():
    req = json.load(sys.stdin)
    code = req["code"]
    items = req["items"]
    try:
        tree = ast.parse(code)
        if not any(isinstance(n, ast.FunctionDef) and n.name == "assertion" for n in tree.body):
            raise ValueError("no top-level function named 'assertion'")
        ns = {"__name__": "assertion_module"}
        with contextlib.redirect_stdout(io.StringIO()):
            exec(compile(tree, "<assertion>", "exec"), ns)
        fn = ns["assertion"]
    except Exception as e:  # noqa: BLE001
        json.dump({"error": f"{type(e).__name__}: {e}", "results": []}, sys.stdout)
        return
    results = []
    for it in items:
        try:
            with contextlib.redirect_stdout(io.StringIO()):
                value = fn(it.get("output", ""), it.get("inputs", {}) or {})
            results.append({"id": it["id"], "pass": bool(value), "error": None})
        except Exception as e:  # noqa: BLE001
            results.append({"id": it["id"], "pass": None, "error": f"{type(e).__name__}: {e}"[:300]})
    json.dump({"error": None, "results": results}, sys.stdout)


if __name__ == "__main__":
    main()
