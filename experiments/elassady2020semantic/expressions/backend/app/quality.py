"""Process 4, actor tool_5: evaluate concept quality, assign recommendations, select one."""
from __future__ import annotations

import itertools

import numpy as np

from .corpus import Corpus
from .hierarchy import concept_centroids, concept_nodes, node_words, walk

MERGE_SIM = 0.8
SPLIT_COHERENCE = 0.5
MOVE_MARGIN = 0.0
REMOVE_SIM = 0.6
AMBIGUOUS_MARGIN = 0.05
ADD_SIM = 0.55
MIN_DOC_SHARE = 0.01


# ---- tool_5 evaluate -> quality_scores ----------------------------------------------
def evaluate(corpus: Corpus, concept_root: dict, topic_root: dict | None) -> list[dict]:
    cents = concept_centroids(corpus, concept_root)
    topics = {t["concept_id"]: t for t in walk(topic_root)} if topic_root else {}
    out = []
    for n in concept_nodes(concept_root):
        words = node_words(n)
        V = np.stack([corpus.vec(w) for w in words])
        if len(words) > 1:
            S = V @ V.T
            coherence = float((S.sum() - len(words)) / (len(words) * (len(words) - 1)))
        else:
            coherence = 1.0
        others = [cents[o] for o in cents if o != n["id"]]
        distinct = 1.0 - max((float(cents[n["id"]] @ o) for o in others), default=0.0)
        t = topics.get(n["id"])
        if t:
            top = {w["word"] for w in t["top_words"]}
            alignment = len(top & set(words)) / min(len(top), len(words))
            share = t["own_doc_count"] / max(1, topic_root["doc_count"])
        else:
            alignment, share = 0.0, 0.0
        out.append({
            "concept_id": n["id"], "name": n["name"], "n_words": len(words),
            "coherence": round(coherence, 3), "distinctiveness": round(distinct, 3),
            "topic_alignment": round(alignment, 3), "doc_share": round(share, 4),
        })
    return out


# ---- tool_5 assign -> recommendations -----------------------------------------------
def _rec(rtype: str, concepts: list[str], words: list[str], reason: str, priority: float, **extra) -> dict:
    rid = f"{rtype}:{'|'.join(concepts)}:{'|'.join(sorted(words))}"
    return {"id": rid, "type": rtype, "concepts": concepts, "words": words, "reason": reason, "priority": round(min(1.0, priority), 3), **extra}


def recommend(corpus: Corpus, concept_root: dict, quality: list[dict], topic_root: dict | None = None) -> list[dict]:
    nodes = {n["id"]: n for n in concept_nodes(concept_root)}
    cents = concept_centroids(corpus, concept_root)
    q = {s["concept_id"]: s for s in quality}
    recs: list[dict] = []

    for a, b in itertools.combinations(nodes, 2):
        sim = float(cents[a] @ cents[b])
        if sim >= MERGE_SIM:
            recs.append(_rec("merge", [a, b], [], f"“{nodes[a]['name']}” and “{nodes[b]['name']}” are very similar (cosine {sim:.2f}).", 0.5 + (sim - MERGE_SIM) * 4))

    for nid, n in nodes.items():
        words = node_words(n)
        if q[nid]["doc_share"] < MIN_DOC_SHARE and len(nodes) > 2 and q[nid]["topic_alignment"] < 0.3:
            recs.append(_rec("remove_concept", [nid], words, f"“{n['name']}” covers only {q[nid]['doc_share']:.1%} of the documents.", 0.45))
        if q[nid]["coherence"] < SPLIT_COHERENCE and len(words) >= 6:
            groups = _two_means(corpus, words)
            if groups:
                g1, g2 = groups
                recs.append(_rec("split", [nid], g2, f"“{n['name']}” is incoherent (coherence {q[nid]['coherence']:.2f}); its words form two groups.", 0.4 + (SPLIT_COHERENCE - q[nid]["coherence"]), new_name=f"{n['name']}: {g2[0]}"))
        for w in words:
            v = corpus.vec(w)
            own = float(v @ cents[nid])
            best, best_sim = max(((o, float(v @ cents[o])) for o in nodes if o != nid), key=lambda t: t[1], default=(None, -1.0))
            if best is not None and best_sim > own + MOVE_MARGIN:
                recs.append(_rec("move_word", [nid, best], [w], f"“{w}” is closer to “{nodes[best]['name']}” ({best_sim:.2f}) than to “{n['name']}” ({own:.2f}).", 0.3 + (best_sim - own) * 2))
            elif own < REMOVE_SIM and len(words) > 3:
                recs.append(_rec("remove_word", [nid], [w], f"“{w}” fits “{n['name']}” poorly (similarity {own:.2f}).", 0.2 + (REMOVE_SIM - own)))
            elif best is not None and own - best_sim < AMBIGUOUS_MARGIN and len(words) > 3:
                recs.append(_rec("remove_word", [nid], [w], f"“{w}” is ambiguous: almost as close to “{nodes[best]['name']}” ({best_sim:.2f}) as to “{n['name']}” ({own:.2f}).", 0.2 + (AMBIGUOUS_MARGIN - (own - best_sim))))

    # topic words the trained model found for a concept but the concept does not contain yet
    if topic_root is not None:
        owned = {w for n in nodes.values() for w in node_words(n)}
        for t in walk(topic_root):
            nid = t.get("concept_id")
            if nid not in nodes or not t.get("guided"):
                continue
            for tw in t["top_words"]:
                w = tw["word"]
                if w in owned or not corpus.has(w):
                    continue
                sim = float(corpus.vec(w) @ cents[nid])
                if sim >= ADD_SIM:
                    recs.append(_rec("add_word", [nid], [w], f"The “{t['name']}” topic relies on “{w}”, which is close to the concept ({sim:.2f}) but not in it.", 0.25 + (sim - ADD_SIM) + 0.2 * tw["weight"]))
    return sorted(recs, key=lambda r: -r["priority"])


def _two_means(corpus: Corpus, words: list[str]) -> tuple[list[str], list[str]] | None:
    from sklearn.cluster import KMeans

    X = np.stack([corpus.vec(w) for w in words])
    labels = KMeans(n_clusters=2, n_init=5, random_state=0).fit_predict(X)
    g = [[w for w, l in zip(words, labels) if l == k] for k in (0, 1)]
    if min(len(g[0]), len(g[1])) < 2:
        return None
    return (g[0], g[1]) if len(g[0]) >= len(g[1]) else (g[1], g[0])


# ---- tool_5 select -> recommendation + target_region ---------------------------------
def select_recommendation(recs: list[dict], rejected: set[str], concept_root: dict, positions: list[dict]) -> tuple[dict | None, dict | None]:
    rec = next((r for r in recs if r["id"] not in rejected), None)
    if rec is None:
        return None, None
    nodes = {n["id"]: n for n in concept_nodes(concept_root)}
    words = set(rec["words"])
    for c in rec["concepts"]:
        if c in nodes and rec["type"] in ("merge", "split", "remove_concept"):
            words |= set(node_words(nodes[c]))
    pos = [p for p in positions if p["word"] in words]
    if not pos:
        return rec, None
    xs, ys = [p["x"] for p in pos], [p["y"] for p in pos]
    pad = 0.03
    region = {"x0": min(xs) - pad, "y0": min(ys) - pad, "x1": max(xs) + pad, "y1": max(ys) + pad, "words": sorted(words)}
    return rec, region
