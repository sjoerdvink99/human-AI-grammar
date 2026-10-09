"""Deterministic tool steps of the design ([tool extract|translate|decompose|train|rank|evaluate])."""
from __future__ import annotations

import os
import random
from collections import Counter, defaultdict
from datetime import datetime, timezone
from typing import Any

import numpy as np
from PIL import Image, ImageDraw

Row = dict[str, Any]


# ---------------------------------------------------------------- Process 1: tool extract (r3)
def extract_profile(rows: list[Row], columns: list[str], image_names: set[str]) -> dict:
    """r1 + r2 -> r3: a per-column profile table of the metadata, plus image coverage."""
    profile = []
    for col in columns:
        values = [r.get(col, "") for r in rows]
        present = [v for v in values if v not in ("", None)]
        numeric = _all_numeric(present)
        entry: dict[str, Any] = {
            "column": col,
            "type": "numeric" if numeric else "categorical",
            "unique": len(set(present)),
            "missing": len(values) - len(present),
        }
        if numeric and len(set(present)) > 12:
            nums = np.array([float(v) for v in present])
            counts, edges = np.histogram(nums, bins=8)
            entry["bins"] = [
                {"value": f"{edges[i]:.3g}–{edges[i + 1]:.3g}", "count": int(c)} for i, c in enumerate(counts)
            ]
        else:
            entry["bins"] = [{"value": str(v), "count": c} for v, c in Counter(present).most_common(12)]
        profile.append(entry)
    matched = sum(1 for r in rows if r.get("filename") in image_names)
    return {
        "columns": profile,
        "rows": len(rows),
        "images": len(image_names),
        "matched": matched,
    }


def _all_numeric(values: list[str]) -> bool:
    if not values:
        return False
    try:
        [float(v) for v in values]
        return True
    except (TypeError, ValueError):
        return False


# ---------------------------------------------------------------- Process 1: tool decompose (r7, r8, r9)
def decompose_split(rows: list[Row], target: str, train_frac: float, val_frac: float, seed: int) -> dict:
    """Stratified split of the labelled images into train / validation / test sets."""
    by_class: dict[str, list[str]] = defaultdict(list)
    for r in rows:
        label = str(r.get(target, "")).strip()
        if label:
            by_class[label].append(r["filename"])
    rng = random.Random(seed)
    split = {"train": [], "val": [], "test": []}
    for label in sorted(by_class):
        files = sorted(by_class[label])
        rng.shuffle(files)
        n = len(files)
        n_val = max(1, round(n * val_frac)) if n >= 3 else 0
        n_test = max(1, round(n * (1 - train_frac - val_frac))) if n >= 3 else 0
        n_train = n - n_val - n_test
        split["train"] += files[:n_train]
        split["val"] += files[n_train : n_train + n_val]
        split["test"] += files[n_train + n_val :]
    return split


# ---------------------------------------------------------------- tool train (r10)
def image_foreground_grid(path: str, grid: int) -> np.ndarray:
    """Coarse G×G map of how much 'content' each cell has (deviation from the background)."""
    im = Image.open(path).convert("L").resize((grid * 8, grid * 8))
    a = np.asarray(im, dtype=float) / 255.0
    dev = np.abs(a - np.median(a))
    return dev.reshape(grid, 8, grid, 8).mean(axis=(1, 3))


def boxes_to_mask(boxes: list[dict], grid: int) -> np.ndarray:
    """Normalised rectangles {x,y,w,h in 0..1} -> G×G coverage fraction."""
    mask = np.zeros((grid, grid))
    for b in boxes:
        x0, y0 = b["x"], b["y"]
        x1, y1 = x0 + b["w"], y0 + b["h"]
        for r in range(grid):
            for c in range(grid):
                cx0, cy0, cx1, cy1 = c / grid, r / grid, (c + 1) / grid, (r + 1) / grid
                ix = max(0.0, min(x1, cx1) - max(x0, cx0))
                iy = max(0.0, min(y1, cy1) - max(y0, cy0))
                mask[r, c] = max(mask[r, c], ix * iy * grid * grid)
    return np.clip(mask, 0, 1)


def cells_to_mask(cells: list[list[int]], grid: int) -> np.ndarray:
    mask = np.zeros((grid, grid))
    for r, c in cells:
        if 0 <= r < grid and 0 <= c < grid:
            mask[r, c] = 1.0
    return mask


def _normalise(g: np.ndarray) -> np.ndarray:
    m = g.max()
    return g / m if m > 0 else g


def train_model(
    train_files: list[str],
    labels: dict[str, str],
    image_path,
    grid: int,
    prev: dict | None = None,
    guidance: list[dict] | None = None,
    weight: float = 0.6,
    source: str = "initial",
) -> dict:
    """Fit the numeric model r10: class priors + per-class evidence-attention grids.

    Without `prev` the grids are estimated from the training images (where content appears
    for each class). With `guidance` (spatial instructions r17 / r23: [{filename, mask}]) the
    previous grids are pulled toward the annotated regions of each annotated image's true class.
    """
    classes = sorted({labels[f] for f in train_files})
    counts = Counter(labels[f] for f in train_files)
    priors = {c: counts[c] / len(train_files) for c in classes}
    if prev is None:
        sums = {c: np.zeros((grid, grid)) for c in classes}
        for f in train_files:
            sums[labels[f]] += image_foreground_grid(image_path(f), grid)
        grids = {c: _normalise(sums[c] / max(1, counts[c])) for c in classes}
    else:
        grids = {c: np.array(prev["grids"][c], dtype=float) for c in prev["classes"]}
        for c in classes:
            grids.setdefault(c, np.zeros((grid, grid)))
    n_guided = 0
    if guidance:
        per_class: dict[str, list[np.ndarray]] = defaultdict(list)
        for g in guidance:
            label = labels.get(g["filename"])
            if label in grids:
                per_class[label].append(np.asarray(g["mask"], dtype=float))
        for c, masks in per_class.items():
            target = np.mean(masks, axis=0)
            grids[c] = _normalise((1 - weight) * grids[c] + weight * target)
            n_guided += len(masks)
    return {
        "classes": classes,
        "grid": grid,
        "priors": priors,
        "grids": {c: np.round(grids[c], 3).tolist() for c in classes},
        "source": source,
        "guided_examples": n_guided,
        "created": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }


