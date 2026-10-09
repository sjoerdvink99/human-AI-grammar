"""Deterministic tool steps: [tool rank], [tool evaluate], guidance-mask conversion ([tool translate] in process 3)."""
from __future__ import annotations

from collections import deque

import numpy as np
from PIL import Image, ImageDraw

RANKING_CRITERIA = {
    "confidence": "Most confident prediction first",
    "uncertainty": "Most uncertain (probability closest to 0.5) first",
    "false_positive": "False positives first (highest probability among negatives)",
    "false_negative": "False negatives first (lowest probability among positives)",
}


def _outcome(p: float, y: int, thr: float = 0.5) -> str:
    if y == 1:
        return "TP" if p >= thr else "FN"
    return "FP" if p >= thr else "TN"


def rank_cases(ids: list[str], probs: np.ndarray, truth: np.ndarray, label_idx: int, criterion: str) -> list[dict]:
    """[tool rank] -> ranked_cases_1 for the focus label."""
    p, y = probs[:, label_idx], truth[:, label_idx]
    if criterion == "confidence":
        key = -np.maximum(p, 1 - p)
    elif criterion == "uncertainty":
        key = np.abs(p - 0.5)
    elif criterion == "false_positive":
        key = np.where((y == 0) & (p >= 0.5), -p, 10 - p * (1 - y))  # FPs first, then highest-p negatives
    elif criterion == "false_negative":
        key = np.where((y == 1) & (p < 0.5), p, 10 + (1 - p) * y)
    else:
        raise ValueError(f"unknown ranking criterion {criterion}")
    order = np.argsort(key, kind="stable")
    return [
        {"rank": r + 1, "image": ids[i], "probability": round(float(p[i]), 4), "ground_truth": int(y[i]),
         "outcome": _outcome(float(p[i]), int(y[i]))}
        for r, i in enumerate(order)
    ]


def _auc(p: np.ndarray, y: np.ndarray) -> float | None:
    pos, neg = p[y == 1], p[y == 0]
    if len(pos) == 0 or len(neg) == 0:
        return None
    # Mann-Whitney U with tie handling
    allp = np.concatenate([pos, neg])
    ranks = allp.argsort().argsort().astype(float) + 1
    for v in np.unique(allp):
        m = allp == v
        if m.sum() > 1:
            ranks[m] = ranks[m].mean()
    return float((ranks[: len(pos)].sum() - len(pos) * (len(pos) + 1) / 2) / (len(pos) * len(neg)))


def label_metrics(p: np.ndarray, y: np.ndarray, thr: float = 0.5) -> dict:
    pred = (p >= thr).astype(int)
    tp = int(((pred == 1) & (y == 1)).sum())
    fp = int(((pred == 1) & (y == 0)).sum())
    fn = int(((pred == 0) & (y == 1)).sum())
    tn = int(((pred == 0) & (y == 0)).sum())
    prec = tp / (tp + fp) if tp + fp else 0.0
    rec = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * prec * rec / (prec + rec) if prec + rec else 0.0
    return {"auc": _auc(p, y), "f1": f1, "precision": prec, "recall": rec,
            "accuracy": (tp + tn) / max(1, len(y)), "tp": tp, "fp": fp, "fn": fn, "tn": tn}


def evaluate(before: np.ndarray, after: np.ndarray, truth: np.ndarray, label_names: list[str]) -> list[dict]:
    """[tool evaluate] -> performance_metrics_1: per-label test-set metrics before and after fine-tuning."""
    rows = []
    for j, l in enumerate(label_names):
        b = label_metrics(before[:, j], truth[:, j])
        a = label_metrics(after[:, j], truth[:, j])
        rows.append({"label": l, "before": b, "after": a, "support": int(truth[:, j].sum())})
    def macro(k, side):
        vals = [r[side][k] for r in rows if r[side][k] is not None]
        return float(np.mean(vals)) if vals else None
    rows.append({"label": "macro average", "support": int(truth.shape[0]),
                 "before": {k: macro(k, "before") for k in ["auc", "f1", "precision", "recall", "accuracy"]},
                 "after": {k: macro(k, "after") for k in ["auc", "f1", "precision", "recall", "accuracy"]}})
    return rows


def polygon_to_mask(polygon: list[list[float]], size: int) -> np.ndarray:
    """annotation_masks / accepted_masks polygons (normalised [0,1] coords) -> binary mask."""
    im = Image.new("L", (size, size), 0)
    if len(polygon) >= 3:
        ImageDraw.Draw(im).polygon([(x * size, y * size) for x, y in polygon], fill=1)
    return np.asarray(im, dtype=np.uint8)


def _convex_hull(points: list[tuple[float, float]]) -> list[tuple[float, float]]:
    pts = sorted(set(points))
    if len(pts) <= 2:
        return pts
    cross = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lower, upper = [], []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    return lower[:-1] + upper[:-1]


def heatmap_to_polygon(cam: np.ndarray, threshold: float = 0.5) -> list[list[float]]:
    """[tool translate] (process 3): approved heatmap -> polygon guidance.

    Thresholds the Grad-CAM map, keeps the connected region around the peak, and returns its convex hull
    in normalised coordinates.
    """
    cam = np.asarray(cam, dtype=np.float32)
    h, w = cam.shape
    hot = cam >= threshold * cam.max()
    start = np.unravel_index(int(cam.argmax()), cam.shape)
    seen = np.zeros_like(hot)
    q = deque([start])
    seen[start] = True
    pts = []
    while q:
        y, x = q.popleft()
        pts.append((x, y))
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and hot[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True
                q.append((ny, nx))
    # use pixel corners so single-pixel regions still give an area
    corners = [(x + dx, y + dy) for x, y in pts for dx in (0, 1) for dy in (0, 1)]
    hull = _convex_hull(corners)
    return [[round(x / w, 4), round(y / h, 4)] for x, y in hull]
