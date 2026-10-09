"""tool_1: concept induction steps (process 1 select, process 2 extract … compose)."""
from __future__ import annotations

import json
import random
import re
from concurrent.futures import ThreadPoolExecutor
from typing import Callable, Iterable, TypeVar

from . import prompts as P
from .cluster import cluster_bullets, group_by_cluster
from .embed import embed
from .llm import call_model
from .types import Concept, Doc, Settings, Subconcept

T = TypeVar("T")
R = TypeVar("R")


def batched(items: list[T], n: int) -> list[list[T]]:
    return [items[i:i + n] for i in range(0, len(items), n)]


def parallel_map(fn: Callable[[T], R], items: Iterable[T], workers: int) -> list[R]:
    items = list(items)
    if workers <= 1 or len(items) <= 1:
        return [fn(x) for x in items]
    with ThreadPoolExecutor(max_workers=workers) as ex:
        return list(ex.map(fn, items))


def _norm_ws(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip().lower()


def _clip(text: str, n: int = 1500) -> str:
    return text if len(text) <= n else text[:n] + " …"


# ---------- process 1 / end of process 2: tool_1 select ----------
def select_induction_examples(
    docs: list[Doc],
    concepts: list[Concept],
    matches: dict[str, dict[str, int]],
    settings: Settings,
    round_no: int = 0,
) -> list[Doc]:
    """Pick induction_examples: all docs at first; later, docs uncovered or covered only by generic concepts."""
    rng = random.Random(1000 + round_no)
    if not concepts:
        pool = list(docs)
    else:
        n = max(1, len(docs))
        specific = [c.id for c in concepts
                    if sum(matches.get(c.id, {}).values()) / n < settings.generic_threshold]
        pool = [d for d in docs if not any(matches.get(cid, {}).get(d.id, 0) for cid in specific)]
    if len(pool) > settings.max_examples_per_round:
        pool = rng.sample(pool, settings.max_examples_per_round)
    return pool


# ---------- process 2: model_1 extract ----------
def extract_quotes(docs: list[Doc], settings: Settings) -> dict[str, list[str]]:
    """quotes_1: verbatim excerpts per doc. Non-verbatim quotes are rejected."""
    by_id = {d.id: d for d in docs}

    def run(batch: list[Doc]) -> dict[str, list[str]]:
        payload = json.dumps([{"id": d.id, "text": _clip(d.text)} for d in batch], ensure_ascii=False)
        out = call_model(P.EXTRACT_SYSTEM,
                         P.EXTRACT_PROMPT.format(n=settings.quotes_per_doc, docs=payload,
                                                 seed_clause=P.seed_clause(settings.seed)),
                         P.EXTRACT_SCHEMA, settings.model_1)
        res: dict[str, list[str]] = {}
        for r in out.get("results", []):
            d = by_id.get(str(r.get("id")))
            if d is None:
                continue
            text_n = _norm_ws(d.text)
            qs = [q.strip() for q in r.get("quotes", []) if isinstance(q, str) and q.strip()]
            res[d.id] = [q for q in qs if _norm_ws(q) in text_n][: settings.quotes_per_doc]
        return res

    merged: dict[str, list[str]] = {}
    for part in parallel_map(run, batched(docs, settings.batch_size), settings.parallel_calls):
        merged.update(part)
    return {d.id: merged.get(d.id, []) for d in docs}


# ---------- process 2: model_1 generate ----------
def summarize_bullets(quotes: dict[str, list[str]], settings: Settings) -> dict[str, list[str]]:
    """bullets_1: short general summaries of each doc's quotes."""
    items = [(k, v) for k, v in quotes.items() if v]

    def run(batch: list[tuple[str, list[str]]]) -> dict[str, list[str]]:
        payload = json.dumps([{"id": k, "quotes": v} for k, v in batch], ensure_ascii=False)
        out = call_model(P.BULLET_SYSTEM,
                         P.BULLET_PROMPT.format(n=settings.bullets_per_doc, docs=payload,
                                                seed_clause=P.seed_clause(settings.seed)),
                         P.BULLET_SCHEMA, settings.model_1)
        ids = {k for k, _ in batch}
        res: dict[str, list[str]] = {}
        for r in out.get("results", []):
            if str(r.get("id")) in ids:
                bs = [b.strip(" -•\t") for b in r.get("bullets", []) if isinstance(b, str) and b.strip()]
                res[str(r["id"])] = bs[: settings.bullets_per_doc]
        return res

    merged: dict[str, list[str]] = {}
    for part in parallel_map(run, batched(items, settings.batch_size), settings.parallel_calls):
        merged.update(part)
    return merged


# ---------- process 2: tool_1 compose (pool bullets) ----------
def pool_bullets(bullets: dict[str, list[str]], quotes: dict[str, list[str]]) -> list[Subconcept]:
    """pooled_bullets_1: one flat list across docs, each bullet keeping its provenance."""
    return [Subconcept(doc_id=doc_id, text=b, quotes=quotes.get(doc_id, []))
            for doc_id, bs in bullets.items() for b in bs]


# ---------- process 2: model_3 translate + tool_2 assign ----------
def embed_and_cluster(pooled: list[Subconcept], settings: Settings) -> list[int]:
    embeddings = embed([b.text for b in pooled])          # embeddings_1
    return cluster_bullets(embeddings, settings.min_cluster_size)  # cluster_memberships_1


# ---------- process 2: model_2 generate ----------
def synthesize_concepts(
    pooled: list[Subconcept], labels: list[int], settings: Settings,
    existing: list[Concept], round_no: int,
) -> list[Concept]:
    """proposed_concepts_1: concepts with explicit inclusion criteria and representative examples."""
    groups = group_by_cluster(list(range(len(pooled))), labels)
    groups.sort(key=len, reverse=True)
    groups = groups[: settings.max_concepts_per_round]
    existing_clause = ""
    if existing:
        names = "; ".join(c.name for c in existing)
        existing_clause = f"\nThese concepts already exist; do not repeat them: {names}\n"

    def run(group: list[int]) -> list[Concept]:
        bl = "\n".join(f"[b{i}] {pooled[i].text}" for i in group)
        k = 1 if len(group) < 8 else 2
        out = call_model(P.SYNTH_SYSTEM,
                         P.SYNTH_PROMPT.format(bullets=bl, k=k, seed_clause=P.seed_clause(settings.seed),
                                               existing_clause=existing_clause),
                         P.SYNTH_SCHEMA, settings.model_2)
        res = []
        for c in out.get("concepts", [])[:k]:
            name, crit = str(c.get("name", "")).strip(), str(c.get("criteria", "")).strip()
            if not name or not crit:
                continue
            ex_idx = [int(m) for e in c.get("example_ids", []) for m in re.findall(r"\d+", str(e))]
            ex_idx = [i for i in ex_idx if i in group] or group[:3]
            subs = [pooled[i] for i in group]
            examples = []
            for i in ex_idx[:4]:
                ex = pooled[i].quotes[0] if pooled[i].quotes else pooled[i].text
                if ex not in examples:
                    examples.append(ex)
            res.append(Concept(name=name[:120], criteria=crit[:1000], examples=examples,
                               subconcepts=subs, origin="induced", round=round_no))
        return res

    proposals: list[Concept] = []
    for part in parallel_map(run, groups, settings.parallel_calls):
        proposals.extend(part)
    return proposals[: settings.max_concepts_per_round]


# ---------- process 2: tool_1 compose (accumulate concepts) ----------
def merge_concepts(existing: list[Concept], proposed: list[Concept]) -> list[Concept]:
    """concepts_2 = concepts_1 + new, de-duplicated by normalised name."""
    seen = {_norm_ws(c.name) for c in existing}
    out = list(existing)
    for c in proposed:
        key = _norm_ws(c.name)
        if key not in seen:
            seen.add(key)
            out.append(c)
    return out
