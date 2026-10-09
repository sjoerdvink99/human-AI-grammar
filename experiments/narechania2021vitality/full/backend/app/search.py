"""tool_6 match: similarity search over the vector index."""
from __future__ import annotations

from typing import Literal

import numpy as np
from pydantic import BaseModel, Field

from .store import VectorIndex


class SimilaritySettings(BaseModel):
    """similarity_settings_1: embedding method, search dimensionality, number of results."""

    method: Literal["specter", "glove"] = "specter"
    dims: Literal["nD", "2D"] = "nD"
    k: int = Field(25, ge=1, le=200)


def match_seeds(index: VectorIndex, seed_ids: list[int], s: SimilaritySettings) -> list[tuple[int, float]]:
    """Distances from the seed paper's embedding, or from the average of several seeds."""
    exclude = set(seed_ids)
    if s.dims == "2D":
        return index.query_2d(index.xy[seed_ids].mean(axis=0), s.k, exclude)
    return index.query_nd(index.raw[seed_ids].mean(axis=0), s.k, exclude)


def match_vector(index: VectorIndex, query: np.ndarray, k: int) -> list[tuple[int, float]]:
    return index.query_nd(query, k, set())
