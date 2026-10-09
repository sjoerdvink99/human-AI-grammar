"""Deterministic tool steps (tool_1 … tool_4 in the design)."""
from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageEnhance, ImageOps


# ---------------------------------------------------------------- tool_1
def decompose(images, image_dir: Path, patch_dir: Path, grid: int = 2):
    """[tool_1 decompose]: r1 images -> r4 patches (grid x grid crops)."""
    patch_dir.mkdir(parents=True, exist_ok=True)
    patches = []
    n = 0
    for img in images:
        im = Image.open(image_dir / img["file"]).convert("RGB")
        w, h = im.size
        pw, ph = w // grid, h // grid
        for r in range(grid):
            for c in range(grid):
                pid = f"p{n:04d}"
                n += 1
                im.crop((c * pw, r * ph, (c + 1) * pw, (r + 1) * ph)).save(patch_dir / f"{pid}.png")
                patches.append({"id": pid, "file": f"{pid}.png", "image_id": img["id"],
                                "cell": [r, c]})
    return patches


def extract_images(selected_patches, images):
    """[tool_1 extract]: r24 selected patches -> r25 the images they come from."""
    ids = {p["image_id"] for p in selected_patches}
    return [img for img in images if img["id"] in ids]


# ---------------------------------------------------------------- tool_2
def project(feature_matrix: np.ndarray, seed: int = 0) -> np.ndarray:
    """[tool_2 translate]: r5 feature vectors -> r6 2-D coordinates in [0, 1]."""
    n = len(feature_matrix)
    if n < 5:
        xy = np.random.default_rng(seed).random((n, 2))
    else:
        from sklearn.manifold import TSNE
        jitter = np.random.default_rng(seed).normal(0, 1e-3, feature_matrix.shape)
        xy = TSNE(n_components=2, perplexity=min(30, max(5, n // 6)), random_state=seed,
                  init="pca").fit_transform(feature_matrix + jitter)
    lo, hi = xy.min(0), xy.max(0)
    return (xy - lo) / np.where(hi - lo == 0, 1, hi - lo)


def select_in_region(patches, region):
    """[tool_2 select]: r7 map + r10 brush rectangle -> r11 patches inside it."""
    x0, x1 = sorted([region["x0"], region["x1"]])
    y0, y1 = sorted([region["y0"], region["y1"]])
    return [p for p in patches if p.get("xy") and x0 <= p["xy"][0] <= x1 and y0 <= p["xy"][1] <= y1]


def select_by_score(patches, scores, flt):
    """[tool_2 select]: r20 view + r21 score range -> r22 patches within the range (by score desc)."""
    lo, hi = flt.get("min", 0.5), flt.get("max", 1.0)
    out = [p for p in patches if lo <= scores.get(p["id"], 0) <= hi]
    out.sort(key=lambda p: -scores.get(p["id"], 0))
    return out[: int(flt.get("limit", 60))]


# ---------------------------------------------------------------- tool_3
AUGMENTATIONS = {
    "flip": lambda im: ImageOps.mirror(im),
    "rotate": lambda im: im.rotate(90),
    "bright": lambda im: ImageEnhance.Brightness(im).enhance(1.25),
}


def expand(examples, patch_dir: Path, aug_dir: Path):
    """[tool_3 expand]: r14 examples (+ r15 labels) -> r16 augmented examples with inherited labels."""
    aug_dir.mkdir(parents=True, exist_ok=True)
    out = []
    for ex in examples:
        src = Image.open(patch_dir / f"{ex['patch_id']}.png").convert("RGB")
        out.append({"id": ex["patch_id"], "path": str(patch_dir / f"{ex['patch_id']}.png"),
                    "label": ex["label"], "source": ex["patch_id"], "aug": "original"})
        for name, fn in AUGMENTATIONS.items():
            aid = f"{ex['patch_id']}_{name}"
            fn(src).save(aug_dir / f"{aid}.png")
            out.append({"id": aid, "path": str(aug_dir / f"{aid}.png"), "label": ex["label"],
                        "source": ex["patch_id"], "aug": name})
    return out


# ---------------------------------------------------------------- tool_4
def confusion_matrix(images, classes):
    """[tool_4 evaluate]: r3 + r2 -> r8 confusion matrix (rows = true, cols = predicted)."""
    m = {t: {p: 0 for p in classes} for t in classes}
    for img in images:
        if img.get("pred_label") in classes and img["true_label"] in classes:
            m[img["true_label"]][img["pred_label"]] += 1
    total = sum(1 for i in images if i.get("pred_label"))
    correct = sum(1 for i in images if i.get("pred_label") == i["true_label"])
    return {"classes": classes, "matrix": [[m[t][p] for p in classes] for t in classes],
            "accuracy": correct / total if total else None, "n": total}


def select_concept_patches(patches, scores, threshold):
    """[tool_4 select]: r19 scores -> r24 patches where the concept is present."""
    return [p for p in patches if scores.get(p["id"], 0) >= threshold]


def evaluate_concept_impact(images, patches, scores, concept_image_ids, classes):
    """[tool_4 evaluate]: r25 + r3 + r2 -> r26 per-image concept score, r27 accuracy table."""
    per_image = {}
    for p in patches:
        s = scores.get(p["id"], 0)
        per_image[p["image_id"]] = max(per_image.get(p["image_id"], 0), s)
    rows = []
    for cls in classes + ["all"]:
        subset = [i for i in images if cls == "all" or i["true_label"] == cls]
        w = [i for i in subset if i["id"] in concept_image_ids]
        wo = [i for i in subset if i["id"] not in concept_image_ids]
        acc = lambda xs: (sum(i["pred_label"] == i["true_label"] for i in xs) / len(xs)) if xs else None
        rows.append({"class": cls, "n_with": len(w), "acc_with": acc(w),
                     "n_without": len(wo), "acc_without": acc(wo)})
    return per_image, rows


def compare_models(images, model3_labels):
    """[tool_4 evaluate]: r25 + r27 context + r31 -> r32 per-image comparison table."""
    rows = []
    for img in images:
        m3 = model3_labels.get(img["id"], {}).get("label")
        rows.append({"image_id": img["id"], "file": img["file"], "true": img["true_label"],
                     "model_1": img.get("pred_label"), "model_3": m3,
                     "model_1_correct": img.get("pred_label") == img["true_label"],
                     "model_3_correct": m3 == img["true_label"]})
    return rows


def summarize_comparison(rows, classes):
    """[tool_4 evaluate]: r32 -> r33 accuracy per class for both models."""
    out = []
    for cls in classes + ["all"]:
        sub = [r for r in rows if cls == "all" or r["true"] == cls]
        n = len(sub)
        out.append({"class": cls, "n": n,
                    "model_1_acc": sum(r["model_1_correct"] for r in sub) / n if n else None,
                    "model_3_acc": sum(r["model_3_correct"] for r in sub) / n if n else None})
    return out
