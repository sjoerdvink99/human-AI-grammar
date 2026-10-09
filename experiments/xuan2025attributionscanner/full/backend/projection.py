"""tool_2: dimensionality reduction. [tool_2 translate] weighted_features -> positions."""
from __future__ import annotations

import numpy as np


def project_umap(weighted_features: np.ndarray, seed: int = 0) -> np.ndarray:
    import umap  # imported lazily: numba start-up is slow

    pos = umap.UMAP(n_neighbors=20, min_dist=0.15, metric="cosine", random_state=seed, n_jobs=1,
                    compatibility_layout=True).fit_transform(weighted_features)
    pos = pos - pos.min(0)
    return (pos / np.clip(pos.max(0), 1e-8, None)).astype(np.float32)  # normalised to [0, 1]^2
