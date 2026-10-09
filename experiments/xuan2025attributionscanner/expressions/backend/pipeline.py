"""Processes 1–5 of the design. Function names follow `<actor>_<operation>_<what>`."""
from __future__ import annotations

import io
import time
from dataclasses import dataclass, field

import numpy as np
from PIL import Image
from scipy.spatial import ConvexHull
from sklearn.cluster import KMeans
from sklearn.manifold import TSNE

from .classifier import SmallCNN, train
from .model_provider import run_model

VERDICTS = ("core", "spurious", "unsure")


# --------------------------------------------------------------------------- process 1
def model_extract(classifier: SmallCNN, images: np.ndarray) -> np.ndarray:
    """[model extract] images_1 -> features_1 (activation maps [N,C,8,8])."""
    return run_model("extract", classifier, images)


def model_assign(classifier: SmallCNN, features: np.ndarray):
    """[model assign] features_1 -> predictions_1 + confidences_1."""
    preds, conf, probs = run_model("assign", classifier, features)
    return preds.astype(np.int64), conf.astype(np.float32), probs


def tool1_extract_attributions(classifier: SmallCNN, features: np.ndarray, predictions: np.ndarray,
                               size: int = 64) -> np.ndarray:
    """[tool_1 extract] class activation map for the predicted class -> attribution_masks_1 [N,64,64] in [0,1]."""
    w = classifier.head.weight.detach().numpy()[predictions]          # [N,C]
    cam = np.maximum(np.einsum("nc,nchw->nhw", w, features), 0)        # [N,8,8]
    cam /= cam.reshape(len(cam), -1).max(1)[:, None, None] + 1e-8
    up = np.stack([np.asarray(Image.fromarray((c * 255).astype(np.uint8)).resize((size, size), Image.BILINEAR))
                   for c in cam]).astype(np.float32) / 255.0
    return up


def tool1_compose_weighted_features(features: np.ndarray, masks: np.ndarray) -> np.ndarray:
    """[tool_1 compose] features_1 + attribution_masks_1 -> weighted_features_1 (attribution-weighted pooling)."""
    n, c, h, w = features.shape
    small = np.stack([np.asarray(Image.fromarray(m).resize((w, h), Image.BILINEAR)) for m in masks])  # [N,h,w]
    small = small / (small.reshape(n, -1).sum(1)[:, None, None] + 1e-8)
    wf = np.einsum("nchw,nhw->nc", features, small)
    return (wf / (np.linalg.norm(wf, axis=1, keepdims=True) + 1e-8)).astype(np.float32)


