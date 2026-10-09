"""tool_7: translate (records -> visual SVG) and execute (table -> export file).

translate_selection  (P3): r1 + r6 + r7  -> r8
translate_metrics    (P5): r12           -> r13
translate_comparison (P6): r17           -> r18
execute_export       (P7): r15 + r19     -> r20
"""
from __future__ import annotations

import html
import io
import json

import numpy as np
import pandas as pd

W, H = 460, 280
M = {"l": 56, "r": 16, "t": 28, "b": 46}
INK, MUTED, GRID = "#1f2933", "#6b7785", "#e4e7eb"
C1, C2 = "#3b6fb6", "#d9822b"


def _esc(s) -> str:
    return html.escape(str(s))


def _svg(body: str, title: str, w=W, h=H) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="100%" '
        f'font-family="system-ui, sans-serif" font-size="11" role="img" aria-label="{_esc(title)}">'
        f'<text x="{M["l"]}" y="16" font-size="12" font-weight="600" fill="{INK}">{_esc(title)}</text>'
        f"{body}</svg>"
    )


def _ticks(lo, hi, n=5):
    if hi == lo:
        hi = lo + 1
    return np.linspace(lo, hi, n)


def _fmt(v):
    v = float(v)
    return f"{v:.0f}" if abs(v) >= 100 else f"{v:.2f}".rstrip("0").rstrip(".")


def _axes(xlo, xhi, ylo, yhi, xlabel, ylabel, xcats=None):
    pw, ph = W - M["l"] - M["r"], H - M["t"] - M["b"]
    sx = lambda v: M["l"] + (v - xlo) / ((xhi - xlo) or 1) * pw
    sy = lambda v: M["t"] + ph - (v - ylo) / ((yhi - ylo) or 1) * ph
    out = []
    for t in _ticks(ylo, yhi):
        y = sy(t)
        out.append(f'<line x1="{M["l"]}" x2="{W - M["r"]}" y1="{y:.1f}" y2="{y:.1f}" stroke="{GRID}"/>')
        out.append(f'<text x="{M["l"] - 6}" y="{y + 3:.1f}" text-anchor="end" fill="{MUTED}">{_fmt(t)}</text>')
    if xcats is None:
        for t in _ticks(xlo, xhi):
            out.append(f'<text x="{sx(t):.1f}" y="{H - M["b"] + 14}" text-anchor="middle" fill="{MUTED}">{_fmt(t)}</text>')
    out.append(f'<text x="{M["l"] + pw / 2}" y="{H - 8}" text-anchor="middle" fill="{INK}">{_esc(xlabel)}</text>')
    out.append(
        f'<text transform="translate(14 {M["t"] + ph / 2}) rotate(-90)" text-anchor="middle" fill="{INK}">{_esc(ylabel)}</text>'
    )
    return "".join(out), sx, sy


def _is_cat(s: pd.Series) -> bool:
    return not pd.api.types.is_numeric_dtype(s) or s.nunique() <= 2


def _bars(labels, values, title, xlabel, ylabel, fmt=_fmt):
    vals = np.asarray(values, float)
    lo, hi = min(0.0, vals.min()), max(0.0, vals.max()) * 1.1 or 1
    axes, _, sy = _axes(0, 1, lo, hi, xlabel, ylabel, xcats=labels)
    pw = W - M["l"] - M["r"]
    bw = pw / max(len(labels), 1)
    out = [axes]
    for i, (lab, v) in enumerate(zip(labels, vals)):
        x = M["l"] + i * bw + bw * 0.15
        y0, y1 = sy(0), sy(v)
        out.append(
            f'<rect x="{x:.1f}" y="{min(y0, y1):.1f}" width="{bw * 0.7:.1f}" height="{abs(y1 - y0):.1f}" fill="{C1}" rx="2">'
            f"<title>{_esc(lab)}: {fmt(v)}</title></rect>"
        )
        out.append(f'<text x="{x + bw * 0.35:.1f}" y="{min(y0, y1) - 4:.1f}" text-anchor="middle" fill="{INK}">{fmt(v)}</text>')
        out.append(
            f'<text x="{x + bw * 0.35:.1f}" y="{H - M["b"] + 14}" text-anchor="middle" fill="{MUTED}">{_esc(str(lab)[:12])}</text>'
        )
    return _svg("".join(out), title)


