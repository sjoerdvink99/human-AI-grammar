"""tool_2: hierarchical density-based clustering (HDBSCAN) of bullet embeddings."""
from __future__ import annotations

import numpy as np
from sklearn.cluster import HDBSCAN


def cluster_bullets(embeddings: np.ndarray, min_cluster_size: int = 3) -> list[int]:
    """Assign a cluster label to every bullet (-1 = noise).

    If HDBSCAN finds no cluster at all (small data), every bullet is put in cluster 0
    so concept synthesis still has material to work from.
    """
    n = len(embeddings)
    if n == 0:
        return []
    if n < max(2, min_cluster_size):
        return [0] * n
    labels = HDBSCAN(min_cluster_size=max(2, min_cluster_size), metric="euclidean").fit_predict(embeddings)
    labels = [int(x) for x in labels]
    if all(x == -1 for x in labels):
        return [0] * n
    return labels


def group_by_cluster(items: list, labels: list[int], max_noise_group: int = 12) -> list[list]:
    """Group items by label. Noise bullets form one extra group (capped) so they are not lost."""
    groups: dict[int, list] = {}
    for it, lab in zip(items, labels):
        groups.setdefault(lab, []).append(it)
    out = [g for lab, g in sorted(groups.items()) if lab != -1]
    if -1 in groups and len(groups[-1]) >= 2:
        noise = groups[-1]
        for i in range(0, len(noise), max_noise_group):
            out.append(noise[i:i + max_noise_group])
    return out
