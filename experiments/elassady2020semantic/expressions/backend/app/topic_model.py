"""model_2 train: a seed-guided NMF topic model, mirrored onto the concept hierarchy.

One guided topic per concept node with words (seeded by weighted_keywords) plus a few
unguided topics that absorb the rest of the corpus. Guidance strength `alpha` pulls each
guided topic's word distribution towards its seed weights and away from other topics' seeds.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .corpus import Corpus
from .hierarchy import walk


@dataclass
class TopicModel:
    topic_ids: list[str]  # concept node id, or "free{i}"
    W: np.ndarray  # docs x K
    H: np.ndarray  # K x V
    alpha: float
    n_free: int

    @property
    def theta(self) -> np.ndarray:
        """Document-topic weights, scale-corrected (W * topic mass) and row-normalised."""
        t = self.W * self.H.sum(1)[None, :]  # H rows sum to 1 after training
        return t / (t.sum(1, keepdims=True) + 1e-12)

    @property
    def doc_topic(self) -> np.ndarray:
        return self.theta.argmax(1)


def train_guided_nmf(corpus: Corpus, weighted: dict[str, dict[str, float]], alpha: float = 0.4, n_free: int = 2, iters: int = 120, seed: int = 0) -> TopicModel:
    X = corpus.tfidf
    n, V = X.shape
    guided = list(weighted)
    K = len(guided) + n_free
    rng = np.random.default_rng(seed)
    S = np.zeros((K, V))
    for k, nid in enumerate(guided):
        for w, wt in weighted[nid].items():
            if w in corpus.word_index:
                S[k, corpus.word_index[w]] = wt
    seeded_any = S[: len(guided)].sum(0) > 0
    S_norm = S / (S.sum(1, keepdims=True) + 1e-12)

    g = len(guided)
    # Guided topics start from their seed weights, free topics from random word distributions.
    H = np.empty((K, V))
    H[:g] = 0.5 * S_norm[:g] + 0.5 / V
    H[g:] = rng.random((n_free, V))
    H /= H.sum(1, keepdims=True)
    W = np.asarray(X @ H.T) + 1e-6
    other = (S[:g] == 0) & seeded_any[None, :]
    eps = 1e-10
    for _ in range(iters):
        W *= np.asarray(X @ H.T) / (W @ (H @ H.T) + eps)
        H *= np.asarray((X.T @ W).T) / ((W.T @ W) @ H + eps)
        # keep topic rows on the simplex (W absorbs the scale) so topics stay comparable
        s = H.sum(1, keepdims=True) + eps
        H /= s
        W *= s.T
        pull = alpha * 0.05  # per-iteration guidance
        if alpha > 0 and g:
            # pull each guided topic towards its seed weights ...
            H[:g] = (1 - pull) * H[:g] + pull * S_norm[:g]
            # ... and push seed words down in other concepts' topics and in free topics
            Hg = H[:g]
            Hg[other] *= 1 - pull
            H[g:, seeded_any] *= 1 - pull
            H /= H.sum(1, keepdims=True) + eps
    topic_ids = guided + [f"free{i}" for i in range(n_free)]
    return TopicModel(topic_ids=topic_ids, W=W, H=H, alpha=alpha, n_free=n_free)


def _top_words(corpus: Corpus, row: np.ndarray, k: int = 10) -> list[dict]:
    order = np.argsort(-row)[:k]
    mx = row[order[0]] if len(order) and row[order[0]] > 0 else 1.0
    return [{"word": corpus.vocab[i], "weight": round(float(row[i] / mx), 4)} for i in order]


def topic_hierarchy(corpus: Corpus, tm: TopicModel, concept_root: dict) -> dict:
    """Mirror the concept hierarchy: each concept node becomes a topic node; parents aggregate."""
    n_docs = tm.W.shape[0]
    assign = tm.doc_topic
    k_of = {tid: k for k, tid in enumerate(tm.topic_ids)}

    def build(node: dict) -> dict:
        children = [build(c) for c in node["children"]]
        k = k_of.get(node["id"])
        own = int((assign == k).sum()) if k is not None else 0
        topics = ([k] if k is not None else []) + [t for c in children for t in c["_topics"]]
        row = tm.H[topics].sum(0) if topics else np.zeros(tm.H.shape[1])
        count = own + sum(c["doc_count"] for c in children)
        return {
            "id": f"t_{node['id']}",
            "concept_id": node["id"],
            "name": node["name"],
            "guided": k is not None,
            "top_words": _top_words(corpus, row),
            "own_doc_count": own,
            "doc_count": count,
            "share": round(count / n_docs, 4),
            "children": children,
            "_topics": topics,
        }

    root = build(concept_root)
    for i in range(tm.n_free):
        k = k_of[f"free{i}"]
        tw = _top_words(corpus, tm.H[k])
        c = int((assign == k).sum())
        root["children"].append({
            "id": f"t_free{i}", "concept_id": None, "name": "Other: " + ", ".join(w["word"] for w in tw[:3]),
            "guided": False, "top_words": tw, "own_doc_count": c, "doc_count": c, "share": round(c / n_docs, 4),
            "children": [], "_topics": [k],
        })
    root["doc_count"] = n_docs
    root["share"] = 1.0
    root["name"] = "All documents"
    root["_topics"] = list(range(len(tm.topic_ids)))
    return root


def topic_indices(topic_root: dict, topic_node_id: str) -> list[int]:
    for n in walk(topic_root):
        if n["id"] == topic_node_id:
            return n["_topics"]
    raise KeyError(topic_node_id)


def public(topic_root: dict) -> dict:
    """Strip internal fields for the API."""
    return {k: ([public(c) for c in v] if k == "children" else v) for k, v in topic_root.items() if not k.startswith("_")}
