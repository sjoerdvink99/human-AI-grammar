"""tool_7 translate (data side): turn a focus selection into chart-ready data for distribution_view."""
from __future__ import annotations

import numpy as np
import pandas as pd


def _hist(x: np.ndarray, edges: np.ndarray) -> list[int]:
    counts, _ = np.histogram(x, bins=edges)
    return counts.tolist()


def distribution(df: pd.DataFrame, types: dict[str, str], focus: dict) -> dict:
    if focus.get("kind") == "node":
        c = focus["node"]
        if c not in df.columns:
            raise ValueError(f"Unknown variable {c}.")
        if types[c] == "categorical":
            vc = df[c].astype(str).value_counts().sort_index()
            return {"chart": "bars", "title": c, "labels": vc.index.tolist(), "counts": vc.tolist()}
        x = df[c].to_numpy(dtype=float)
        edges = np.histogram_bin_edges(x, bins=20)
        return {
            "chart": "histogram",
            "title": c,
            "edges": edges.tolist(),
            "counts": _hist(x, edges),
            "stats": {"mean": float(x.mean()), "sd": float(x.std()), "min": float(x.min()), "max": float(x.max())},
        }

    if focus.get("kind") == "edge":
        s, t = focus["source"], focus["target"]
        if s not in df.columns or t not in df.columns:
            raise ValueError("Unknown edge endpoints.")
        ts, tt = types[s], types[t]
        title = f"{s} → {t}"
        if ts == "numeric" and tt == "numeric":
            sample = df[[s, t]].sample(min(500, len(df)), random_state=0)
            r = float(np.corrcoef(df[s], df[t])[0, 1])
            return {"chart": "scatter", "title": title, "x": s, "y": t, "points": sample.to_numpy().tolist(), "r": r}
        if ts == "categorical" and tt == "numeric":
            x = df[t].to_numpy(dtype=float)
            edges = np.histogram_bin_edges(x, bins=15)
            groups = []
            for g, sub in df.groupby(df[s].astype(str)):
                v = sub[t].to_numpy(dtype=float)
                groups.append({"group": g, "counts": _hist(v, edges), "mean": float(v.mean()), "n": len(v)})
            return {"chart": "grouped_histogram", "title": title, "group_by": s, "variable": t,
                    "edges": edges.tolist(), "groups": groups}
        if tt == "categorical":
            src = df[s].astype(str) if ts == "categorical" else pd.qcut(df[s], 4, duplicates="drop").astype(str)
            ct = pd.crosstab(src, df[t].astype(str), normalize="index")
            return {"chart": "stacked", "title": title, "rows": ct.index.tolist(), "columns": ct.columns.tolist(),
                    "values": ct.to_numpy().round(4).tolist(), "row_var": s, "col_var": t}
    raise ValueError("Focus must be a node or an edge.")
