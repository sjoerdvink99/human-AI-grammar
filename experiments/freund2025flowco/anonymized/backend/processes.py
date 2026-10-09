"""The nine processes of design.json. Each function is named after the step it implements;
comments give the grammar step, e.g. `P2 [model generate]~ -> r3*, r4*`.

Every model prompt is built only from the representations in the state preceding that step.
"""
from __future__ import annotations

import copy
import re
import time
import uuid

import runner
from llm import ModelError, call_json
from state import Project

# ---------------------------------------------------------------------------- shared helpers

CODE_CONTRACT = """Step code contract (Python 3):
- Define exactly one top-level function `def run(inputs, df):`.
- `df` is a fresh copy of the uploaded dataset as a pandas DataFrame.
- `inputs` is a dict mapping each upstream step id (the step's parents in the graph) to that step's return value.
- Return a pandas DataFrame, a number, a dict/list, or None.
- `pd` (pandas), `np` (numpy) and `plt` (matplotlib.pyplot) are already imported; you may import other standard modules.
- To produce a chart, draw it with plt (start with `fig, ax = plt.subplots()`), give it a title and axis labels,
  and leave the figure open: it is captured automatically. Never call plt.show() or savefig.
- No file, network or user input access. Keep it deterministic."""


def node_ids(graph: dict) -> list[str]:
    return [n["id"] for n in graph["nodes"]]


def parents_of(graph: dict, nid: str) -> list[str]:
    return [e["source"] for e in graph["edges"] if e["target"] == nid]


def describe_graph(graph: dict, fields=("spec", "code")) -> str:
    """Text rendering of r2 (+ the per-node r3 spec / r4 stub / r5 code selected by `fields`)."""
    try:
        order = runner.topo_order(graph)
    except runner.GraphError:
        order = graph["nodes"]
    out = []
    for n in order:
        ps = parents_of(graph, n["id"])
        out.append(f"### step `{n['id']}` — {n.get('label', '')}")
        out.append(f"upstream: {', '.join(ps) if ps else '(none: reads the dataset)'}")
        if "spec" in fields:
            out.append(f"specification: {n.get('spec') or '(none yet)'}")
        if "stub" in fields and n.get("stub"):
            out.append(f"interface stub:\n```python\n{n['stub']}\n```")
        if "code" in fields:
            out.append(f"code:\n```python\n{n.get('code') or '# (none yet)'}\n```")
        out.append("")
    return "\n".join(out)


def describe_run(run: dict | None) -> str:
    """Text rendering of r6 (the run record)."""
    if not run:
        return "(the pipeline has not been run)"
    if run.get("fatal"):
        return f"run failed: {run['fatal']}"
    lines = []
    for r in run["nodes"]:
        line = f"- `{r['node']}` ({r['label']}): {r['status']}"
        o = r.get("output") or {}
        if o.get("kind") == "table":
            line += f"; table {o['shape'][0]}x{o['shape'][1]} columns={o['columns']}; first rows={o['rows'][:3]}"
        elif o.get("kind") in ("value", "object"):
            line += f"; value={str(o['value'])[:500]}"
        if r.get("charts"):
            line += f"; {len(r['charts'])} chart(s)"
        if r.get("error"):
            line += f"; error={r['error'][-400:]}"
        lines.append(line)
    return "\n".join(lines)


def check_code(code: str, fn: str) -> str:
    if not isinstance(code, str) or not code.strip():
        raise ValueError("empty code")
    code = re.sub(r"^```(?:python)?\s*|```\s*$", "", code.strip())
    compile(code, "<generated>", "exec")
    if not re.search(rf"^def {fn}\(", code, re.M):
        raise ValueError(f"code must define top-level `def {fn}(...)`")
    return code


def slug(text: str, taken: set[str]) -> str:
    base = re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")[:24] or "step"
    if base[0].isdigit():
        base = "s_" + base
    s, i = base, 2
    while s in taken:
        s, i = f"{base}_{i}", i + 1
    return s


