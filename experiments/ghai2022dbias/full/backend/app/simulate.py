"""tool_5 execute: simulate debiased_dataset from debiased_causal_model.

Only attributes affected by the user's edge edits (targets of changed edges and their
descendants) are regenerated. Each row keeps its own residual (noise term) from the
refined model, so an unchanged structure reproduces the original data exactly.
Nominal attributes (integer codes k) get a latent value k + u with u ~ U(-0.499, 0.499)
(fixed seed) before their residual is taken, and are rounded back to the nearest valid code
afterwards: a shift d of the linear predictor flips about |d| of the rows, like a change of
outcome probability, while d = 0 changes nothing. Numeric attributes are clipped to their
original range.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from .graph import CausalModel
from .sem import standardize

SEED = 1234


def _weights(m: CausalModel) -> dict[tuple[str, str], float]:
    return {(e.source, e.target): float(e.weight or 0.0) for e in m.edges if e.directed}


def changed_nodes(refined: CausalModel, debiased: CausalModel) -> set[str]:
    old, new = _weights(refined), _weights(debiased)
    changed = set()
    for key in set(old) | set(new):
        if abs(old.get(key, 0.0) - new.get(key, 0.0)) > 1e-9:
            changed.add(key[1])
    return changed


def simulate(
    refined: CausalModel, debiased: CausalModel, enc: pd.DataFrame, nominal: list[str]
) -> tuple[pd.DataFrame, list[str]]:
    z, mu, sd = standardize(enc)
    old_w, new_w = _weights(refined), _weights(debiased)

    affected = set()
    for v in changed_nodes(refined, debiased):
        affected.add(v)
        affected |= debiased.descendants(v)

    z_new = z.copy()
    for v in debiased.topological_order():
        if v not in affected:
            continue
        old_pred = sum(old_w[(p, v)] * z[p] for p in refined.parents(v)) if refined.parents(v) else 0.0
        z_v = z[v]
        if v in nominal:
            jitter = np.random.default_rng(SEED + sorted(enc.columns).index(v)).uniform(-0.499, 0.499, len(enc))
            z_v = z_v + jitter / sd[v]
        resid = z_v - old_pred
        new_pred = sum(new_w[(p, v)] * z_new[p] for p in debiased.parents(v)) if debiased.parents(v) else 0.0
        latent = new_pred + resid
        raw_latent = latent * sd[v] + mu[v]
        if v in nominal:
            values = np.rint(raw_latent).clip(enc[v].min(), enc[v].max())
        else:
            values = raw_latent.clip(enc[v].min(), enc[v].max())
        z_new[v] = (values - mu[v]) / sd[v]

    out = z_new * sd + mu
    for c in enc.columns:
        if c not in affected:
            out[c] = enc[c]  # exact copy, avoids float round-trip noise
    return out, sorted(affected)
