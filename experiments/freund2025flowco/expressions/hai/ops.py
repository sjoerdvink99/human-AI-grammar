"""Model operations. One prompt per [model op] in design.json, each built only from the
representations in the state that precedes that step. All calls go through llm.call_model."""
from __future__ import annotations

import ast
import json
from typing import Any

from .graph_tools import EDIT_OPS
from .llm import ModelError, call_model

SYSTEM = ("You are the code-generation engine of a visual data-analysis tool. Analyses are DAGs of nodes; "
          "each node is a Python step. Always answer with strict JSON exactly matching the requested shape.")

NODE_CONTRACT = """Node code contract:
- Python 3, pandas as pd, numpy as np, matplotlib.pyplot as plt are already imported (you may import other stdlib modules).
- Define exactly one entry point: def run(inputs: dict) -> <output type>
- `inputs` maps each parent node id to that parent's output value. The dataset node's output is a pandas DataFrame.
- Do not read files and do not call plt.show(); a node that plots creates figures with plt.figure()/plt.subplots() and the tool saves them.
- Return the node's output value (DataFrame, Series, scalar, dict, ...). Plot-only nodes may return a small dict summarising what was plotted."""


# ---------- helpers ---------------------------------------------------------

def graph_text(graph: dict) -> str:
    lines = ["Nodes:"]
    for n in graph["nodes"]:
        parents = [e["source"] for e in graph["edges"] if e["target"] == n["id"]]
        lines.append(f"- id={n['id']} kind={n.get('kind','step')} label={n['label']!r} "
                     f"description={n.get('description','')!r} inputs={parents}")
    return "\n".join(lines)


def dataset_text(ds: dict) -> str:
    return (f"Dataset file {ds['name']!r}: {ds['n_rows']} rows.\nColumns and dtypes: {json.dumps(ds['dtypes'])}\n"
            f"First rows (CSV):\n{ds['head_csv']}")


def step_ids(graph: dict) -> list[str]:
    return [n["id"] for n in graph["nodes"] if n.get("kind") != "dataset"]


def validate_code(code: str, entry: str) -> str | None:
    try:
        tree = ast.parse(code)
    except SyntaxError as e:
        return f"syntax error: {e}"
    if not any(isinstance(n, ast.FunctionDef) and n.name == entry for n in tree.body):
        return f"code must define a top-level function {entry}()"
    return None


def call_validated(prompt: str, validate, *, images=None, retries: int = 1) -> Any:
    """Generative output handled explicitly: validate, re-ask once with the problem."""
    last_problem = None
    for _ in range(retries + 1):
        p = prompt if not last_problem else (prompt + f"\n\nYour previous answer was invalid: {last_problem}. Fix it.")
        out = call_model(p, images=images, system=SYSTEM)
        last_problem = validate(out)
        if not last_problem:
            return out
    raise ModelError(f"Model output failed validation: {last_problem}")


def _codes_validator(ids: list[str], required: bool = True):
    def v(out):
        if not isinstance(out, dict) or not isinstance(out.get("codes"), dict):
            return 'expected {"codes": {node_id: code}}'
        if required:
            missing = [i for i in ids if i not in out["codes"]]
            if missing:
                return f"missing codes for {missing}"
        for nid, code in out["codes"].items():
            if nid not in ids:
                return f"unknown node id {nid}"
            prob = validate_code(code, "run")
            if prob:
                return f"node {nid}: {prob}"
        return None
    return v


# ---------- P2 ----------------------------------------------------------------

