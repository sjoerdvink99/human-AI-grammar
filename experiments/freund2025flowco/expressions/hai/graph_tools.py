"""tool_2: deterministic graph editing. Applies graph_edit_calls to a graph."""
from __future__ import annotations

import copy
import re
from typing import Any

EDIT_OPS = {
    "add_node": "add_node(id, label, description, after?: [parent ids])",
    "remove_node": "remove_node(id)",
    "update_node": "update_node(id, label?, description?)",
    "add_edge": "add_edge(source, target)",
    "remove_edge": "remove_edge(source, target)",
}


def slug(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")
    if not s or s[0].isdigit():
        s = "n_" + s
    return s[:40]


def unique_id(graph: dict, base: str) -> str:
    ids = {n["id"] for n in graph["nodes"]}
    nid, i = base, 2
    while nid in ids:
        nid, i = f"{base}_{i}", i + 1
    return nid


def has_cycle(graph: dict) -> bool:
    adj: dict[str, list[str]] = {n["id"]: [] for n in graph["nodes"]}
    for e in graph["edges"]:
        adj.setdefault(e["source"], []).append(e["target"])
    state: dict[str, int] = {}

    def visit(n: str) -> bool:
        state[n] = 1
        for m in adj.get(n, []):
            if state.get(m) == 1 or (m not in state and visit(m)):
                return True
        state[n] = 2
        return False

    return any(n not in state and visit(n) for n in adj)


def validate_graph(graph: dict) -> list[str]:
    problems = []
    ids = [n["id"] for n in graph["nodes"]]
    if len(ids) != len(set(ids)):
        problems.append("duplicate node ids")
    idset = set(ids)
    for e in graph["edges"]:
        if e["source"] not in idset or e["target"] not in idset:
            problems.append(f"edge {e['source']}->{e['target']} references a missing node")
    if has_cycle(graph):
        problems.append("graph has a cycle")
    for n in graph["nodes"]:
        if n.get("kind") == "dataset" and any(e["target"] == n["id"] for e in graph["edges"]):
            problems.append("the dataset node cannot have inputs")
    return problems


def tool2_apply_edit_calls(graph: dict, calls: list[dict[str, Any]]) -> tuple[dict, list[dict]]:
    """Apply each call; returns (graph_2, log). Invalid calls are skipped and logged."""
    g = copy.deepcopy(graph)
    log = []
    for call in calls:
        op = call.get("op")
        try:
            if op == "add_node":
                nid = unique_id(g, slug(call.get("id") or call.get("label", "step")))
                parents = [p for p in call.get("after", []) if any(n["id"] == p for n in g["nodes"])]
                px = [n for n in g["nodes"] if n["id"] in parents]
                x = (max(n["x"] for n in px) + 200) if px else 120 + 60 * len(g["nodes"])
                y = (sum(n["y"] for n in px) / len(px) + 40) if px else 100
                g["nodes"].append({"id": nid, "label": call.get("label", nid), "description": call.get("description", ""),
                                   "x": x, "y": y, "kind": "step"})
                for p in parents:
                    g["edges"].append({"source": p, "target": nid})
                call = {**call, "id": nid}
            elif op == "remove_node":
                node = next(n for n in g["nodes"] if n["id"] == call["id"])
                if node.get("kind") == "dataset":
                    raise ValueError("cannot remove the dataset node")
                g["nodes"] = [n for n in g["nodes"] if n["id"] != call["id"]]
                g["edges"] = [e for e in g["edges"] if call["id"] not in (e["source"], e["target"])]
            elif op == "update_node":
                node = next(n for n in g["nodes"] if n["id"] == call["id"])
                for k in ("label", "description"):
                    if k in call:
                        node[k] = call[k]
            elif op == "add_edge":
                e = {"source": call["source"], "target": call["target"]}
                if e not in g["edges"]:
                    g["edges"].append(e)
            elif op == "remove_edge":
                g["edges"] = [e for e in g["edges"] if not (e["source"] == call["source"] and e["target"] == call["target"])]
            else:
                raise ValueError(f"unknown op {op}")
            problems = validate_graph(g)
            if problems:
                raise ValueError("; ".join(problems))
            log.append({"call": call, "status": "applied"})
        except StopIteration:
            log.append({"call": call, "status": "skipped", "reason": "node not found"})
        except Exception as e:  # roll back this call only
            log.append({"call": call, "status": "skipped", "reason": str(e)})
            g = _replay(graph, [l["call"] for l in log if l["status"] == "applied"])
    return g, log


def _replay(graph: dict, calls: list[dict]) -> dict:
    g, _ = tool2_apply_edit_calls(graph, calls) if calls else (copy.deepcopy(graph), [])
    return g
