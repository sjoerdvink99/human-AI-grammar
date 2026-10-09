"""tool_6: semi-supervised label propagation.

[tool_6 evaluate] propagate_spuriousness: slice_annotations (+ slice positions in
weighted-feature space) -> spuriousness_scores, one probability per slice.

Label spreading (Zhou et al. style) on a symmetric kNN graph whose nodes are slices
(centroids of their attribution-weighted features). Core = class 0, spurious = class 1;
"mislabeled" annotations are not evidence about spuriousness and are left unlabeled.
Annotated slices are clamped to their annotation (expert overrides win).
"""
from __future__ import annotations

import numpy as np

PRIOR = 0.5          # score of a slice with no propagated evidence
PRIOR_MASS = 0.15    # how much evidence is needed to move away from the prior


def slice_centroids(weighted_features: np.ndarray, memberships: np.ndarray) -> np.ndarray:
    s = int(memberships.max()) + 1
    c = np.stack([weighted_features[memberships == i].mean(0) for i in range(s)])
    return c / np.linalg.norm(c, axis=1, keepdims=True)


def propagate_spuriousness(centroids: np.ndarray, annotations: dict[int, str],
                           k: int = 4, alpha: float = 0.9) -> np.ndarray:
    n = len(centroids)
    sim = centroids @ centroids.T
    dist = np.clip(1 - sim, 0, None)
    np.fill_diagonal(dist, np.inf)
    k = min(k, n - 1)
    sigma = np.median(np.sort(dist, axis=1)[:, :k]) + 1e-8
    w = np.zeros((n, n))
    for i in range(n):
        nn_ = np.argsort(dist[i])[:k]
        w[i, nn_] = np.exp(-dist[i, nn_] / sigma)
    w = np.maximum(w, w.T)
    deg = w.sum(1)
    dm = 1 / np.sqrt(np.clip(deg, 1e-12, None))
    s = dm[:, None] * w * dm[None, :]
    y = np.zeros((n, 2))
    for sl, lab in annotations.items():
        if lab == "core":
            y[sl, 0] = 1
        elif lab == "spurious":
            y[sl, 1] = 1
    f = np.linalg.solve(np.eye(n) - alpha * s, (1 - alpha) * y)
    f = f / max(f.max(), 1e-12)  # scale so the strongest evidence is 1
    scores = (f[:, 1] + PRIOR * PRIOR_MASS) / (f.sum(1) + PRIOR_MASS)
    for sl, lab in annotations.items():
        if lab == "core":
            scores[sl] = 0.0
        elif lab == "spurious":
            scores[sl] = 1.0
    return scores.astype(np.float32)