def model_generate_requirements(dataset: dict, graph: dict) -> dict:
    """P2 [model generate]~ : dataset + graph -> node_requirements* + output_types*"""
    ids = step_ids(graph)
    prompt = f"""{dataset_text(dataset)}

Analysis graph composed by the user:
{graph_text(graph)}

For every non-dataset node, write
1. a precise, self-contained requirement (2-4 sentences) stating exactly what the node computes from its inputs,
   naming concrete columns of the dataset, and what figure (if any) it draws;
2. its output type as a Python type annotation, followed by a short comment of the structure,
   e.g. "pd.DataFrame  # columns: region: str, mean_price: float".

Return JSON: {{"requirements": {{node_id: str}}, "output_types": {{node_id: str}}}} covering exactly these ids: {ids}"""

    def v(out):
        if not isinstance(out, dict):
            return "expected an object"
        for key in ("requirements", "output_types"):
            m = [i for i in ids if not isinstance(out.get(key, {}).get(i), str)]
            if m:
                return f"{key} missing for {m}"
        return None

    out = call_validated(prompt, v)
    return {"requirements": {i: out["requirements"][i] for i in ids}, "output_types": {i: out["output_types"][i] for i in ids}}


def model_generate_codes(dataset: dict, graph: dict, requirements: dict, output_types: dict) -> dict:
    """P2 [model generate]~ : dataset + graph + node_requirements* + output_types* -> node_codes*"""
    ids = step_ids(graph)
    specs = "\n".join(f"- {i}: requirement={requirements.get(i,'')!r}; output_type={output_types.get(i,'')!r}" for i in ids)
    prompt = f"""{dataset_text(dataset)}

Graph:
{graph_text(graph)}

Node specifications:
{specs}

{NODE_CONTRACT}

Write the code for every non-dataset node. Return JSON: {{"codes": {{node_id: python_source}}}} for ids {ids}."""
    return call_validated(prompt, _codes_validator(ids))["codes"]


# ---------- P3 ----------------------------------------------------------------

def model_repair_code(requirements: dict, offending: dict, execution_error: str) -> str:
    """P3 [model modify]~ : node_requirements* + offending_code + execution_error -> offending_code_2"""
    reqs = "\n".join(f"- {k}: {v}" for k, v in requirements.items())
    prompt = f"""A node of a data-analysis pipeline failed when executed.

All node requirements (for context):
{reqs}

Failing node: {offending['node']}
Its code:
```python
{offending['code']}
```

Execution error:
{execution_error}

{NODE_CONTRACT}

Fix the code so it satisfies the node's requirement and no longer fails. Return JSON: {{"code": python_source}}"""

    def v(out):
        if not isinstance(out, dict) or not isinstance(out.get("code"), str):
            return 'expected {"code": str}'
        return validate_code(out["code"], "run")

    return call_validated(prompt, v)["code"]


# ---------- P4 ----------------------------------------------------------------

def model_generate_exploration(graph: dict, node_values: dict, question: str) -> str:
    """P4 [model generate]~ : graph + node_values + question -> exploration_code"""
    prompt = f"""Graph:
{graph_text(graph)}

Summaries of every node's current output value (node_values):
{json.dumps(node_values, default=str)[:12000]}

User question about the intermediate results: {question!r}

Write Python that investigates the question. Define:
def explore(values: dict) -> dict
`values` maps node id -> the node's actual output object (DataFrame, Series, scalar...).
Return a JSON-serialisable dict of named statistics that answer the question (numbers, short lists, small tables as
lists of dicts). If distributions are relevant, also draw histograms with plt (one figure per histogram, titled).
pd, np, plt are already imported. Return JSON: {{"code": python_source}}"""

    def v(out):
        if not isinstance(out, dict) or not isinstance(out.get("code"), str):
            return 'expected {"code": str}'
        return validate_code(out["code"], "explore")

    return call_validated(prompt, v)["code"]


def model_generate_answer(question: str, statistics: dict, histograms: list[str]) -> str:
    """P4 [model generate]~ : question + statistics + histograms* -> answer"""
    prompt = f"""Question: {question!r}

Statistics computed to answer it:
{json.dumps(statistics, default=str)[:12000]}

{"Histograms were also drawn; look at them." if histograms else "No histograms were drawn."}

Answer the question in a short paragraph (at most 120 words), citing the concrete numbers.
Return JSON: {{"answer": str}}"""
    out = call_validated(prompt, lambda o: None if isinstance(o, dict) and isinstance(o.get("answer"), str) else 'expected {"answer": str}',
                         images=histograms or None)
    return out["answer"]


# ---------- P5 ----------------------------------------------------------------