# ---------------------------------------------------------------- Process 2: tool rank (r15)
def rank_cell(preds: list[Row], truth: dict[str, str], true_class: str, pred_class: str, rows: dict[str, Row]) -> list[Row]:
    """Images whose true class is r13 and predicted class is r14, ranked for inspection.

    Errors: most confident first (the most surprising mistakes). Correct: least confident first.
    """
    hits = [p for p in preds if truth.get(p["filename"]) == true_class and p["label"] == pred_class]
    hits.sort(key=lambda p: p["confidence"], reverse=(true_class != pred_class))
    return [
        {"rank": i + 1, **{k: v for k, v in rows.get(p["filename"], {}).items()}, **p, "true": true_class}
        for i, p in enumerate(hits)
    ]


# ---------------------------------------------------------------- tool evaluate (r19)
def confusion(preds: list[Row], truth: dict[str, str], classes: list[str]) -> dict:
    labels = classes + (["?"] if any(p["label"] not in classes for p in preds) else [])
    m = {t: {p: 0 for p in labels} for t in classes}
    for p in preds:
        t = truth.get(p["filename"])
        if t in m:
            m[t][p["label"] if p["label"] in classes else "?"] += 1
    return {"classes": classes, "predicted": labels, "matrix": m}


def evaluate(preds: list[Row], truth: dict[str, str], model: dict) -> dict:
    """r18 + r2 + r10 -> r19: accuracy, macro-F1, per-class precision/recall, evidence alignment.

    Evidence alignment = mean attention (from the model's grid for the image's *true* class) at
    the cells the model said it used; 1.0 means it looked where annotators said evidence is.
    """
    classes = model["classes"]
    n = len(preds)
    correct = sum(1 for p in preds if p["label"] == truth.get(p["filename"]))
    per_class = []
    f1s = []
    for c in classes:
        tp = sum(1 for p in preds if p["label"] == c and truth.get(p["filename"]) == c)
        fp = sum(1 for p in preds if p["label"] == c and truth.get(p["filename"]) != c)
        fn = sum(1 for p in preds if p["label"] != c and truth.get(p["filename"]) == c)
        prec = tp / (tp + fp) if tp + fp else 0.0
        rec = tp / (tp + fn) if tp + fn else 0.0
        f1 = 2 * prec * rec / (prec + rec) if prec + rec else 0.0
        f1s.append(f1)
        per_class.append({"class": c, "precision": round(prec, 3), "recall": round(rec, 3), "f1": round(f1, 3), "support": tp + fn})
    aligns = []
    for p in preds:
        t = truth.get(p["filename"])
        if t in model["grids"] and p["cells"]:
            g = model["grids"][t]
            aligns.append(float(np.mean([g[r][c] for r, c in p["cells"]])))
    overall = [
        {"metric": "accuracy", "value": round(correct / n, 3) if n else 0.0},
        {"metric": "macro_f1", "value": round(float(np.mean(f1s)), 3) if f1s else 0.0},
        {"metric": "mean_confidence", "value": round(float(np.mean([p["confidence"] for p in preds])), 3) if n else 0.0},
        {"metric": "evidence_alignment", "value": round(float(np.mean(aligns)), 3) if aligns else None},
        {"metric": "invalid_outputs", "value": sum(1 for p in preds if p.get("invalid"))},
        {"metric": "n_images", "value": n},
    ]
    return {"overall": overall, "per_class": per_class, "confusion": confusion(preds, truth, classes)}


# ---------------------------------------------------------------- tool translate: labels -> saliency overlays (r12, r20)
def render_overlays(preds: list[Row], image_path, grid: int, out_dir: str, size: int = 192) -> list[str]:
    """Draw each prediction's evidence cells as a heat overlay on its image."""
    os.makedirs(out_dir, exist_ok=True)
    written = []
    for p in preds:
        base = Image.open(image_path(p["filename"])).convert("RGB").resize((size, size))
        layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        d = ImageDraw.Draw(layer)
        step = size / grid
        alpha = int(70 + 110 * float(p["confidence"]))
        for r, c in p["cells"]:
            d.rectangle([c * step, r * step, (c + 1) * step - 1, (r + 1) * step - 1], fill=(255, 40, 40, alpha))
        for i in range(1, grid):
            d.line([(i * step, 0), (i * step, size)], fill=(255, 255, 255, 60))
            d.line([(0, i * step), (size, i * step)], fill=(255, 255, 255, 60))
        out = Image.alpha_composite(base.convert("RGBA"), layer).convert("RGB")
        name = os.path.splitext(p["filename"])[0] + ".png"
        out.save(os.path.join(out_dir, name))
        written.append(name)
    return written


# ---------------------------------------------------------------- Process 3: tool translate (r22 -> r23)
def saliency_to_masks(preds: list[Row], approved: list[str], grid: int) -> list[dict]:
    """Approved saliency maps become spatial instructions: the evidence cells as masks."""
    by_file = {p["filename"]: p for p in preds}
    return [
        {"filename": f, "mask": cells_to_mask(by_file[f]["cells"], grid).tolist(), "origin": "approved_saliency"}
        for f in approved
        if f in by_file and by_file[f]["cells"]
    ]
