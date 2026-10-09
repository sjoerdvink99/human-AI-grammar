"""Process 1, steps before the concept hierarchy exists.

tool_1 extract   -> corpus_keywords
model_1 extract  -> seed_concepts
tool_2 expand    -> concept_vectors
tool_1 evaluate  -> descriptor_scores
"""
from __future__ import annotations

import random
import re

import numpy as np

from .corpus import Corpus
from .llm import ModelError, call_model


# ---- tool_1 extract ---------------------------------------------------------------
def extract_corpus_keywords(corpus: Corpus, n: int = 150) -> list[dict]:
    """Top terms of the corpus by summed TF-IDF weight."""
    total = np.asarray(corpus.tfidf.sum(0)).ravel()
    order = np.argsort(-total)[:n]
    top = total[order[0]] if len(order) else 1.0
    return [
        {"word": corpus.vocab[i], "score": round(float(total[i] / top), 4), "df": int(corpus.df[i])}
        for i in order
    ]


# ---- model_1 extract --------------------------------------------------------------
SEED_PROMPT = """You help an analyst build a concept hierarchy that will guide a topic model.

Below are the most salient keywords of a document collection and a few sample documents.
Identify {n} distinct, high-level concepts (themes) that the collection is about.
For each concept give a short name (1-3 words), a one-sentence description, and 3-6 seed words.
Seed words MUST be copied exactly from the keyword list. Do not reuse a seed word in two concepts.
Prefer specific, content-bearing seed words that clearly signal the concept; avoid generic words
(such as "information", "number", "true", "help", "thanks") that could appear in any document.

KEYWORDS:
{keywords}

SAMPLE DOCUMENTS:
{samples}

Answer with JSON only, no prose, in exactly this shape:
{{"concepts": [{{"name": "...", "description": "...", "seed_words": ["...", "..."]}}]}}"""


def build_seed_prompt(corpus: Corpus, keywords: list[dict], n_concepts: int) -> str:
    rng = random.Random(0)
    sample = rng.sample(corpus.documents, min(8, len(corpus.documents)))
    snippets = "\n".join(f"- {re.sub(r'\s+', ' ', d['text'])[:280]}" for d in sample)
    return SEED_PROMPT.format(
        n=n_concepts, keywords=", ".join(k["word"] for k in keywords), samples=snippets
    )


def validate_seed_concepts(raw: dict, corpus: Corpus, keywords: list[dict]) -> list[dict]:
    """Seed words must be corpus keywords (or at least vocabulary words); unique across concepts."""
    allowed = {k["word"] for k in keywords}
    used: set[str] = set()
    out = []
    for c in raw.get("concepts", []) if isinstance(raw, dict) else []:
        name = str(c.get("name", "")).strip()[:40]
        words = []
        for w in c.get("seed_words", []) or []:
            w = str(w).strip().lower()
            # Keywords are preferred; other in-vocabulary words are tolerated, anything else dropped.
            if w in used or not (w in allowed or corpus.has(w)):
                continue
            words.append(w)
            used.add(w)
        if name and len(words) >= 2:
            out.append({"name": name, "description": str(c.get("description", ""))[:200], "seed_words": words[:8]})
    return out[:15]


def extract_seed_concepts(corpus: Corpus, keywords: list[dict], n_concepts: int = 8) -> list[dict]:
    prompt = build_seed_prompt(corpus, keywords, n_concepts)
    concepts = validate_seed_concepts(call_model(prompt), corpus, keywords)
    if not concepts:
        raise ModelError("The model returned no usable concepts (seed words must be corpus keywords).")
    return concepts


# ---- tool_2 expand ----------------------------------------------------------------
def centroid(corpus: Corpus, words: list[str]) -> np.ndarray:
    vs = [corpus.vec(w) for w in words if corpus.has(w)]
    if not vs:
        return np.zeros(corpus.embeddings.shape[1], dtype=np.float32)
    c = np.mean(vs, axis=0)
    return c / (np.linalg.norm(c) + 1e-9)


def concept_vector(corpus: Corpus, cid: str, name: str, words: list[str], seeds: set[str], description: str = "") -> dict:
    c = centroid(corpus, words)
    return {
        "id": cid,
        "name": name,
        "description": description,
        "words": [
            {"word": w, "sim": round(float(corpus.vec(w) @ c), 4), "seed": w in seeds}
            for w in words
            if corpus.has(w)
        ],
    }


def expand_concepts(corpus: Corpus, seed_concepts: list[dict], per_concept: int = 10) -> list[dict]:
    """Add each concept's nearest vocabulary words (cosine to the seed centroid).

    A candidate word goes to the concept it is most similar to, so concepts stay disjoint.
    """
    min_df = max(3, int(0.002 * len(corpus.documents)))
    eligible = corpus.df >= min_df
    seeds = [[w for w in c["seed_words"] if corpus.has(w)] for c in seed_concepts]
    taken = {w for s in seeds for w in s}
    cents = np.stack([centroid(corpus, s) for s in seeds])
    sims = corpus.embeddings @ cents.T  # V x C
    best = sims.argmax(1)
    expanded: list[list[str]] = [list(s) for s in seeds]
    for ci in range(len(seed_concepts)):
        order = np.argsort(-sims[:, ci])
        for i in order:
            if len(expanded[ci]) >= len(seeds[ci]) + per_concept or sims[i, ci] < 0.55:
                break
            w = corpus.vocab[i]
            if w in taken or not eligible[i] or best[i] != ci:
                continue
            expanded[ci].append(w)
            taken.add(w)
    return [
        concept_vector(corpus, f"c{ci}", c["name"], expanded[ci], set(seeds[ci]), c.get("description", ""))
        for ci, c in enumerate(seed_concepts)
    ]


def revector(corpus: Corpus, concepts: list[dict]) -> list[dict]:
    """Recompute similarities after a human edit of concept_vectors (keeps ids and names)."""
    out = []
    for i, c in enumerate(concepts):
        words = []
        for w in c.get("words", []):
            w = (w["word"] if isinstance(w, dict) else str(w)).strip().lower()
            if corpus.has(w) and w not in words:
                words.append(w)
        seeds = {w["word"] for w in c.get("words", []) if isinstance(w, dict) and w.get("seed")}
        out.append(concept_vector(corpus, c.get("id") or f"c{i}", c.get("name") or f"Concept {i+1}", words, seeds, c.get("description", "")))
    return out


# ---- tool_1 evaluate --------------------------------------------------------------
def score_descriptors(corpus: Corpus, concepts: list[dict]) -> dict[str, float]:
    """How well each concept word describes its concept *in this corpus*:
    relevance (cosine to concept centroid) x salience (log corpus TF-IDF mass)."""
    total = np.asarray(corpus.tfidf.sum(0)).ravel()
    sal = np.log1p(total) / np.log1p(total.max())
    scores: dict[str, float] = {}
    for c in concepts:
        words = [w["word"] for w in c["words"]]
        cen = centroid(corpus, words)
        for w in words:
            rel = max(0.0, float(corpus.vec(w) @ cen))
            scores[w] = round(rel * (0.5 + 0.5 * float(sal[corpus.word_index[w]])), 4)
    return scores
