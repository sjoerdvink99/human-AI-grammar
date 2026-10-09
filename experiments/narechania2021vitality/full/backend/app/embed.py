"""model_1 and model_2: document embeddings produced through `llm.complete_json`.

The design calls for a transformer document-embedding model (model_1) and a
word-embedding model (model_2). Only a text LLM is available, so both are
realised as *facet embeddings*: the model scores text against a fixed list of
research facets, and the score vector is the embedding.

- model_1 (specter): one vector per document, from the full title + abstract.
- model_2 (glove): one vector per vocabulary word; a document vector is the
  average of its words' vectors (bag-of-words, as with averaged GloVe vectors).
"""
from __future__ import annotations

import re
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from typing import Callable, Sequence

import numpy as np

from .llm import LLMError, complete_json

FACETS: list[str] = [
    "information visualization techniques",
    "scientific / volume / flow visualization",
    "visual analytics systems and workflows",
    "graph and network visualization",
    "geospatial and map visualization",
    "time-series and temporal data",
    "text and document visualization",
    "high-dimensional data and dimensionality reduction",
    "uncertainty visualization",
    "perception and cognition of visual encodings",
    "color and visual design",
    "user studies and empirical evaluation",
    "interaction techniques",
    "immersive / VR / AR environments",
    "mobile, large display, or physical visualization",
    "storytelling, communication and narrative",
    "machine learning model interpretation (explainable AI)",
    "deep learning methods used in the work",
    "natural language interfaces and LLMs",
    "visualization recommendation and automated design",
    "visualization grammars, toolkits and software",
    "data wrangling, provenance and data quality",
    "collaboration and social aspects",
    "education, literacy and accessibility",
    "rendering and lighting",
    "geometry processing and meshes",
    "animation, simulation and physics",
    "shape modeling, 3D reconstruction and capture",
    "images, video and computational photography",
    "point clouds and scientific simulation data",
    "biology, medicine and health applications",
    "sports, urban, social media and other domain applications",
    "performance, GPU and scalability",
    "topology and mathematical analysis",
    "surveys, theory and design spaces",
    "human-AI collaboration and mixed-initiative systems",
]
DIM = len(FACETS)
MAX_SCORE = 9

_FACET_LIST = "\n".join(f"{i}. {f}" for i, f in enumerate(FACETS))

SPECTER_SYSTEM = (
    "You are a document embedding model for scientific papers. You read a paper's title "
    "and abstract and output how strongly it relates to each of a fixed list of research facets. "
    "Answer with JSON only."
)

GLOVE_SYSTEM = (
    "You are a word embedding model. For each single word you output how strongly the word, "
    "on its own and without context, is associated with each of a fixed list of research facets. "
    "Generic words get all zeros. Answer with JSON only."
)


def _specter_prompt(docs: Sequence[tuple[str, str]]) -> str:
    body = "\n\n".join(f"[{doc_id}]\n{text}" for doc_id, text in docs)
    return (
        f"Facets (index. name):\n{_FACET_LIST}\n\n"
        f"For every paper below, give an integer 0-{MAX_SCORE} per facet (0 = unrelated, "
        f"{MAX_SCORE} = central topic). Output a JSON object mapping each paper id to a list of "
        f"exactly {DIM} integers in facet order. No other text.\n\nPapers:\n\n{body}"
    )


def _glove_prompt(words: Sequence[str]) -> str:
    return (
        f"Facets (index. name):\n{_FACET_LIST}\n\n"
        f"For every word below, give an integer 0-{MAX_SCORE} per facet. Output a JSON object "
        f"mapping each word to a list of exactly {DIM} integers in facet order. No other text.\n\n"
        f"Words: {', '.join(words)}"
    )


def _validate(raw: object, keys: Sequence[str]) -> dict[str, np.ndarray]:
    """Keep only well-formed vectors: right keys, length DIM, values in range."""
    out: dict[str, np.ndarray] = {}
    if not isinstance(raw, dict):
        return out
    for k in keys:
        v = raw.get(k)
        if isinstance(v, list) and len(v) == DIM and all(isinstance(x, (int, float)) for x in v):
            out[k] = np.clip(np.asarray(v, dtype=np.float32), 0, MAX_SCORE)
    return out