def tool2_translate_positions(weighted: np.ndarray, seed: int = 0) -> np.ndarray:
    """[tool_2 translate] weighted_features_1 -> positions_1 (2-D t-SNE, scaled to [0,1])."""
    perp = min(30, max(5, (len(weighted) - 1) // 4))
    pos = TSNE(n_components=2, perplexity=perp, init="pca", random_state=seed).fit_transform(weighted)
    pos -= pos.min(0)
    pos /= pos.max(0) + 1e-8
    return pos.astype(np.float32)


def tool3_assign_slices(positions: np.ndarray, k: int, seed: int = 0) -> np.ndarray:
    """[tool_3 assign] positions_1 (t-SNE of weighted_features_1) -> slice_memberships_1 (k-means on the map,
    so every slice is one contiguous region of the mosaic)."""
    k = min(k, len(positions))
    return KMeans(n_clusters=k, n_init=10, random_state=seed).fit_predict(positions).astype(np.int64)


# --------------------------------------------------------------------------- process 2
def tool5_evaluate_slices(memberships, predictions, confidences, labels, classes) -> list[dict]:
    """[tool_5 evaluate] -> slice_metrics_1 (one row per slice)."""
    rows = []
    for s in sorted(set(memberships.tolist())):
        idx = memberships == s
        y, p = labels[idx], predictions[idx]
        lab_counts = np.bincount(y, minlength=len(classes))
        pred_counts = np.bincount(p, minlength=len(classes))
        rows.append({
            "slice": int(s),
            "size": int(idx.sum()),
            "accuracy": float((y == p).mean()),
            "error_rate": float((y != p).mean()),
            "mean_confidence": float(confidences[idx].mean()),
            "majority_label": classes[int(lab_counts.argmax())],
            "majority_prediction": classes[int(pred_counts.argmax())],
            "label_distribution": {classes[i]: int(c) for i, c in enumerate(lab_counts)},
        })
    return rows


def tool4_extract_regions(memberships, positions) -> dict[int, dict]:
    """[tool_4 extract] -> slice_regions_1: convex hull + centroid of each slice in the map."""
    regions = {}
    for s in sorted(set(memberships.tolist())):
        pts = positions[memberships == s]
        hull = pts
        if len(pts) >= 3:
            try:
                hull = pts[ConvexHull(pts).vertices]
            except Exception:  # degenerate (collinear) slices
                pass
        regions[int(s)] = {"centroid": pts.mean(0).tolist(), "hull": hull.tolist()}
    return regions


def overlay(image: np.ndarray, mask: np.ndarray, alpha: float = 0.5) -> np.ndarray:
    """Heatmap overlay used by summaries and tool_5 translate."""
    m = mask[..., None]
    heat = np.concatenate([m, m ** 2 * 0.6, np.zeros_like(m)], axis=2) * 255  # red→yellow ramp
    a = alpha * m
    return np.clip(image * (1 - a) + heat * a, 0, 255).astype(np.uint8)


def tool4_translate_summaries(memberships, weighted, images, masks, per_slice: int = 4) -> dict[int, dict]:
    """[tool_4 translate] -> slice_summaries_1: a 2x2 grid of the most central members with heatmaps."""
    out = {}
    for s in sorted(set(memberships.tolist())):
        idx = np.where(memberships == s)[0]
        c = weighted[idx].mean(0)
        order = idx[np.argsort(np.linalg.norm(weighted[idx] - c, axis=1))][:per_slice]
        tiles = [overlay(images[i], masks[i]) for i in order]
        while len(tiles) < per_slice:
            tiles.append(np.zeros_like(tiles[0]))
        grid = np.concatenate([np.concatenate(tiles[:2], 1), np.concatenate(tiles[2:4], 1)], 0)
        out[int(s)] = {"members": order.tolist(), "png": png(grid)}
    return out


def tool5_compose_mosaic(positions, memberships, predictions, labels, confidences, regions, metrics, classes):
    """[tool_5 compose] -> mosaic_1 (map spec rendered as SVG in the client) + slice_table_1."""
    mosaic = {
        "points": [{"i": i, "x": float(positions[i, 0]), "y": float(positions[i, 1]),
                    "slice": int(memberships[i]), "correct": bool(predictions[i] == labels[i]),
                    "confidence": float(confidences[i])} for i in range(len(positions))],
        "regions": [{"slice": s, **r, "summary": f"/api/summary/{s}.png"} for s, r in regions.items()],
    }
    table = [{**m, "summary": f"/api/summary/{m['slice']}.png"} for m in metrics]
    return mosaic, table


# --------------------------------------------------------------------------- process 3
def tool5_select_slice(selected: int, memberships, images_n: int):
    """[tool_5 select] selected_slice_1 -> slice_images_1 + slice_masks_1 (as indices into images_1/masks)."""
    idx = np.where(memberships == selected)[0]
    return idx.tolist()


def tool5_translate_heatmap(image: np.ndarray, mask: np.ndarray) -> bytes:
    """[tool_5 translate] slice image + mask -> slice heatmap (PNG)."""
    return png(overlay(image, mask, alpha=0.6))


# --------------------------------------------------------------------------- process 4
def tool6_evaluate_spuriousness(annotations: dict[int, dict], regions: dict[int, dict]) -> dict[int, float | None]:
    """[tool_6 evaluate] slice_annotations_1 + positions_1 -> spuriousness_scores_1.

    Annotated slices score 1 (spurious) or 0 (core). Unannotated / unsure slices get a
    Gaussian-kernel average of annotated slices by centroid distance in the map, shrunk towards
    0.5 (unknown) by a neutral prior that weighs as much as an annotation one bandwidth away.
    """
    value = {"spurious": 1.0, "core": 0.0}
    known = {s: value[a["verdict"]] for s, a in annotations.items() if a.get("verdict") in value}
    cents = {s: np.array(r["centroid"]) for s, r in regions.items()}
    if not known:
        return {s: None for s in regions}
    all_c = np.stack(list(cents.values()))
    d = np.linalg.norm(all_c[:, None] - all_c[None], axis=2)
    sigma = float(np.median(d[d > 0])) / 2 if (d > 0).any() else 0.1
    scores = {}
    for s in regions:
        if s in known:
            scores[s] = known[s]
            continue
        w = {t: np.exp(-np.linalg.norm(cents[s] - cents[t]) ** 2 / (2 * sigma ** 2)) for t in known}
        prior = float(np.exp(-0.5))
        scores[s] = float((sum(w[t] * known[t] for t in known) + prior * 0.5) / (sum(w.values()) + prior))
    return scores


# --------------------------------------------------------------------------- process 5
def tool7_select_targets(scores: dict[int, float | None], annotations: dict[int, dict], threshold: float) -> list[int]:
    """[tool_7 select] -> target_slices_1: slices annotated spurious or scoring >= threshold."""
    return sorted(s for s, v in scores.items()
                  if (annotations.get(s, {}).get("verdict") == "spurious") or (v is not None and v >= threshold))


def tool7_modify_corrupt(images, masks, memberships, targets, quantile: float = 0.8, seed: int = 0):
    """[tool_7 modify] -> corrupted_images_1: noise replaces the most-attributed pixels of target-slice images."""
    rng = np.random.default_rng(seed)
    out = images.copy()
    hit = np.isin(memberships, targets)
    for i in np.where(hit)[0]:
        m = masks[i] >= np.quantile(masks[i], quantile)
        out[i][m] = rng.integers(0, 256, size=(int(m.sum()), 3), dtype=np.uint8)
    return out, hit


def tool7_train(classifier: SmallCNN, corrupted, labels, epochs: int):
    """[tool_7 train] classifier_1 + corrupted_images_1 + labels_1 -> classifier_2 (fine-tuned copy)."""
    return train(classifier, corrupted, labels, epochs=epochs, lr=5e-4, seed=1)


# --------------------------------------------------------------------------- helpers
def png(arr: np.ndarray) -> bytes:
    b = io.BytesIO()
    Image.fromarray(arr).save(b, format="PNG")
    return b.getvalue()


@dataclass
class Analysis:
    """All representations produced by processes 1–2 for one classifier version."""
    version: int
    features: np.ndarray
    predictions: np.ndarray
    confidences: np.ndarray
    masks: np.ndarray
    weighted: np.ndarray
    positions: np.ndarray
    memberships: np.ndarray
    metrics: list[dict]
    regions: dict[int, dict]
    summaries: dict[int, dict]
    mosaic: dict
    table: list[dict]
    annotations: dict[int, dict] = field(default_factory=dict)
    annotation_history: list[dict] = field(default_factory=list)
    scores: dict[int, float | None] = field(default_factory=dict)
    timings: dict[str, float] = field(default_factory=dict)


def run_process_1_and_2(version: int, classifier: SmallCNN, images, labels, classes, k: int = 10) -> Analysis:
    t, timings = time.time(), {}

    def lap(name):
        nonlocal t
        timings[name] = round(time.time() - t, 3)
        t = time.time()

    features = model_extract(classifier, images); lap("model extract")
    preds, conf, _ = model_assign(classifier, features); lap("model assign")
    masks = tool1_extract_attributions(classifier, features, preds); lap("tool_1 extract")
    weighted = tool1_compose_weighted_features(features, masks); lap("tool_1 compose")
    positions = tool2_translate_positions(weighted); lap("tool_2 translate")
    members = tool3_assign_slices(positions, k); lap("tool_3 assign")
    metrics = tool5_evaluate_slices(members, preds, conf, labels, classes); lap("tool_5 evaluate")
    regions = tool4_extract_regions(members, positions); lap("tool_4 extract")
    summaries = tool4_translate_summaries(members, weighted, images, masks); lap("tool_4 translate")
    mosaic, table = tool5_compose_mosaic(positions, members, preds, labels, conf, regions, metrics, classes)
    lap("tool_5 compose")
    a = Analysis(version, features, preds, conf, masks, weighted, positions, members, metrics, regions,
                 summaries, mosaic, table, timings=timings)
    a.scores = tool6_evaluate_spuriousness({}, regions)
    return a
