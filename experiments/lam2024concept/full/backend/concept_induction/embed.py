"""model_3: embedding model (translate bullets -> vectors)."""
from __future__ import annotations

import os
import threading

import numpy as np

_lock = threading.Lock()
_model = None
EMBED_MODEL = os.environ.get("CI_EMBED_MODEL", "BAAI/bge-small-en-v1.5")


def _fastembed(texts: list[str]) -> np.ndarray:
    global _model
    with _lock:
        if _model is None:
            from fastembed import TextEmbedding
            _model = TextEmbedding(EMBED_MODEL)
        return np.array(list(_model.embed(texts)), dtype=np.float32)


def _tfidf(texts: list[str]) -> np.ndarray:
    from sklearn.decomposition import TruncatedSVD
    from sklearn.feature_extraction.text import TfidfVectorizer
    x = TfidfVectorizer(stop_words="english").fit_transform(texts)
    k = max(1, min(64, x.shape[1] - 1, len(texts) - 1))
    if k < 2:
        return x.toarray().astype(np.float32)
    return TruncatedSVD(n_components=k, random_state=0).fit_transform(x).astype(np.float32)


def embed(texts: list[str]) -> np.ndarray:
    """Return one L2-normalised vector per text."""
    if not texts:
        return np.zeros((0, 1), dtype=np.float32)
    if os.environ.get("CI_EMBEDDER") == "tfidf":
        v = _tfidf(texts)
    else:
        try:
            v = _fastembed(texts)
        except Exception:  # model download unavailable -> deterministic fallback
            v = _tfidf(texts)
    norms = np.linalg.norm(v, axis=1, keepdims=True)
    norms[norms == 0] = 1
    return v / norms
