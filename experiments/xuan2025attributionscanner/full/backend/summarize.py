"""Process 2 (Slice Summarization), except the feature visualization itself (featurevis.py).

[tool_5 evaluate] evaluate_slices        -> slice_metrics
[tool_4 extract]  extract_slice_regions  -> slice_regions
[tool_5 compose]  compose_overview       -> data for mosaic + slice_table (rendered by the client)
"""
from __future__ import annotations

import numpy as np
from scipy.spatial import ConvexHull, QhullError


def evaluate_slices(memberships: np.ndarray, predictions: np.ndarray, confidences: np.ndarray,
                    labels: np.ndarray, class_names: list[str]) -> list[dict]:
    rows = []
    for s in range(int(memberships.max()) + 1):
        idx = np.where(memberships == s)[0]
        if len(idx) == 0:
            continue
        lab, pred = labels[idx], predictions[idx]
        lab_counts = np.bincount(lab, minlength=len(class_names))
        pred_counts = np.bincount(pred, minlength=len(class_names))
        correct = pred == lab
        rows.append({
            "slice": s,
            "size": int(len(idx)),
            "accuracy": float(correct.mean()),
            "error_rate": float(1 - correct.mean()),
            "errors": int((~correct).sum()),
            "mean_confidence": float(confidences[idx].mean()),
            "majority_label": class_names[int(lab_counts.argmax())],
            "label_purity": float(lab_counts.max() / len(idx)),
            "majority_prediction": class_names[int(pred_counts.argmax())],
            "label_distribution": {class_names[c]: int(n) for c, n in enumerate(lab_counts) if n},
        })
    return rows


def extract_slice_regions(positions: np.ndarray, memberships: np.ndarray) -> list[dict]:
    regions = []
    for s in range(int(memberships.max()) + 1):
        pts = positions[memberships == s]
        if len(pts) == 0:
            continue
        centroid = pts.mean(0)
        # trim the 5 % farthest points so a few outliers do not inflate the region
        d = np.linalg.norm(pts - centroid, axis=1)
        core = pts[d <= np.quantile(d, 0.95)] if len(pts) > 20 else pts
        try:
            hull = core[ConvexHull(core).vertices] if len(core) >= 3 else core
        except QhullError:
            hull = core
        regions.append({"slice": s, "centroid": centroid.tolist(), "hull": hull.tolist(),
                        "radius": float(np.quantile(d, 0.5))})
    return regions


def compose_overview(metrics: list[dict], regions: list[dict], summary_urls: dict[int, str]) -> dict:
    """[tool_5 compose]: one record per slice holding its summary image, region and metrics.
    The client renders `mosaic` (images placed at region centroids) and `slice_table`."""
    reg = {r["slice"]: r for r in regions}
    mosaic = [{"slice": m["slice"], "summary": summary_urls[m["slice"]], **reg[m["slice"]]} for m in metrics]
    return {"mosaic": mosaic, "slice_table": metrics}