def model_generate_edit_calls(graph: dict, requirements: dict, codes: dict, edit_request: str) -> list[dict]:
    """P5 [model generate]~ : graph + node_requirements* + node_codes* + edit_request -> graph_edit_calls*"""
    ops = "\n".join(f"- {v}" for v in EDIT_OPS.values())
    prompt = f"""Graph:
{graph_text(graph)}

Node requirements:
{json.dumps(requirements, indent=1)}

Node codes:
{json.dumps(codes, indent=1)[:10000]}

The user asks to change the analysis: {edit_request!r}

Express the change as a list of graph-editing tool calls. Available tools:
{ops}
Every call is an object with "op" plus its arguments, e.g. {{"op": "add_node", "id": "mean_by_region",
"label": "Mean by region", "description": "...", "after": ["clean"]}}. The dataset node cannot be removed or given inputs.
Return JSON: {{"calls": [...]}}"""

    def v(out):
        if not isinstance(out, dict) or not isinstance(out.get("calls"), list):
            return 'expected {"calls": [...]}'
        bad = [c for c in out["calls"] if not isinstance(c, dict) or c.get("op") not in EDIT_OPS]
        return f"invalid calls: {bad}" if bad else None

    return call_validated(prompt, v)["calls"]


def model_modify_requirements(graph: dict, requirements: dict, codes: dict) -> dict:
    """P5 [model modify]~ : graph_2 + node_requirements_1* + node_codes_1* -> node_requirements_2*"""
    ids = step_ids(graph)
    prompt = f"""The analysis graph was just edited. Current graph:
{graph_text(graph)}

Previous node requirements (some nodes may be new, removed, renamed, or rewired):
{json.dumps(requirements, indent=1)}

Previous node codes (for context):
{json.dumps(codes, indent=1)[:10000]}

Update the requirements so they match the current graph: write requirements for new nodes, revise those whose
description or inputs changed, keep unchanged ones verbatim, drop removed nodes.
Return JSON: {{"requirements": {{node_id: str}}}} for exactly ids {ids}"""

    def v(out):
        if not isinstance(out, dict) or not isinstance(out.get("requirements"), dict):
            return "expected requirements"
        m = [i for i in ids if not isinstance(out["requirements"].get(i), str)]
        return f"missing {m}" if m else None

    out = call_validated(prompt, v)
    return {i: out["requirements"][i] for i in ids}


def model_modify_codes(graph: dict, requirements: dict, codes: dict) -> dict:
    """P5 [model modify]~ : graph_2 + node_requirements_2* + node_codes_1* -> node_codes_2*"""
    ids = step_ids(graph)
    prompt = f"""Graph:
{graph_text(graph)}

Current node requirements:
{json.dumps(requirements, indent=1)}

Existing node codes (may be missing or outdated for some nodes):
{json.dumps({k: v for k, v in codes.items() if k in ids}, indent=1)[:12000]}

{NODE_CONTRACT}

Return code for every node whose code is missing or no longer satisfies its requirement or its current inputs.
Omit nodes whose code is still correct. Return JSON: {{"codes": {{node_id: python_source}}}}"""
    out = call_validated(prompt, _codes_validator(ids, required=False))["codes"]
    merged = {i: codes[i] for i in ids if i in codes}
    merged.update(out)
    missing = [i for i in ids if i not in merged]
    if missing:
        raise ModelError(f"no code produced for {missing}")
    return merged


# ---------- P6 ----------------------------------------------------------------

