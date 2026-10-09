"""tool_1 + model_1: score docs against concepts, convert to tables, threshold into labels."""
from __future__ import annotations

import json

from . import prompts as P
from .induction import _clip, batched, parallel_map
from .llm import call_model
from .types import Concept, Doc, Judgment, Settings

ALLOWED = (0.0, 0.25, 0.5, 0.75, 1.0)


def _snap(x: float) -> float:
    return min(ALLOWED, key=lambda a: abs(a - x))


def score_concepts(concepts: list[Concept], docs: list[Doc], settings: Settings) -> list[Judgment]:
    """[model_1 evaluate]~ -> concept_judgments: one judgment per (doc, concept)."""
    jobs = [(c, b) for c in concepts for b in batched(docs, settings.batch_size)]

    def run_once(c: Concept, batch: list[Doc]) -> dict[str, Judgment]:
        payload = json.dumps([{"id": d.id, "text": _clip(d.text)} for d in batch], ensure_ascii=False)
        out = call_model(P.SCORE_SYSTEM, P.SCORE_PROMPT.format(name=c.name, criteria=c.criteria, docs=payload),
                         P.SCORE_SCHEMA, settings.model_1)
        ids = {d.id for d in batch}
        res: dict[str, Judgment] = {}
        for r in out.get("results", []):
            did = str(r.get("id"))
            if did not in ids:
                continue
            try:
                s = _snap(float(r.get("score", 0)))
            except (TypeError, ValueError):
                continue
            res[did] = Judgment(doc_id=did, concept_id=c.id, rationale=str(r.get("rationale", "")),
                                quote=str(r.get("quote", "")), score=s)
        return res

    def run(job: tuple[Concept, list[Doc]]) -> list[Judgment]:
        c, batch = job
        res = run_once(c, batch)
        missing = [d for d in batch if d.id not in res]
        if missing:  # validate coverage: retry docs the model skipped
            try:
                res.update(run_once(c, missing))
            except Exception:
                pass
        for d in batch:
            if d.id not in res:
                res[d.id] = Judgment(doc_id=d.id, concept_id=c.id, score=0.0,
                                     rationale="(model returned no judgment for this text)")
        return [res[d.id] for d in batch]

    out: list[Judgment] = []
    for part in parallel_map(run, jobs, settings.parallel_calls):
        out.extend(part)
    return out


def judgments_to_scores(judgments: list[Judgment]) -> dict[str, dict[str, float]]:
    """[tool_1 translate] -> concept_scores: concept_id -> doc_id -> score."""
    table: dict[str, dict[str, float]] = {}
    for j in judgments:
        table.setdefault(j.concept_id, {})[j.doc_id] = j.score
    return table


def assign_matches(scores: dict[str, dict[str, float]], threshold: float) -> dict[str, dict[str, int]]:
    """[tool_1 assign] -> concept_matches: 1 if score >= threshold."""
    return {cid: {did: int(s >= threshold) for did, s in row.items()} for cid, row in scores.items()}
