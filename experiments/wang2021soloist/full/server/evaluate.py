"""tool_1 evaluate (score + error intervals) and tool_1 assign (region stages)."""
from __future__ import annotations

import numpy as np

MAX_OFFSET_S = 0.6   # tolerated latency between video and microphone
STAGES = ["New", "Learning", "Practicing", "Polishing", "Aced"]


def _pitch_ok(a: int, b: int) -> bool:
    return a == b or abs(a - b) == 12  # accept octave errors of the pitch estimator


def _overlap(a: dict, b: dict) -> float:
    return max(0.0, min(a["end"], b["end"]) - max(a["start"], b["start"]))


def _score_at(target: list[dict], performed: list[dict]) -> tuple[float, list[bool], float]:
    hits, total = [], 0.0
    for t in target:
        dur = t["end"] - t["start"]
        good = sum(_overlap(t, p) for p in performed if _pitch_ok(t["midi"], p["midi"]))
        total += good
        hits.append(good >= min(0.5 * dur, 0.15))
    return (100.0 * sum(hits) / len(hits) if hits else 0.0), hits, total


def evaluate_attempt(target: list[dict], performed: list[dict]) -> dict:
    """Compare performed_notes with target_notes (both relative to region start)."""
    if not target:
        return {"score": None, "offset": 0.0, "error_intervals": [], "aligned_notes": performed,
                "message": "This region has no reference notes to compare against."}
    best = (-1.0, -1.0, 0.0)  # (score, correct overlap, offset)
    for off in np.arange(-MAX_OFFSET_S, MAX_OFFSET_S + 1e-9, 0.02):
        shifted = [{**p, "start": p["start"] + off, "end": p["end"] + off} for p in performed]
        s, _, ov = _score_at(target, shifted)
        if (s, round(ov, 3)) > (best[0], round(best[1], 3)):
            best = (s, ov, float(off))
    score, _, off = best
    aligned = [{**p, "start": round(p["start"] + off, 3), "end": round(p["end"] + off, 3)} for p in performed]
    _, hits, _ = _score_at(target, aligned)
    errors = []
    for t, hit in zip(target, hits):
        if hit:
            continue
        wrong = sorted((p for p in aligned if _overlap(t, p) > 0 and not _pitch_ok(t["midi"], p["midi"])),
                       key=lambda p: -_overlap(t, p))
        errors.append({"start": t["start"], "end": t["end"], "kind": "wrong" if wrong else "missed",
                       "expected": t["name"], "played": wrong[0]["name"] if wrong else None})
    for p in aligned:
        if not any(_overlap(t, p) > 0 for t in target):
            errors.append({"start": p["start"], "end": p["end"], "kind": "extra", "expected": None,
                           "played": p["name"]})
    errors.sort(key=lambda e: e["start"])
    return {"score": round(score, 1), "offset": round(off, 3), "error_intervals": errors,
            "aligned_notes": aligned}


def effective_score(attempt: dict) -> float | None:
    o = attempt.get("override_score")
    return o if o is not None else attempt.get("auto_score")


def stage_for(best: float | None) -> str:
    if best is None:
        return "New"
    if best >= 100:
        return "Aced"
    if best >= 80:
        return "Polishing"
    if best >= 50:
        return "Practicing"
    return "Learning"


def assign_stages(regions: list[dict], attempts: list[dict]) -> dict[str, str]:
    """region_stages: stage of each region from the best (possibly overridden) score."""
    stages = {}
    for r in regions:
        scores = [s for a in attempts if a["region_id"] == r["id"] and (s := effective_score(a)) is not None]
        stages[r["id"]] = stage_for(max(scores) if scores else None)
    return stages