def model_sync_codes(graph: dict, requirements: dict, codes: dict, output_types: dict) -> dict:
    """P6 [model modify]~ : graph_3 + node_requirements_3* + node_codes_2* -> graph_4 (output types) + node_codes_3*"""
    ids = step_ids(graph)
    prompt = f"""The user directly edited the analysis graph and/or node requirements. Current graph:
{graph_text(graph)}

Node requirements (authoritative, written or edited by the user):
{json.dumps(requirements, indent=1)}

Current output type annotations of nodes: {json.dumps(output_types)}

Existing node codes:
{json.dumps({k: v for k, v in codes.items() if k in ids}, indent=1)[:12000]}

{NODE_CONTRACT}

Bring the code in line with the edited graph and requirements. Return JSON:
{{"codes": {{node_id: python_source}}, "output_types": {{node_id: str}}}}
Include only nodes whose code or output type must change (new nodes always need both)."""
    def v(out):
        prob = _codes_validator(ids, required=False)(out)
        if prob:
            return prob
        missing = [i for i in ids if i not in codes and i not in out["codes"]]
        return f"missing code for new nodes {missing}" if missing else None

    out = call_validated(prompt, v)
    merged = {i: codes[i] for i in ids if i in codes}
    merged.update(out["codes"])
    types = {i: output_types.get(i, "") for i in ids}
    types.update({k: v for k, v in (out.get("output_types") or {}).items() if k in ids and isinstance(v, str)})
    return {"codes": merged, "output_types": types}


# ---------- P7 ----------------------------------------------------------------

def _graph_context(graph, requirements, codes) -> str:
    return f"""Graph:
{graph_text(graph)}

Node requirements:
{json.dumps(requirements, indent=1)}

Node codes:
{json.dumps(codes, indent=1)[:10000]}"""


def model_expand_checks(graph, requirements, codes, checks: list[str]) -> list[str]:
    """P7 [model expand]~ : graph + reqs + codes + checks_1* -> checks_2*"""
    prompt = f"""{_graph_context(graph, requirements, codes)}

The user wrote these checks that the analysis results should satisfy:
{json.dumps(checks, indent=1)}

Expand them into precise, verifiable checks: make each one concrete (which node's output, which column, which
threshold), split compound checks, and add closely related checks the user evidently intends. Keep the user's intent.
Return JSON: {{"checks": [str, ...]}} (at most 12)."""
    out = call_validated(prompt, lambda o: None if isinstance(o, dict) and isinstance(o.get("checks"), list)
                         and o["checks"] and all(isinstance(c, str) for c in o["checks"]) else "expected non-empty checks list")
    return out["checks"][:12]


def model_translate_checks(graph, requirements, codes, checks: list[str]) -> list[str]:
    """P7 [model translate]~ : graph + reqs + codes + checks_2* -> check_codes_1*"""
    prompt = f"""{_graph_context(graph, requirements, codes)}

Translate each check into Python. For check i write a self-contained snippet defining
def check(values: dict) -> tuple[bool, str]
where values maps node id -> the node's actual output object. Return (passed, short message with the observed value).
pd, np are imported. Checks:
{json.dumps(list(enumerate(checks)), indent=1)}
Return JSON: {{"codes": [python_source, ...]}} in the same order, exactly {len(checks)} items."""

    def v(out):
        if not isinstance(out, dict) or not isinstance(out.get("codes"), list) or len(out["codes"]) != len(checks):
            return f"expected exactly {len(checks)} codes"
        for c in out["codes"]:
            p = validate_code(c, "check")
            if p:
                return p
        return None

    return call_validated(prompt, v)["codes"]


def model_fix_from_checks(graph, requirements, codes, check_codes, check_results, fix_request: str) -> dict:
    """P7 [model modify]~ : graph_4 + reqs_3 + codes_3 + check_codes_1 + check_results_1 + fix_request_1
    -> graph_5 + node_requirements_4* + node_codes_4*"""
    ids = step_ids(graph)
    strategy = {
        "fix_code": "The requirements are right; the implementation is wrong. Change node codes only; keep requirements and graph.",
        "fix_requirements": "The requirements themselves are wrong or incomplete. Revise the affected requirements (and node descriptions) and then the code.",
    }[fix_request]
    failing = [r for r in check_results if r["status"] != "pass"]
    prompt = f"""{_graph_context(graph, requirements, codes)}

Check codes:
{json.dumps(check_codes, indent=1)}

Failing check results:
{json.dumps(failing, indent=1)}

Fix the pipeline so the failing checks pass. Strategy chosen by the user: {strategy}
{NODE_CONTRACT}
Return JSON: {{"requirements": {{node_id: str}}, "codes": {{node_id: python_source}}, "descriptions": {{node_id: str}}}}
including only nodes you change."""

    def v(out):
        if not isinstance(out, dict):
            return "expected object"
        out.setdefault("codes", {})
        return _codes_validator(ids, required=False)(out)

    out = call_validated(prompt, v)
    new_reqs = dict(requirements)
    if fix_request == "fix_requirements":
        new_reqs.update({k: v for k, v in (out.get("requirements") or {}).items() if k in ids and isinstance(v, str)})
    new_codes = dict(codes)
    new_codes.update(out["codes"])
    descriptions = {k: v for k, v in (out.get("descriptions") or {}).items() if k in ids and isinstance(v, str)} \
        if fix_request == "fix_requirements" else {}
    return {"requirements": new_reqs, "codes": new_codes, "descriptions": descriptions}