def _hist(s: pd.Series, title: str):
    v = s.to_numpy(float)
    counts, edges = np.histogram(v, bins=20)
    axes, sx, sy = _axes(edges[0], edges[-1], 0, counts.max() * 1.1, s.name, "rows")
    out = [axes]
    for c, a, b in zip(counts, edges[:-1], edges[1:]):
        out.append(
            f'<rect x="{sx(a) + 0.5:.1f}" y="{sy(c):.1f}" width="{max(sx(b) - sx(a) - 1, 1):.1f}" '
            f'height="{sy(0) - sy(c):.1f}" fill="{C1}"><title>{_fmt(a)}–{_fmt(b)}: {c}</title></rect>'
        )
    return _svg("".join(out), title)


def translate_selection(df: pd.DataFrame, graph: dict, sel: dict) -> dict:
    """r7 selection record -> r8 visual."""
    if sel.get("kind") == "node":
        c = sel["node"]
        if c not in df.columns:
            raise ValueError(f"Unknown column '{c}'.")
        s = df[c]
        if _is_cat(s):
            vc = s.astype(str).value_counts().sort_index()
            svg = _bars(list(vc.index), list(vc.values), f"Distribution of {c}", c, "rows", lambda v: f"{v:.0f}")
        else:
            svg = _hist(s, f"Distribution of {c}")
        ps = [e for e in graph["edges"] if e["target"] == c]
        ch = [e for e in graph["edges"] if e["source"] == c]
        caption = f"{c}: {len(ps)} cause(s), {len(ch)} effect(s) in the graph."
        return {"svg": svg, "caption": caption}

    a, b = sel["source"], sel["target"]
    edge = next((e for e in graph["edges"] if e["source"] == a and e["target"] == b), None)
    if edge is None:
        raise ValueError(f"No edge {a} → {b} in the graph.")
    x, y = df[a], df[b]
    ylab = b
    if _is_cat(y):
        cats = sorted(y.astype(str).unique())
        pos = cats[-1]
        y = (y.astype(str) == pos).astype(float)
        ylab = f"share {b} = {pos}"
    if _is_cat(x):
        g = pd.DataFrame({"x": x.astype(str), "y": y.to_numpy(float)}).groupby("x")["y"].mean()
        svg = _bars(list(g.index), list(g.values), f"{a} → {b}", a, f"mean {ylab}")
    else:
        xv, yv = x.to_numpy(float), y.to_numpy(float)
        rng = np.random.default_rng(0)
        pick = rng.choice(len(xv), size=min(600, len(xv)), replace=False)
        ylo, yhi = float(yv.min()), float(yv.max())
        pad = (yhi - ylo) * 0.05 or 0.5
        axes, sx, sy = _axes(float(xv.min()), float(xv.max()), ylo - pad, yhi + pad, a, ylab)
        jitter = rng.normal(0, pad * 0.3, len(pick)) if _is_cat(df[b]) else np.zeros(len(pick))
        out = [axes]
        out += [
            f'<circle cx="{sx(xv[i]):.1f}" cy="{sy(yv[i] + j):.1f}" r="2.2" fill="{C1}" fill-opacity="0.35"/>'
            for i, j in zip(pick, jitter)
        ]
        k, c0 = np.polyfit(xv, yv, 1)
        x0, x1 = xv.min(), xv.max()
        out.append(
            f'<line x1="{sx(x0):.1f}" y1="{sy(k * x0 + c0):.1f}" x2="{sx(x1):.1f}" y2="{sy(k * x1 + c0):.1f}" '
            f'stroke="{C2}" stroke-width="2"/>'
        )
        svg = _svg("".join(out), f"{a} → {b}")
    w = edge.get("weight")
    caption = f"Edge {a} → {b}" + (f", standardized weight {w:+.3f}." if w is not None else ".")
    return {"svg": svg, "caption": caption}