def _batched_vectors(
    items: Sequence[tuple[str, str]],
    make_prompt: Callable[[Sequence[tuple[str, str]]], str],
    system: str,
    batch: int,
    workers: int,
    log: Callable[[str], None] = print,
) -> dict[str, np.ndarray]:
    result: dict[str, np.ndarray] = {}
    pending = list(items)
    for attempt in range(3):
        if not pending:
            break
        batches = [pending[i : i + batch] for i in range(0, len(pending), batch)]

        def run(b: Sequence[tuple[str, str]]) -> dict[str, np.ndarray]:
            try:
                return _validate(complete_json(make_prompt(b), system=system), [k for k, _ in b])
            except LLMError as e:
                log(f"  batch failed: {e}")
                return {}

        with ThreadPoolExecutor(workers) as pool:
            for i, got in enumerate(pool.map(run, batches)):
                result.update(got)
                log(f"  attempt {attempt + 1}: batch {i + 1}/{len(batches)} -> {len(got)} vectors")
        pending = [it for it in pending if it[0] not in result]
    if pending:
        log(f"  {len(pending)} items without a vector after retries; using zeros")
        for k, _ in pending:
            result[k] = np.zeros(DIM, dtype=np.float32)
    return result


# ---------------------------------------------------------------- model_1

def specter_embed(
    docs: Sequence[tuple[str, str]], *, batch: int = 20, workers: int = 4, log: Callable[[str], None] = print
) -> np.ndarray:
    """model_1 translate: (id, title+abstract) -> N x DIM document embeddings."""
    vecs = _batched_vectors(docs, _specter_prompt, SPECTER_SYSTEM, batch, workers, log)
    return np.stack([vecs[k] for k, _ in docs]).astype(np.float32)


# ---------------------------------------------------------------- model_2

STOPWORDS = set(
    """a about above after again against all also am an and any are as at be because been before being
    below between both but by can could did do does doing down during each few for from further had has
    have having he her here hers him his how i if in into is it its itself just me more most my no nor not
    now of off on once only or other our ours out over own same she should so some such than that the
    their theirs them then there these they this those through to too under until up very was we were what
    when where which while who whom why will with would you your yours paper papers approach approaches
    method methods propose proposed present presents show shows using use used based results result new
    work study studies however well first two one three many several different via existing allow allows
    provide provides within across among make makes made thus often may including include includes
    furthermore moreover therefore although whether either neither enable enables""".split()
)
TOKEN = re.compile(r"[a-z][a-z\-]{2,}")


def tokenize(text: str) -> list[str]:
    return [t.strip("-") for t in TOKEN.findall(text.lower()) if t.strip("-") not in STOPWORDS]


def build_vocabulary(texts: Sequence[str], size: int = 600, min_df: int = 3) -> list[str]:
    df: Counter[str] = Counter()
    for t in texts:
        df.update(set(tokenize(t)))
    max_df = 0.5 * len(texts)
    words = [w for w, c in df.most_common() if min_df <= c <= max_df]
    return words[:size]


def word_vectors(
    words: Sequence[str], *, batch: int = 80, workers: int = 4, log: Callable[[str], None] = print
) -> dict[str, np.ndarray]:
    """model_2: one vector per vocabulary word."""
    return _batched_vectors([(w, w) for w in words], lambda b: _glove_prompt([w for w, _ in b]), GLOVE_SYSTEM, batch, workers, log)


def glove_embed(texts: Sequence[str], vectors: dict[str, np.ndarray]) -> np.ndarray:
    """Average the word vectors of each text's in-vocabulary tokens."""
    out = np.zeros((len(texts), DIM), dtype=np.float32)
    for i, t in enumerate(texts):
        vs = [vectors[w] for w in tokenize(t) if w in vectors]
        if vs:
            out[i] = np.mean(vs, axis=0)
    return out
