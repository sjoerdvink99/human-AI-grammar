"""concept_hierarchy and weighted_keywords (actor tool_4).

A node is {"id", "name", "description", "words": [{"word","sim","score"}], "children": [...]}.
The root has id "root" and holds no words.
"""
from __future__ import annotations

import copy
import itertools
from typing import Iterator

import numpy as np

from .corpus import Corpus
from .pipeline import centroid

_ids = itertools.count(1000)


def new_id() -> str:
    return f"n{next(_ids)}"


def walk(node: dict) -> Iterator[dict]:
    yield node
    for ch in node["children"]:
        yield from walk(ch)


def concept_nodes(root: dict) -> list[dict]:
    """All non-root nodes that own words."""
    return [n for n in walk(root) if n["id"] != "root" and n["words"]]


def find(root: dict, nid: str) -> dict | None:
    return next((n for n in walk(root) if n["id"] == nid), None)


def parent_of(root: dict, nid: str) -> dict | None:
    for n in walk(root):
        if any(c["id"] == nid for c in n["children"]):
            return n
    return None


def owner_map(root: dict) -> dict[str, dict]:
    return {w["word"]: n for n in walk(root) for w in n["words"]}


def node_words(node: dict) -> list[str]:
    return [w["word"] for w in node["words"]]


def refresh(corpus: Corpus, root: dict, scores: dict[str, float]) -> dict:
    """Recompute word similarities to their node centroid, sort words, prune empty nodes."""
    for n in walk(root):
        if n["words"]:
            cen = centroid(corpus, node_words(n))
            for w in n["words"]:
                w["sim"] = round(float(corpus.vec(w["word"]) @ cen), 4)
                w["score"] = scores.get(w["word"], w.get("score", 0.0))
            n["words"].sort(key=lambda w: -w["score"])

    def prune(node: dict) -> None:
        for ch in node["children"]:
            prune(ch)
        node["children"] = [c for c in node["children"] if c["words"] or c["children"]]
        # a pure grouping node with a single child is collapsed into that child
        node["children"] = [
            c["children"][0] if (not c["words"] and len(c["children"]) == 1) else c for c in node["children"]
        ]

    prune(root)
    return root


# ---- P1 tool_4 assign ---------------------------------------------------------------
def build_concept_hierarchy(corpus: Corpus, concepts: list[dict], scores: dict[str, float], group_threshold: float = 0.8) -> dict:
    """Assign every concept word to exactly one concept (closest centroid), then group
    concepts whose centroids are very similar under a shared parent."""
    cents = {c["id"]: centroid(corpus, [w["word"] for w in c["words"]]) for c in concepts}
    claims: dict[str, str] = {}
    for c in concepts:
        for w in c["words"]:
            word = w["word"]
            prev = claims.get(word)
            if prev is None or corpus.vec(word) @ cents[c["id"]] > corpus.vec(word) @ cents[prev]:
                claims[word] = c["id"]
    nodes = []
    for c in concepts:
        words = [{"word": w["word"], "sim": 0.0, "score": scores.get(w["word"], 0.0)} for w in c["words"] if claims.get(w["word"]) == c["id"]]
        if words:
            nodes.append({"id": c["id"], "name": c["name"], "description": c.get("description", ""), "words": words, "children": []})

    # group concepts by single-link agglomeration on centroid cosine
    groups: list[list[dict]] = [[n] for n in nodes]
    merged = True
    while merged:
        merged = False
        for a, b in itertools.combinations(range(len(groups)), 2):
            if any(cents[x["id"]] @ cents[y["id"]] >= group_threshold for x in groups[a] for y in groups[b]):
                groups[a] += groups.pop(b)
                merged = True
                break
    children = []
    for g in groups:
        if len(g) == 1:
            children.append(g[0])
        else:
            children.append({"id": new_id(), "name": " & ".join(n["name"] for n in g[:3]), "description": "group", "words": [], "children": g})
    root = {"id": "root", "name": "All concepts", "description": "", "words": [], "children": children}
    return refresh(corpus, root, scores)


