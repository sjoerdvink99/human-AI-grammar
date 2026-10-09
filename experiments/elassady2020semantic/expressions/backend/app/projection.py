"""tool_3 translate: word_embeddings -> word_positions (2D)."""
from __future__ import annotations

import numpy as np

from .corpus import Corpus

METHODS = ("tsne", "pca", "mds", "concept_lda")


def project_words(corpus: Corpus, words: list[str], labels: list[str | None], method: str = "tsne") -> list[dict]:
    if method not in METHODS:
        raise ValueError(f"unknown projection method {method}")
    X = np.stack([corpus.vec(w) for w in words]).astype(np.float64)
    n = len(words)
    if n < 4:
        Y = np.c_[np.arange(n), np.zeros(n)]
    elif method == "pca":
        from sklearn.decomposition import PCA

        Y = PCA(n_components=2, random_state=0).fit_transform(X)
    elif method == "tsne":
        from sklearn.manifold import TSNE

        Y = TSNE(n_components=2, perplexity=max(5, min(30, n // 4)), init="pca", random_state=0, metric="cosine").fit_transform(X)
    elif method == "mds":
        from sklearn.manifold import MDS

        D = np.clip(1 - X @ X.T, 0, 2)
        Y = MDS(n_components=2, dissimilarity="precomputed", random_state=0, n_init=1, normalized_stress="auto").fit_transform(D)
    else:  # concept_lda: supervised projection that separates concepts
        from sklearn.decomposition import PCA
        from sklearn.discriminant_analysis import LinearDiscriminantAnalysis

        mask = np.array([lab is not None for lab in labels])
        classes = {lab for lab in labels if lab is not None}
        if len(classes) >= 3 and mask.sum() > len(classes):
            lda = LinearDiscriminantAnalysis(n_components=2, solver="eigen", shrinkage="auto")
            lda.fit(X[mask], np.array(labels, dtype=object)[mask].astype(str))
            Y = lda.transform(X)
        else:
            Y = PCA(n_components=2, random_state=0).fit_transform(X)

    Y = Y - Y.min(0)
    Y = Y / (Y.max(0) + 1e-9)
    return [{"word": w, "x": round(float(x), 4), "y": round(float(y), 4)} for w, (x, y) in zip(words, Y)]
