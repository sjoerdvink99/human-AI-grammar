"""tool_1 match: query_region + regions + reference_notes -> matched_regions."""
from __future__ import annotations

from .notes import notes_in


def _edit_distance(a: list[int], b: list[int]) -> int:
    prev = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        cur = [i]
        for j, y in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x != y)))
        prev = cur
    return prev[-1]


def _sequence(notes: list[dict], transpose: bool) -> list[int]:
    seq = [n["midi"] for n in notes]
    if transpose:  # compare melodic intervals so a transposed melody still matches
        return [b - a for a, b in zip(seq, seq[1:])]
    return seq


def similarity(a: list[int], b: list[int]) -> float:
    if not a and not b:
        return 0.0
    return 1 - _edit_distance(a, b) / max(len(a), len(b))


def find_similar(query_id: str, regions: list[dict], notes: list[dict],
                 threshold: float = 0.7, transpose: bool = False) -> list[dict]:
    by_id = {r["id"]: r for r in regions}
    q = by_id[query_id]
    qs = _sequence(notes_in(notes, q["start"], q["end"]), transpose)
    out = []
    for r in regions:
        if r["id"] == query_id:
            continue
        s = similarity(qs, _sequence(notes_in(notes, r["start"], r["end"]), transpose))
        if s >= threshold:
            out.append({"region_id": r["id"], "similarity": round(s, 3)})
    return sorted(out, key=lambda m: -m["similarity"])
