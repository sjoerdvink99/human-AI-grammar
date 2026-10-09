"""model_4: merge (compose) and split (decompose) concepts. Outputs are proposals for review."""
from __future__ import annotations

from . import prompts as P
from .llm import ModelError, call_model
from .types import Concept, ConceptSpec, Settings


def _fmt(c: Concept) -> str:
    return f"- {c.name}: {c.criteria}"


def merge_concepts_llm(selected: list[Concept], settings: Settings) -> ConceptSpec:
    """[model_4 compose]~ -> merged_concept_1."""
    if len(selected) < 2:
        raise ValueError("select at least two concepts to merge")
    out = call_model(P.REFINE_SYSTEM, P.MERGE_PROMPT.format(concepts="\n".join(_fmt(c) for c in selected)),
                     P.MERGE_SCHEMA, settings.model_4)
    try:
        return ConceptSpec(name=str(out["name"]).strip()[:120], criteria=str(out["criteria"]).strip()[:1000])
    except Exception as e:
        raise ModelError(f"invalid merge output: {out}") from e


def split_concept_llm(concept: Concept, settings: Settings, k: int = 3) -> list[ConceptSpec]:
    """[model_4 decompose]~ -> subconcepts_1."""
    ex = [s.text for s in concept.subconcepts[:15]] or concept.examples[:6]
    examples_clause = ("Bullets that contributed to it:\n" + "\n".join(f"- {e}" for e in ex) + "\n") if ex else ""
    out = call_model(P.REFINE_SYSTEM,
                     P.SPLIT_PROMPT.format(concept=_fmt(concept), examples_clause=examples_clause, k=k),
                     P.SPLIT_SCHEMA, settings.model_4)
    res = []
    for s in out.get("subconcepts", []):
        try:
            res.append(ConceptSpec(name=str(s["name"]).strip()[:120], criteria=str(s["criteria"]).strip()[:1000]))
        except Exception:
            continue
    if not res:
        raise ModelError("model returned no valid subconcepts")
    return res