# ---- P1/P6 tool_4 modify -> weighted_keywords ---------------------------------------
def weighted_keywords(root: dict) -> dict[str, dict[str, float]]:
    """Per guided topic (= concept node with words): seed word -> weight in (0, 1]."""
    out: dict[str, dict[str, float]] = {}
    for n in concept_nodes(root):
        mx = max((w["score"] for w in n["words"]), default=1.0) or 1.0
        out[n["id"]] = {w["word"]: round(max(0.05, w["score"] / mx), 4) for w in n["words"]}
    return out


# ---- P3 tool_4 modify (edit_action) -------------------------------------------------
EDIT_ACTIONS = ("assign", "remove", "new_concept", "new_subconcept")


def apply_edit(corpus: Corpus, root: dict, scores: dict[str, float], words: list[str], action: str, target: str | None = None, name: str | None = None) -> dict:
    if action not in EDIT_ACTIONS:
        raise ValueError(f"unknown edit action {action}")
    words = [w for w in dict.fromkeys(words) if corpus.has(w)]
    if not words:
        raise ValueError("no words selected")
    root = copy.deepcopy(root)
    owners = owner_map(root)

    def detach() -> None:
        for w in words:
            if w in owners:
                owners[w]["words"] = [x for x in owners[w]["words"] if x["word"] != w]

    entries = [{"word": w, "sim": 0.0, "score": scores.get(w, 0.0)} for w in words]
    if action == "remove":
        detach()
    elif action == "assign":
        node = find(root, target or "")
        if node is None or node["id"] == "root":
            raise ValueError("assign needs a target concept")
        detach()
        node["words"] += entries
    elif action == "new_concept":
        detach()
        root["children"].append({"id": new_id(), "name": name or words[0], "description": "", "words": entries, "children": []})
    else:  # new_subconcept
        parent = find(root, target or "") if target else None
        if parent is None:
            common = {owners[w]["id"] for w in words if w in owners}
            parent = find(root, common.pop()) if len(common) == 1 else None
        if parent is None:
            raise ValueError("new_subconcept needs a parent concept")
        detach()
        parent["children"].append({"id": new_id(), "name": name or words[0], "description": "", "words": entries, "children": []})
    for w in words:
        scores.setdefault(w, 0.0)
    return refresh(corpus, root, scores)


# ---- P4 tool_4 modify (accepted recommendation) -------------------------------------
def apply_recommendation(corpus: Corpus, root: dict, scores: dict[str, float], rec: dict) -> dict:
    root = copy.deepcopy(root)
    t = rec["type"]
    if t == "merge":
        a, b = (find(root, c) for c in rec["concepts"])
        if a and b:
            a["words"] += b["words"]
            a["children"] += b["children"]
            a["name"] = f"{a['name']} / {b['name']}"
            b["words"], b["children"] = [], []
    elif t == "split":
        a = find(root, rec["concepts"][0])
        if a:
            moving = set(rec["words"])
            new = {"id": new_id(), "name": rec.get("new_name") or f"{a['name']} (2)", "description": "", "words": [w for w in a["words"] if w["word"] in moving], "children": []}
            a["words"] = [w for w in a["words"] if w["word"] not in moving]
            parent = parent_of(root, a["id"]) or root
            parent["children"].append(new)
    elif t == "move_word":
        src, dst = find(root, rec["concepts"][0]), find(root, rec["concepts"][1])
        if src and dst:
            moving = [w for w in src["words"] if w["word"] in rec["words"]]
            src["words"] = [w for w in src["words"] if w["word"] not in rec["words"]]
            dst["words"] += moving
    elif t == "add_word":
        a = find(root, rec["concepts"][0])
        if a:
            have = set(node_words(a))
            a["words"] += [{"word": w, "sim": 0.0, "score": scores.setdefault(w, 0.3)} for w in rec["words"] if w not in have]
    elif t == "remove_word":
        a = find(root, rec["concepts"][0])
        if a:
            a["words"] = [w for w in a["words"] if w["word"] not in rec["words"]]
    elif t == "remove_concept":
        a = find(root, rec["concepts"][0])
        parent = parent_of(root, rec["concepts"][0])
        if a and parent:
            parent["children"] = [c for c in parent["children"] if c["id"] != a["id"]] + a["children"]
    else:
        raise ValueError(f"unknown recommendation type {t}")
    return refresh(corpus, root, scores)


def concept_centroids(corpus: Corpus, root: dict) -> dict[str, np.ndarray]:
    return {n["id"]: centroid(corpus, node_words(n)) for n in concept_nodes(root)}