def place_new_nodes(graph: dict, old: dict | None) -> None:
    """Keep positions of existing nodes; put new ones below their parents (layout only)."""
    pos = {n["id"]: (n.get("x"), n.get("y")) for n in (old or {"nodes": []})["nodes"]}
    for i, n in enumerate(graph["nodes"]):
        if n["id"] in pos and pos[n["id"]][0] is not None:
            n["x"], n["y"] = pos[n["id"]]
        elif n.get("x") is None:
            ps = [m for m in graph["nodes"] if m["id"] in parents_of(graph, n["id"]) and m.get("x") is not None]
            if ps:
                n["x"] = sum(m["x"] for m in ps) / len(ps) + 40 * (i % 3)
                n["y"] = max(m["y"] for m in ps) + 110
            else:
                n["x"], n["y"] = 60 + 190 * (i % 4), 60 + 110 * (i // 4)


def validate_full_pipeline(data: dict, require_code=True) -> dict:
    """Validate a model-returned graph {nodes:[{id,label,spec,code}], edges:[...]}: DAG + compiling code."""
    nodes = data["nodes"]
    ids = [n["id"] for n in nodes]
    if len(set(ids)) != len(ids) or not ids:
        raise ValueError("node ids must be unique and non-empty")
    for n in nodes:
        if not re.fullmatch(r"[a-z_][a-z0-9_]*", n["id"]):
            raise ValueError(f"bad node id {n['id']!r}")
        n["label"] = str(n.get("label") or n["id"])
        n["spec"] = str(n.get("spec") or "")
        if require_code:
            n["code"] = check_code(n.get("code", ""), "run")
    edges = [{"source": e["source"], "target": e["target"]} for e in data.get("edges", [])]
    g = {"nodes": nodes, "edges": edges}
    runner.topo_order(g)  # raises on unknown ids / cycles
    return g


def run_and_record(p: Project, cause: str) -> dict:
    """[tool_1 execute] -> r6 + r7*; keeps every run so earlier rounds stay available."""
    res = runner.run_pipeline(p)
    res["version"] = p.versions[-1]["version"] if p.versions else 0
    res["cause"] = cause
    res["time"] = time.time()
    p.run_result = res
    p.run_history.append(res)
    return res


# ---------------------------------------------------------------------------- P1 compose

def p1_compose(p: Project, graph: dict) -> dict:
    """P1 [human compose]: r1 -> r1 + r2. The graph comes from the editor; we only validate it."""
    for n in graph["nodes"]:
        n.setdefault("label", n["id"])
        n.setdefault("spec", "")
    runner.topo_order(graph)
    return p.commit(graph, "P1 human compose (r2_1)")


# ---------------------------------------------------------------------------- P2 generate

def p2_generate_specs(p: Project) -> dict:
    """P2 [model generate]~: r1 + r2 -> r3* (step specs) + r4* (interface stubs)."""
    g = copy.deepcopy(p.graph)
    ids = node_ids(g)
    if not ids:
        raise runner.GraphError("compose at least one step first")
    system = (
        "You are a data-analysis planner. The user sketched an analysis pipeline as a directed graph of steps "
        "over a tabular dataset. For every step, write a precise natural-language specification of what it computes "
        "(which columns, which operations, what it returns, and whether it draws a chart) and a Python interface stub."
    )
    prompt = f"""DATASET (r1):
{p.dataset_summary()}

PIPELINE GRAPH (r2) — step labels are the user's intent; existing notes may be empty:
{describe_graph(g, fields=("spec",))}

{CODE_CONTRACT}

Return JSON: {{"steps": [{{"id": "<step id>", "spec": "<2-4 sentence specification>",
"stub": "def run(inputs, df):\\n    \\"\\"\\"<docstring: inputs used, return value type and columns>\\"\\"\\"\\n    ..."}}]}}
Include every step id exactly once: {ids}. Respect the user's existing notes when present."""

    def validate(d):
        steps = {s["id"]: s for s in d["steps"]}
        if set(steps) != set(ids):
            raise ValueError(f"steps must be exactly {ids}")
        for s in steps.values():
            if not str(s.get("spec", "")).strip():
                raise ValueError(f"empty spec for {s['id']}")
            s["stub"] = check_code(str(s.get("stub", "")), "run")
        return steps

    steps = call_json(system, prompt, validate)
    for n in g["nodes"]:
        n["spec"], n["stub"] = steps[n["id"]]["spec"], steps[n["id"]]["stub"]
    return p.commit(g, "P2 model generate (r3_1, r4_1)")


def p2_generate_code(p: Project) -> dict:
    """P2 [model generate]~: r1 + r2 + r3* + r4* -> r5* (step code)."""
    g = copy.deepcopy(p.graph)
    ids = node_ids(g)
    system = "You are an expert pandas/matplotlib programmer implementing one function per pipeline step."
    prompt = f"""DATASET (r1):
{p.dataset_summary()}

PIPELINE (r2 graph with r3 specifications and r4 stubs):
{describe_graph(g, fields=("spec", "stub"))}

{CODE_CONTRACT}

Implement every step so that it follows its specification and stub, consuming upstream values from `inputs[<parent id>]`.
Return JSON: {{"steps": [{{"id": "<step id>", "code": "<full python source>"}}]}} with every id exactly once: {ids}."""

    def validate(d):
        steps = {s["id"]: check_code(s["code"], "run") for s in d["steps"]}
        if set(steps) != set(ids):
            raise ValueError(f"steps must be exactly {ids}")
        return steps

    code = call_json(system, prompt, validate)
    for n in g["nodes"]:
        n["code"] = code[n["id"]]
    return p.commit(g, "P2 model generate (r5_1)")


def p2_execute(p: Project) -> dict:
    """P2 [tool_1 execute]: r5* -> r6 + r7*."""
    return run_and_record(p, "P2 tool_1 execute (r6_1, r7_1)")


# ---------------------------------------------------------------------------- P3 auto-debug

def p3_debug(p: Project) -> dict:
    """P3: [tool_1 execute] -> r8; [tool_1 select] -> r9; [model modify]~ -> r9_2; [tool_1 execute] -> r10."""
    first = run_and_record(p, "P3 tool_1 execute (r8_1)")
    if first.get("fatal"):
        raise runner.GraphError(first["fatal"])
    errors = first["errors"]
    round_ = {"id": uuid.uuid4().hex[:6], "time": time.time()}
    if not errors:
        round_.update(status="no_errors")
        p.debug_log.append(round_)
        return round_
    # [tool_1 select]: the first failing step in execution order -> r9 (its code) with r8 (its error)
    bad = errors[0]
    g = copy.deepcopy(p.graph)
    node = next(n for n in g["nodes"] if n["id"] == bad["node"])
    r8, r9 = bad["error"], node.get("code", "")
    specs = "\n".join(f"- `{n['id']}` ({n.get('label','')}): {n.get('spec','')}" for n in g["nodes"])
    system = "You fix a single failing Python pipeline step with the smallest change that makes it correct."
    prompt = f"""STEP SPECIFICATIONS (r3*):
{specs}

FAILING STEP `{node['id']}` CODE (r9):
```python
{r9}
```

ERROR (r8):
{r8}

{CODE_CONTRACT}

Return JSON: {{"code": "<fixed full python source for step {node['id']}>", "explanation": "<one sentence>"}}"""
    fixed = call_json(system, prompt, lambda d: {"code": check_code(d["code"], "run"), "explanation": str(d.get("explanation", ""))})
    node["code"] = fixed["code"]
    p.commit(g, f"P3 model modify (r9_2: {node['id']})")
    r10 = run_and_record(p, "P3 tool_1 execute (r10_1)")
    rec = next((r for r in r10.get("nodes", []) if r["node"] == node["id"]), None)
    round_.update(
        status="fixed" if rec and rec["status"] == "ok" else "still_failing",
        node=node["id"], error=r8, code_before=r9, code_after=fixed["code"],
        explanation=fixed["explanation"], result=rec, remaining_errors=len(r10.get("errors", [])),
    )
    p.debug_log.append(round_)
    return round_


# ---------------------------------------------------------------------------- P4 ask

def p4_ask(p: Project, question: str) -> dict:
    """P4: r11 -> [model generate]~ r12 -> [tool_1 execute] r13 + r14* -> [model generate]~ r15."""
    question = question.strip()
    if not question:
        raise ValueError("ask a question first")
    if not p.run_result:
        raise runner.GraphError("run the pipeline first")
    g = p.graph
    system = "You write short pandas analysis code that answers a question about an analysis pipeline's results."
    prompt = f"""PIPELINE GRAPH (r2):
{describe_graph(g, fields=("spec",))}

RUN RESULTS (r6):
{describe_run(p.run_result)}

QUESTION (r11): {question}

Write Python that answers the question. Available variables: `outputs` (dict: step id -> that step's return value),
`df` (the original dataset DataFrame), `pd`, `np`, `plt`. Assign the answer data to a variable named `result`
(a DataFrame, number, or dict). Optionally draw ONE chart with plt if it helps; leave it open (no show/savefig).
Return JSON: {{"code": "<python source>"}}"""

    def validate(d):
        code = re.sub(r"^```(?:python)?\s*|```\s*$", "", d["code"].strip())
        compile(code, "<query>", "exec")
        if "result" not in code:
            raise ValueError("code must assign `result`")
        return code

    r12 = call_json(system, prompt, validate)
    exe = runner.run_query(p, r12)
    r13 = {k: exe.get(k) for k in ("status", "result", "stdout", "error")}
    r14 = exe.get("charts", [])
    system2 = "You explain analysis results to a data analyst in plain language, concisely and accurately."
    prompt2 = f"""QUESTION (r11): {question}

EXECUTION OUTPUT (r13): {str(r13)[:6000]}

{'Charts produced (r14) are attached as image files.' if r14 else 'No chart was produced.'}

Answer the question in 2-5 sentences based only on these results. If execution failed, say what went wrong.
Return JSON: {{"answer": "<text>"}}"""
    r15 = call_json(system2, prompt2, lambda d: str(d["answer"]), image_paths=exe.get("chart_paths") or None)
    item = {"id": uuid.uuid4().hex[:6], "question": question, "code": r12, "execution": r13, "charts": r14, "answer": r15}
    p.asks.append(item)
    return item


# ---------------------------------------------------------------------------- P5 language edit

OPS_DOC = """Allowed operations (r17), applied in order:
- {"op": "add_node", "id": "<new snake_case id>", "label": "<short label>", "spec": "<what it computes>"}
- {"op": "remove_node", "id": "<id>"}
- {"op": "add_edge", "source": "<id>", "target": "<id>"}
- {"op": "remove_edge", "source": "<id>", "target": "<id>"}
- {"op": "rename_node", "id": "<id>", "label": "<new label>"}
- {"op": "update_spec", "id": "<id>", "spec": "<new specification>"}"""

OP_FIELDS = {
    "add_node": ("id", "label", "spec"),
    "remove_node": ("id",),
    "add_edge": ("source", "target"),
    "remove_edge": ("source", "target"),
    "rename_node": ("id", "label"),
    "update_spec": ("id", "spec"),
}


def p5_generate_ops(p: Project, request: str) -> list[dict]:
    """P5 [model generate]~: r2 + r3* + r5* + r16 -> r17* (graph edit operations)."""
    system = "You translate a user's change request for a data-analysis pipeline graph into explicit edit operations."
    prompt = f"""CURRENT PIPELINE (r2 with r3 specifications and r5 code):
{describe_graph(p.graph)}

CHANGE REQUEST (r16): {request}

{OPS_DOC}

Return JSON: {{"ops": [ ... ]}}. Use the fewest operations that fulfil the request. New steps need edges to connect them."""

    def validate(d):
        ops = []
        for o in d["ops"]:
            if o.get("op") not in OP_FIELDS:
                raise ValueError(f"unknown op {o.get('op')}")
            ops.append({"op": o["op"], **{f: str(o[f]) for f in OP_FIELDS[o["op"]]}})
        return ops

    return call_json(system, prompt, validate)


def p5_apply_ops(graph: dict, ops: list[dict]) -> tuple[dict, list[str]]:
    """P5 [tool_2 execute]: r2 + r17* -> r2_2. Deterministic graph patcher; returns the new graph and a log."""
    g = copy.deepcopy(graph)
    log = []
    ids = lambda: {n["id"] for n in g["nodes"]}  # noqa: E731
    for o in ops:
        k = o["op"]
        if k == "add_node":
            nid = o["id"] if re.fullmatch(r"[a-z_][a-z0-9_]*", o["id"]) and o["id"] not in ids() else slug(o["label"], ids())
            g["nodes"].append({"id": nid, "label": o["label"], "spec": o["spec"], "code": "", "x": None, "y": None})
            log.append(f"added step {nid}")
        elif k == "remove_node" and o["id"] in ids():
            g["nodes"] = [n for n in g["nodes"] if n["id"] != o["id"]]
            g["edges"] = [e for e in g["edges"] if o["id"] not in (e["source"], e["target"])]
            log.append(f"removed step {o['id']}")
        elif k == "add_edge" and {o["source"], o["target"]} <= ids():
            if not any(e["source"] == o["source"] and e["target"] == o["target"] for e in g["edges"]):
                g["edges"].append({"source": o["source"], "target": o["target"]})
                try:
                    runner.topo_order(g)
                    log.append(f"connected {o['source']} → {o['target']}")
                except runner.GraphError:
                    g["edges"].pop()
                    log.append(f"skipped edge {o['source']} → {o['target']} (would create a cycle)")
        elif k == "remove_edge":
            before = len(g["edges"])
            g["edges"] = [e for e in g["edges"] if not (e["source"] == o["source"] and e["target"] == o["target"])]
            log.append(f"disconnected {o['source']} → {o['target']}" if len(g["edges"]) < before else f"no edge {o['source']} → {o['target']}")
        elif k in ("rename_node", "update_spec") and o["id"] in ids():
            n = next(n for n in g["nodes"] if n["id"] == o["id"])
            field = "label" if k == "rename_node" else "spec"
            n[field] = o[field]
            n["_touched"] = True
            log.append(f"{'renamed' if k == 'rename_node' else 'respecified'} {o['id']}")
        else:
            log.append(f"skipped invalid op {o}")
    place_new_nodes(g, graph)
    return g, log


def p5_update_specs(p: Project, graph: dict) -> dict:
    """P5 [model modify]~: r2_2 + r3_1* + r5_1* -> r3_2* (specifications consistent with the edited graph)."""
    ids = node_ids(graph)
    system = "You keep the step specifications of a data-analysis pipeline consistent after its graph was edited."
    prompt = f"""EDITED PIPELINE (r2_2, with current r3 specifications and r5 code; new steps have no code yet):
{describe_graph(graph)}

Rewrite specifications only where needed so that each step's specification matches its position in the graph
(its upstream inputs) and the steps downstream of edits remain coherent. Keep unaffected specifications verbatim.
Return JSON: {{"specs": {{"<step id>": "<specification>"}}}} covering every id: {ids}."""

    def validate(d):
        specs = d["specs"]
        if set(specs) != set(ids):
            raise ValueError(f"specs must cover exactly {ids}")
        return {k: str(v) for k, v in specs.items()}

    specs = call_json(system, prompt, validate)
    for n in graph["nodes"]:
        n["spec"] = specs[n["id"]]
    return graph


def p5_update_code(p: Project, graph: dict, changed_hint: list[str]) -> dict:
    """[model modify]~: r2 + r3* + r5* -> r5_new* (only steps that need new code are rewritten)."""
    ids = node_ids(graph)
    system = "You update the Python code of pipeline steps so each one implements its current specification."
    prompt = f"""PIPELINE (graph, specifications, current code):
{describe_graph(graph)}

{CODE_CONTRACT}

Steps with no code, or whose specification/graph inputs changed, must be (re)written. Likely affected: {changed_hint or 'unknown'}.
Return JSON: {{"steps": [{{"id": "<id>", "code": "<full python source>"}}]}} listing ONLY the steps whose code you change.
Valid ids: {ids}."""

    def validate(d):
        out = {}
        for s in d["steps"]:
            if s["id"] not in ids:
                raise ValueError(f"unknown id {s['id']}")
            out[s["id"]] = check_code(s["code"], "run")
        missing = [n["id"] for n in graph["nodes"] if not n.get("code") and n["id"] not in out]
        if missing:
            raise ValueError(f"steps without code must be written: {missing}")
        return out

    code = call_json(system, prompt, validate)
    for n in graph["nodes"]:
        if n["id"] in code:
            n["code"] = code[n["id"]]
        n.pop("_touched", None)
    return graph


def p5_language_edit(p: Project, request: str) -> dict:
    """P5 full flow: r16 -> r17* -> r2_2 -> r3_2* -> r5_2* -> r6_2 + r7_2*."""
    request = request.strip()
    if not request:
        raise ValueError("describe the change first")
    old = p.graph
    ops = p5_generate_ops(p, request)
    g, log = p5_apply_ops(old, ops)
    p.commit(g, "P5 tool_2 execute (r2_2)")
    g = p5_update_specs(p, copy.deepcopy(g))
    p.commit(g, "P5 model modify (r3_2)")
    old_specs = {n["id"]: (n.get("spec"), tuple(parents_of(old, n["id"]))) for n in old["nodes"]}
    changed = [n["id"] for n in g["nodes"] if old_specs.get(n["id"]) != (n.get("spec"), tuple(parents_of(g, n["id"])))]
    g = p5_update_code(p, copy.deepcopy(g), changed)
    p.commit(g, "P5 model modify (r5_2)")
    run = run_and_record(p, "P5 tool_1 execute (r6_2, r7_2)")
    return {"request": request, "ops": ops, "log": log, "run": run}


# ---------------------------------------------------------------------------- P6 direct edit

def p6_save_direct_edit(p: Project, graph: dict) -> dict:
    """P6 [human modify]: r2_2 + r3_2* -> r2_3 + r3_3* (edits made in the graph editor and spec fields)."""
    runner.topo_order(graph)
    return p.commit(graph, "P6 human modify (r2_3, r3_3)")


def p6_sync(p: Project) -> dict:
    """P6 [model modify]~: r2_3 + r3_3* + r5_2* -> r2_4 + r5_3*, then [tool_1 execute] -> r6_3 + r7_3*."""
    g = copy.deepcopy(p.graph)
    prev = next((v["graph"] for v in reversed(p.versions) if not v["cause"].startswith("P6 human modify")), None)
    changed = []
    if prev:
        pm = {n["id"]: n for n in prev["nodes"]}
        for n in g["nodes"]:
            o = pm.get(n["id"])
            if not o or o.get("spec") != n.get("spec") or o.get("label") != n.get("label") or parents_of(prev, n["id"]) != parents_of(g, n["id"]):
                changed.append(n["id"])
    else:
        changed = node_ids(g)
    system = (
        "The user directly edited a data-analysis pipeline graph and its step specifications. "
        "Update the graph labels and the code so that everything is consistent with their edits."
    )
    prompt = f"""EDITED PIPELINE (r2_3 graph, r3_3 specifications, r5_2 code). Steps the user changed: {changed}
{describe_graph(g)}

{CODE_CONTRACT}

Rules: the user's specifications and edges are authoritative — do not change specifications or edges.
You may refine a step's short label so it matches its specification. Rewrite code for changed steps and for any
downstream steps whose inputs changed; keep other code verbatim.
Return JSON: {{"nodes": [{{"id": "<id>", "label": "<label>", "code": "<full python source>"}}]}} for every step."""

    ids = node_ids(g)

    def validate(d):
        out = {n["id"]: {"label": str(n.get("label") or n["id"]), "code": check_code(n["code"], "run")} for n in d["nodes"]}
        if set(out) != set(ids):
            raise ValueError(f"nodes must be exactly {ids}")
        return out

    res = call_json(system, prompt, validate)
    for n in g["nodes"]:
        n["label"], n["code"] = res[n["id"]]["label"], res[n["id"]]["code"]
    p.commit(g, "P6 model modify (r2_4, r5_3)")
    run = run_and_record(p, "P6 tool_1 execute (r6_3, r7_3)")
    return {"changed": changed, "run": run}


# ---------------------------------------------------------------------------- P7 tests

def p7_expand(p: Project, expectations: list[str]) -> list[dict]:
    """P7 [model expand]~: r2 + r3* + r5* + r18_1* -> r18_2* (precise, checkable expectations)."""
    expectations = [e.strip() for e in expectations if e.strip()]
    if not expectations:
        raise ValueError("write at least one expectation")
    system = "You turn informal expectations about an analysis pipeline into precise, checkable statements."
    prompt = f"""PIPELINE (r2 graph, r3 specifications, r5 code):
{describe_graph(p.graph)}

USER EXPECTATIONS (r18_1):
{chr(10).join(f'{i+1}. {e}' for i, e in enumerate(expectations))}

For each expectation, write one expanded version that names the step(s) and output fields it concerns and states an
exact checkable condition (thresholds, column names, types). Keep the user's meaning; do not add new expectations.
Return JSON: {{"expanded": ["<expanded expectation 1>", ...]}} with exactly {len(expectations)} items, in order."""

    def validate(d):
        ex = [str(x) for x in d["expanded"]]
        if len(ex) != len(expectations):
            raise ValueError(f"need exactly {len(expectations)} items")
        return ex

    expanded = call_json(system, prompt, validate)
    p.tests = [{"id": f"t{i+1}", "text": t, "expanded": e, "code": ""} for i, (t, e) in enumerate(zip(expectations, expanded))]
    return p.tests


def p7_translate(p: Project, expanded: list[str] | None = None) -> list[dict]:
    """P7 [model translate]~: r18_2* -> r19* (one test function per expectation)."""
    if expanded is not None:  # the user may review/edit expanded expectations before translation
        for t, e in zip(p.tests, expanded):
            t["expanded"] = e
    ids = [t["id"] for t in p.tests]
    system = "You translate precise expectations about pipeline outputs into Python test functions."
    prompt = f"""PIPELINE (r2 graph, r3 specifications, r5 code):
{describe_graph(p.graph)}

EXPECTATIONS (r18_2):
{chr(10).join(f"{t['id']}: {t['expanded']}" for t in p.tests)}

Write for each expectation a function `def test(outputs, df):` where `outputs` maps step id -> the step's return value
and `df` is the original dataset. Use `assert <condition>, "<helpful message with the actual value>"`.
pd, np are available. Return JSON: {{"tests": [{{"id": "<t id>", "code": "<python source>"}}]}} for ids {ids}."""

    def validate(d):
        out = {t["id"]: check_code(t["code"], "test") for t in d["tests"]}
        if set(out) != set(ids):
            raise ValueError(f"tests must be exactly {ids}")
        return out

    code = call_json(system, prompt, validate)
    for t in p.tests:
        t["code"] = code[t["id"]]
    return p.tests


def p7_execute_tests(p: Project, cause: str) -> dict:
    """P7 [tool_1 execute]: r19* + latest outputs -> r20 (evaluation record)."""
    if not p.tests or not all(t["code"] for t in p.tests):
        raise ValueError("translate the expectations into tests first")
    if not p.run_result:
        run_and_record(p, "P7 tool_1 execute (r6)")
    res = runner.run_tests(p, [{"id": t["id"], "code": t["code"]} for t in p.tests])
    rnd = {"id": len(p.test_rounds) + 1, "cause": cause, "version": p.versions[-1]["version"], "results": res.get("tests", []), "fatal": res.get("fatal")}
    p.test_rounds.append(rnd)
    return rnd


REPAIR_STRATEGIES = {
    "patch_code": "Change only step code; keep the graph and specifications unchanged.",
    "revise_specs": "Revise the specifications of the responsible steps and rewrite their code accordingly; keep the graph structure.",
    "restructure_steps": "You may add, remove or reconnect steps, and rewrite specifications and code, to satisfy the tests.",
}


def p7_repair(p: Project, strategy: str) -> dict:
    """P7 [model modify]~: r2_4 + r3_3* + r5_3* + r19* + r20 + r21 -> r2_5 + r3_4* + r5_4*,
    then [tool_1 execute] -> r6_4 + r7_4*, then [tool_1 execute] -> r20_2."""
    if strategy not in REPAIR_STRATEGIES:  # r21 is categorical: enforce the fixed set
        raise ValueError(f"strategy must be one of {list(REPAIR_STRATEGIES)}")
    if not p.test_rounds:
        raise ValueError("run the tests first")
    last = p.test_rounds[-1]
    old = p.graph
    system = "You repair a data-analysis pipeline so that it satisfies the user's tests."
    prompt = f"""PIPELINE (r2 graph, r3 specifications, r5 code):
{describe_graph(old)}

TESTS (r19):
{chr(10).join(f"{t['id']}:```python{chr(10)}{t['code']}{chr(10)}```" for t in p.tests)}

TEST RESULTS (r20): {last['results']}

REPAIR STRATEGY (r21 = {strategy}): {REPAIR_STRATEGIES[strategy]}
Never modify the tests. {CODE_CONTRACT}

Return the complete pipeline as JSON:
{{"nodes": [{{"id": "<snake_case id>", "label": "<label>", "spec": "<specification>", "code": "<full python source>"}}],
 "edges": [{{"source": "<id>", "target": "<id>"}}]}}"""

    def validate(d):
        g = validate_full_pipeline(d)
        if strategy != "restructure_steps":
            ek = lambda es: sorted((e["source"], e["target"]) for e in es)  # noqa: E731
            if sorted(node_ids(g)) != sorted(node_ids(old)) or ek(g["edges"]) != ek(old["edges"]):
                raise ValueError("this strategy must keep the graph structure unchanged")
        if strategy == "patch_code":
            om = {n["id"]: n for n in old["nodes"]}
            for n in g["nodes"]:
                n["spec"], n["label"] = om[n["id"]].get("spec", ""), om[n["id"]].get("label", n["id"])
        return g

    g = call_json(system, prompt, validate)
    place_new_nodes(g, old)
    p.commit(g, f"P7 model modify [{strategy}] (r2_5, r3_4, r5_4)")
    run = run_and_record(p, "P7 tool_1 execute (r6_4, r7_4)")
    rnd = p7_execute_tests(p, f"P7 tool_1 execute after {strategy} (r20_2)")
    return {"strategy": strategy, "run": run, "tests": rnd}


# ---------------------------------------------------------------------------- P8 probes

def p8_expand(p: Project, concerns: list[str]) -> list[dict]:
    """P8 [model expand]~: r2 + r5* + r22_1* -> r22_2* (concrete robustness probes)."""
    concerns = [c.strip() for c in concerns if c.strip()]
    if not concerns:
        raise ValueError("write at least one concern")
    system = "You turn a user's doubts about an analysis pipeline into concrete robustness probes."
    prompt = f"""PIPELINE (r2 graph and r5 code):
{describe_graph(p.graph, fields=("code",))}

CONCERNS (r22_1):
{chr(10).join(f'{i+1}. {c}' for i, c in enumerate(concerns))}

For each concern, describe one concrete probe: how to perturb or vary the data or assumptions (e.g. drop outliers,
resample, change a threshold, shuffle a column), which outputs to compare to the original run, and what difference
would count as "sensitive". Return JSON: {{"probes": ["<probe 1>", ...]}} with exactly {len(concerns)} items."""

    def validate(d):
        pr = [str(x) for x in d["probes"]]
        if len(pr) != len(concerns):
            raise ValueError(f"need exactly {len(concerns)} items")
        return pr

    expanded = call_json(system, prompt, validate)
    p.probes = [{"id": f"p{i+1}", "text": c, "expanded": e, "code": ""} for i, (c, e) in enumerate(zip(concerns, expanded))]
    return p.probes


def p8_generate_and_run(p: Project, expanded: list[str] | None = None) -> dict:
    """P8 [model generate]~: r2 + r5* + r22_2* -> r23*, then [tool_1 execute] -> r24."""
    if expanded is not None:
        for pr, e in zip(p.probes, expanded):
            pr["expanded"] = e
    ids = [x["id"] for x in p.probes]
    system = "You write Python robustness probes for a data-analysis pipeline."
    prompt = f"""PIPELINE (r2 graph and r5 code):
{describe_graph(p.graph, fields=("code",))}

PROBES (r22_2):
{chr(10).join(f"{x['id']}: {x['expanded']}" for x in p.probes)}

For each probe write `def probe(pipeline, df, outputs):` where
- `pipeline(data)` re-runs the whole pipeline on a DataFrame `data` and returns a dict step id -> output
  (steps that fail are missing from the dict),
- `df` is the original dataset and `outputs` the original run's outputs (step id -> value).
Return a dict {{"verdict": "robust" | "sensitive" | "inconclusive", "message": "<one sentence with numbers>",
"metrics": {{"<name>": <number>}}}}. pd and np are available; keep it fast (at most ~5 pipeline re-runs).
Return JSON: {{"probes": [{{"id": "<p id>", "code": "<python source>"}}]}} for ids {ids}."""

    def validate(d):
        out = {x["id"]: check_code(x["code"], "probe") for x in d["probes"]}
        if set(out) != set(ids):
            raise ValueError(f"probes must be exactly {ids}")
        return out

    code = call_json(system, prompt, validate)
    for x in p.probes:
        x["code"] = code[x["id"]]
    if not p.run_result:
        run_and_record(p, "P8 tool_1 execute (r6)")
    res = runner.run_probes(p, [{"id": x["id"], "code": x["code"]} for x in p.probes])
    rows = res.get("probes", [])
    for r in rows:  # enforce the categorical verdict set
        if r["verdict"] not in ("robust", "sensitive", "inconclusive", "error"):
            r["verdict"] = "inconclusive"
    rnd = {"id": len(p.probe_rounds) + 1, "version": p.versions[-1]["version"], "results": rows, "fatal": res.get("fatal")}
    p.probe_rounds.append(rnd)
    return rnd


# ---------------------------------------------------------------------------- P9 chart check

VERDICTS = ("yes", "no", "unclear")


def p9_check_charts(p: Project, question: str) -> dict:
    """P9 [model evaluate]: r7* + r25 -> r26 (categorical verdict). Not generative: a fixed label set."""
    question = question.strip()
    if not question:
        raise ValueError("ask something about the charts")
    paths = runner.chart_paths(p.run_result)[:8]
    if not paths:
        raise ValueError("the latest run produced no charts")
    system = "You inspect chart images and answer a yes/no question about them."
    prompt = f"""QUESTION ABOUT THE CHARTS (r25): {question}

Look at every chart image, then classify the answer as exactly one of {list(VERDICTS)}.
Return JSON: {{"verdict": "yes|no|unclear", "reason": "<one short sentence>"}}"""

    def validate(d):
        v = str(d["verdict"]).lower().strip()
        if v not in VERDICTS:
            raise ValueError(f"verdict must be one of {VERDICTS}")
        return {"verdict": v, "reason": str(d.get("reason", ""))}

    r26 = call_json(system, prompt, validate, image_paths=paths)
    item = {"id": uuid.uuid4().hex[:6], "question": question, "charts": [c["url"] for c in p.run_result["charts"][:8]], **r26}
    p.chart_checks.append(item)
    return item


__all__ = ["ModelError"]
