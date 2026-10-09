"""tool_3: deterministic aggregation for the workbench (slices, prevalence, detail panels)."""
from __future__ import annotations

from .types import Concept, Doc, Judgment, Slice

ALL_SLICE_ID = "s_all"


def all_slice() -> Slice:
    return Slice(id=ALL_SLICE_ID, name="All examples", filters=[])


def _num(x: str) -> float | None:
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def doc_in_slice(doc: Doc, sl: Slice, matches: dict[str, dict[str, int]]) -> bool:
    for f in sl.filters:
        if f.field.startswith("concept:"):
            cid = f.field.split(":", 1)[1]
            m = matches.get(cid, {}).get(doc.id, 0)
            if f.op == "matches" and not m:
                return False
            if f.op == "not_matches" and m:
                return False
            continue
        val = doc.text if f.field == "text" else doc.meta.get(f.field, "")
        v, target = str(val), f.value
        if f.op == "equals" and v.strip().lower() != target.strip().lower():
            return False
        if f.op == "not_equals" and v.strip().lower() == target.strip().lower():
            return False
        if f.op == "contains" and target.lower() not in v.lower():
            return False
        if f.op in ("gt", "lt"):
            a, b = _num(v), _num(target)
            if a is None or b is None:
                return False
            if f.op == "gt" and not a > b:
                return False
            if f.op == "lt" and not a < b:
                return False
    return True


def apply_slice(docs: list[Doc], sl: Slice, matches: dict[str, dict[str, int]]) -> list[str]:
    """[tool_3 select]: ids of docs that satisfy the slice filters."""
    return [d.id for d in docs if doc_in_slice(d, sl, matches)]


def compute_prevalence(docs: list[Doc], concepts: list[Concept], slices: list[Slice],
                       matches: dict[str, dict[str, int]]) -> dict:
    """[tool_3 compose] -> prevalence: counts per (concept, slice) plus the totals needed to normalise."""
    members = {s.id: apply_slice(docs, s, matches) for s in slices}
    counts = {c.id: {s.id: sum(matches.get(c.id, {}).get(d, 0) for d in members[s.id]) for s in slices}
              for c in concepts}
    concept_totals = {c.id: sum(matches.get(c.id, {}).values()) for c in concepts}
    return {
        "counts": counts,
        "slice_sizes": {s.id: len(members[s.id]) for s in slices},
        "concept_totals": concept_totals,
        "n_docs": len(docs),
    }


def histogram(values: list[float]) -> list[dict]:
    bins = [0.0, 0.25, 0.5, 0.75, 1.0]
    return [{"score": b, "count": sum(1 for v in values if abs(v - b) < 1e-6)} for b in bins]


def concept_detail(concept: Concept, docs: list[Doc], judgments: list[Judgment],
                   scores: dict[str, dict[str, float]], matches: dict[str, dict[str, int]],
                   slices: list[Slice], prevalence: dict) -> dict:
    """[tool_3 extract] -> concept_provenance + matching_examples + concept_prevalence."""
    by_doc = {j.doc_id: j for j in judgments if j.concept_id == concept.id}
    srow = scores.get(concept.id, {})
    mrow = matches.get(concept.id, {})
    examples = []
    for d in docs:
        if d.id not in srow:
            continue
        j = by_doc.get(d.id)
        examples.append({"doc_id": d.id, "text": d.text, "meta": d.meta, "score": srow[d.id],
                         "match": mrow.get(d.id, 0), "rationale": j.rationale if j else "",
                         "quote": j.quote if j else ""})
    examples.sort(key=lambda e: (-e["score"], e["doc_id"]))
    return {
        "concept": concept.model_dump(),
        "provenance": {"subconcepts": [s.model_dump() for s in concept.subconcepts],
                       "examples": concept.examples, "origin": concept.origin, "round": concept.round,
                       "history": concept.history},
        "matching_examples": examples,
        "prevalence": {
            "histogram": histogram(list(srow.values())),
            "n_matches": sum(mrow.values()),
            "n_scored": len(srow),
            "by_slice": [{"slice_id": s.id, "name": s.name,
                          "count": prevalence["counts"].get(concept.id, {}).get(s.id, 0),
                          "size": prevalence["slice_sizes"].get(s.id, 0)} for s in slices],
        },
    }


def slice_detail(sl: Slice, docs: list[Doc], concepts: list[Concept],
                 scores: dict[str, dict[str, float]], matches: dict[str, dict[str, int]],
                 prevalence: dict) -> dict:
    """[tool_3 extract] -> slice_examples + slice_prevalence."""
    ids = set(apply_slice(docs, sl, matches))
    rows = [{"doc_id": d.id, "text": d.text, "meta": d.meta,
             "scores": {c.id: scores.get(c.id, {}).get(d.id) for c in concepts}}
            for d in docs if d.id in ids]
    return {
        "slice": sl.model_dump(),
        "examples": rows,
        "prevalence": [{"concept_id": c.id, "name": c.name,
                        "count": prevalence["counts"].get(c.id, {}).get(sl.id, 0)} for c in concepts],
        "size": len(ids),
    }