def _metric_rows(evaluation: dict, series: list[tuple[str, str, str]]) -> str:
    """Horizontal bars, one row per metric, one bar per series, with the ideal value marked."""
    metrics = evaluation["metrics"]
    rowh, barh = 34, 11
    lw = 190
    pw = W - lw - 20
    h = M["t"] + rowh * len(metrics) + 24
    out = []
    for r, m in enumerate(metrics):
        vals = [evaluation[k][m["key"]] for k, _, _ in series]
        lo = min(0.0, m["ideal"], *vals)
        hi = max(1.0, m["ideal"], *vals)
        sx = lambda v: lw + (v - lo) / ((hi - lo) or 1) * pw
        y = M["t"] + r * rowh
        out.append(f'<text x="{lw - 8}" y="{y + 14}" text-anchor="end" fill="{INK}">{_esc(m["label"])}'
                   f'<title>{_esc(m["description"])}</title></text>')
        out.append(f'<line x1="{lw}" x2="{lw + pw}" y1="{y + rowh - 4}" y2="{y + rowh - 4}" stroke="{GRID}"/>')
        for i, ((key, name, color), v) in enumerate(zip(series, vals)):
            yy = y + 2 + i * (barh + 2)
            x0, x1 = sx(min(0, v)), sx(max(0, v))
            out.append(
                f'<rect x="{x0:.1f}" y="{yy}" width="{max(x1 - x0, 1):.1f}" height="{barh}" fill="{color}" rx="2">'
                f"<title>{_esc(name)}: {v:.3f}</title></rect>"
            )
            out.append(f'<text x="{x1 + 4:.1f}" y="{yy + 9}" fill="{MUTED}">{v:.3f}</text>')
        ix = sx(m["ideal"])
        out.append(f'<line x1="{ix:.1f}" x2="{ix:.1f}" y1="{y}" y2="{y + rowh - 6}" stroke="{INK}" stroke-dasharray="3 2"/>')
    legend = "".join(
        f'<rect x="{lw + i * 120}" y="{h - 16}" width="10" height="10" fill="{c}"/>'
        f'<text x="{lw + i * 120 + 14}" y="{h - 7}" fill="{INK}">{_esc(n)}</text>'
        for i, (_, n, c) in enumerate(series)
    )
    legend += f'<line x1="{lw + len(series) * 120}" x2="{lw + len(series) * 120}" y1="{h - 17}" y2="{h - 5}" stroke="{INK}" stroke-dasharray="3 2"/>'
    legend += f'<text x="{lw + len(series) * 120 + 6}" y="{h - 7}" fill="{INK}">ideal</text>'
    return out, legend, h


def translate_metrics(evaluation: dict) -> str:
    """r12 -> r13."""
    rows, legend, h = _metric_rows(evaluation, [("original", "Original data", C1)])
    return _svg("".join(rows) + legend, "Fairness audit of the original data", h=h)


def translate_comparison(evaluation: dict) -> str:
    """r17 -> r18."""
    rows, legend, h = _metric_rows(
        evaluation, [("original", "Original data", C1), ("debiased", "Debiased data", C2)]
    )
    return _svg("".join(rows) + legend, "Original vs debiased", h=h)


FORMATS = {"csv": "text/csv", "tsv": "text/tab-separated-values", "json": "application/json"}


def execute_export(df: pd.DataFrame, fmt: str) -> tuple[bytes, str]:
    """r15 + r19 -> r20."""
    if fmt not in FORMATS:
        raise ValueError(f"Unknown format '{fmt}'.")
    if fmt == "json":
        data = json.dumps(json.loads(df.to_json(orient="records")), indent=1).encode()
    else:
        buf = io.StringIO()
        df.to_csv(buf, index=False, sep="," if fmt == "csv" else "\t")
        data = buf.getvalue().encode()
    return data, FORMATS[fmt]
