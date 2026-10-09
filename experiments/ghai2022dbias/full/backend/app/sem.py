"""tool_2 train (structural equation model fitting) and tool_3 evaluate (BIC fit scoring).

Linear SEM on standardized data: each node z_v = sum_p beta_pv * z_p + e_v.
Edge weight = standardized coefficient beta_pv. Undirected edges are not fitted.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from .graph import CausalModel


def standardize(enc: pd.DataFrame) -> tuple[pd.DataFrame, pd.Series, pd.Series]:
    mu = enc.mean()
    sd = enc.std(ddof=0).replace(0, 1.0)
    return (enc - mu) / sd, mu, sd


def _ols(z: pd.DataFrame, target: str, parents: list[str]) -> tuple[np.ndarray, np.ndarray]:
    y = z[target].to_numpy()
    if not parents:
        return np.array([]), y.copy()
    X = z[parents].to_numpy()
    beta, *_ = np.linalg.lstsq(X, y, rcond=None)
    return beta, y - X @ beta


def fit_sem(model: CausalModel, enc: pd.DataFrame) -> CausalModel:
    """Return a copy of the model with every directed edge weighted (causal_graph -> causal_model)."""
    z, _, _ = standardize(enc)
    out = model.copy()
    for v in out.nodes:
        parents = out.parents(v)
        beta, _ = _ols(z, v, parents)
        coef = dict(zip(parents, beta))
        for e in out.edges:
            if e.directed and e.target == v:
                e.weight = round(float(coef[e.source]), 4)
            elif not e.directed:
                e.weight = None
    return out


def bic(model: CausalModel, enc: pd.DataFrame) -> float:
    """Gaussian BIC of the directed part of the model (lower is better)."""
    z, _, _ = standardize(enc)
    n = len(z)
    total = 0.0
    for v in model.nodes:
        parents = model.parents(v)
        _, resid = _ols(z, v, parents)
        rss = max(float(resid @ resid), 1e-9)
        total += n * np.log(rss / n) + (len(parents) + 1) * np.log(n)
    return round(float(total), 3)


def fit_single_edge(model: CausalModel, enc: pd.DataFrame, source: str, target: str) -> float:
    """Coefficient a new edge source->target would get when regressed with the target's other parents."""
    z, _, _ = standardize(enc)
    parents = [p for p in model.parents(target) if p != source] + [source]
    beta, _ = _ols(z, target, parents)
    return round(float(beta[-1]), 4)
