"""tool_7 translate: chart-ready summaries (the frontend draws them as SVG).

focus_1 -> distribution_view_1: a node's distribution, or an edge's relationship,
for the original and (if present) the debiased dataset.
"""
from __future__ import annotations

import numpy as np
import pandas as pd


def node_distribution(col: str, original: pd.DataFrame, debiased: pd.DataFrame | None, nominal: list[str]) -> dict:
    out: dict = {"kind": "node", "attribute": col}
    if col in nominal:
        cats = sorted(original[col].astype(str).unique().tolist())
        out["type"] = "categorical"
        out["bins"] = cats
        out["original"] = [int((original[col].astype(str) == c).sum()) for c in cats]
        if debiased is not None:
            out["debiased"] = [int((debiased[col].astype(str) == c).sum()) for c in cats]
    else:
        vals = pd.to_numeric(original[col]).to_numpy(dtype=float)
        edges = np.histogram_bin_edges(vals, bins=20)
        out["type"] = "numeric"
        out["bins"] = [f"{edges[i]:.3g}–{edges[i + 1]:.3g}" for i in range(len(edges) - 1)]
        out["edges"] = edges.round(4).tolist()
        out["original"] = np.histogram(vals, bins=edges)[0].tolist()
        if debiased is not None:
            dv = np.clip(pd.to_numeric(debiased[col]).to_numpy(dtype=float), edges[0], edges[-1])
            out["debiased"] = np.histogram(dv, bins=edges)[0].tolist()
    return out


def _source_bins(original: pd.DataFrame, source: str, nominal: list[str]):
    if source in nominal:
        keys = sorted(original[source].astype(str).unique().tolist())
        return keys, lambda df: df[source].astype(str)
    vals = pd.to_numeric(original[source]).to_numpy(dtype=float)
    qs = np.unique(np.quantile(vals, np.linspace(0, 1, 9)))
    if len(qs) < 2:
        qs = np.array([vals.min(), vals.max() + 1e-9])
    labels = [f"{qs[i]:.3g}–{qs[i + 1]:.3g}" for i in range(len(qs) - 1)]

    def assign(df):
        v = pd.to_numeric(df[source]).to_numpy(dtype=float)
        idx = np.clip(np.searchsorted(qs, v, side="right") - 1, 0, len(labels) - 1)
        return pd.Series([labels[i] for i in idx], index=df.index)

    return labels, assign


def edge_relationship(
    source: str, target: str, original: pd.DataFrame, debiased: pd.DataFrame | None, nominal: list[str], categories: dict
) -> dict:
    """Mean of target (or share of its top category) per bin of source."""
    keys, assign = _source_bins(original, source, nominal)
    if target in nominal:
        cats = [str(c) for c in categories[target]]
        top = cats[-1]
        measure = f"share {target} = {top}"
        tval = lambda df: (df[target].astype(str) == top).astype(float)
    else:
        measure = f"mean {target}"
        tval = lambda df: pd.to_numeric(df[target]).astype(float)

    def summarize(df: pd.DataFrame) -> list[float | None]:
        groups = assign(df)
        t = tval(df)
        res = []
        for k in keys:
            m = groups == k
            res.append(round(float(t[m].mean()), 4) if m.any() else None)
        return res

    out = {
        "kind": "edge",
        "source": source,
        "target": target,
        "type": "relationship",
        "measure": measure,
        "bins": keys,
        "counts": [int((assign(original) == k).sum()) for k in keys],
        "original": summarize(original),
    }
    if debiased is not None:
        out["debiased"] = summarize(debiased)
    return out