# ---------- P8 ----------------------------------------------------------------

def model_expand_tests(graph, codes, test_cases: list[str]) -> list[dict]:
    """P8 [model expand]~ : graph + node_codes* + test_cases_1* -> test_cases_2*"""
    ids = step_ids(graph)
    prompt = f"""Graph:
{graph_text(graph)}

Node codes:
{json.dumps(codes, indent=1)[:10000]}

The user described these unit tests for node functions:
{json.dumps(test_cases, indent=1)}

Expand them into concrete test cases: each names one target node and states the exact synthetic input and
the expected behaviour/output. Split vague cases, add edge cases the user implies (empty input, missing values...).
Return JSON: {{"tests": [{{"node": node_id, "test": str}}, ...]}} (at most 12). node must be one of {ids}."""

    def v(o):
        if not isinstance(o, dict) or not isinstance(o.get("tests"), list) or not o["tests"]:
            return "expected tests list"
        bad = [t for t in o["tests"] if not isinstance(t, dict) or t.get("node") not in ids or not isinstance(t.get("test"), str)]
        return f"invalid tests {bad}" if bad else None

    return call_validated(prompt, v)["tests"][:12]


def model_generate_tests(graph, codes, tests: list[dict]) -> list[str]:
    """P8 [model generate]~ : graph + node_codes* + test_cases_2* -> test_codes_1*"""
    prompt = f"""Graph:
{graph_text(graph)}

Node codes:
{json.dumps(codes, indent=1)[:10000]}

For each test case write a self-contained snippet defining
def test(run) -> None
where `run` is the target node's run(inputs) function. Build the synthetic `inputs` dict (keys are the node's parent
ids) with pandas, call run(inputs), and use assert statements with informative messages. pd, np are imported.
Test cases:
{json.dumps(list(enumerate(tests)), indent=1)}
Return JSON: {{"codes": [python_source, ...]}} in the same order, exactly {len(tests)} items."""

    def v(out):
        if not isinstance(out, dict) or not isinstance(out.get("codes"), list) or len(out["codes"]) != len(tests):
            return f"expected exactly {len(tests)} codes"
        for c in out["codes"]:
            p = validate_code(c, "test")
            if p:
                return p
        return None

    return call_validated(prompt, v)["codes"]


# ---------- P9 ----------------------------------------------------------------

VISUAL_VERDICTS = ("pass", "fail", "unclear")


def model_evaluate_plots(plots: list[dict], visual_check: str) -> str:
    """P9 [model evaluate] : node_plots_4* + visual_check_1 -> visual_check_result_1 (categorical)"""
    listing = "\n".join(f"- {p['path']} (made by node {p['node']})" for p in plots)
    prompt = f"""You are judging the figures produced by a data-analysis pipeline.
Figures:
{listing}

Visual check to judge: {visual_check!r}

Look at every figure, then decide whether the figures satisfy the check.
Return JSON: {{"verdict": "pass" | "fail" | "unclear"}}"""
    out = call_validated(prompt, lambda o: None if isinstance(o, dict) and o.get("verdict") in VISUAL_VERDICTS
                         else f"verdict must be one of {VISUAL_VERDICTS}", images=[p["path"] for p in plots])
    return out["verdict"]
