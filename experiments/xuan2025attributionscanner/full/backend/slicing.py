"""tool_3: clustering. [tool_3 assign] positions -> slice_memberships."""
from __future__ import annotations

import numpy as np
from sklearn.cluster import KMeans


def assign_slices(positions: np.ndarray, k: int = 16, seed: int = 0) -> np.ndarray:
    k = max(2, min(k, len(positions) // 5))
    km = KMeans(n_clusters=k, n_init=10, random_state=seed).fit(positions)
    # renumber slices left-to-right/top-to-bottom for stable, readable ids
    order = np.lexsort((km.cluster_centers_[:, 0], np.round(km.cluster_centers_[:, 1] * 4)))
    remap = np.empty(k, np.int64)
    remap[order] = np.arange(k)
    return remap[km.labels_]
