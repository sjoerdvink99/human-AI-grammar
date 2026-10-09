"""Process 4: concept extractor loop.

concept_name_1 + labeled_patches_1 + concept_labels_1 + embeddings_1
  -> [tool_3 expand]    augment           -> augmented_patches_1
  -> [model_1 extract]  pipeline.embed_images -> augmented_embeddings_1
  -> [model_2 train]    train_extractor   -> concept_extractor_1
  -> [model_2 evaluate] score             -> concept_scores_1
  -> [tool_2 compose]   web renderScoredView -> scored_view_1
  -> [human specify]    confidence_filter_1
  -> [tool_2 select]    candidates        -> candidate_patches_1
  -> [human evaluate]   concept_judgment_1
  -> [human assign]     back to the start with updated labels
"""
import hashlib
import os

import numpy as np
from PIL import Image, ImageEnhance, ImageOps

from pipeline import WORK


def augment(files):
    """[tool_3 expand]: 4 deterministic variants per labeled patch (flip, rotate, brighten, zoom)."""
    out = []
    for f in files:
        im = Image.open(f).convert("RGB")
        w, h = im.size
        variants = {
            "flip": ImageOps.mirror(im),
            "rot90": im.rotate(90),
            "bright": ImageEnhance.Brightness(im).enhance(1.35),
            "zoom": im.crop((w // 8, h // 8, w - w // 8, h - h // 8)).resize((w, h)),
        }
        base = hashlib.md5(f.encode()).hexdigest()[:10]
        group = []
        for name, v in variants.items():
            path = os.path.join(WORK, "aug", f"{base}_{name}.png")
            if not os.path.exists(path):
                v.save(path)
            group.append(path)
        out.append(group)
    return out


def train_extractor(X, y, l2=0.05, epochs=600, lr=0.5):
    """[model_2 train]: class-balanced L2 logistic regression; returns {w, b}."""
    X, y = np.asarray(X, float), np.asarray(y, float)
    pos = max(y.sum(), 1)
    neg = max(len(y) - y.sum(), 1)
    sw = np.where(y == 1, len(y) / (2 * pos), len(y) / (2 * neg))
    w, b = np.zeros(X.shape[1]), 0.0
    for _ in range(epochs):
        p = 1 / (1 + np.exp(-(X @ w + b)))
        g = (p - y) * sw
        w -= lr * (X.T @ g / len(y) + l2 * w)
        b -= lr * g.mean()
    return {"w": w.round(5).tolist(), "b": round(float(b), 5)}


def score(extractor, X):
    """[model_2 evaluate]: concept probability per patch."""
    X = np.asarray(X, float)
    z = X @ np.asarray(extractor["w"]) + extractor["b"]
    return (1 / (1 + np.exp(-z))).round(4).tolist()


def candidates(patch_ids, scores, labels, confidence_filter):
    """[tool_2 select]: patches whose score falls in the confidence range."""
    lo = float(confidence_filter.get("min", 0.4))
    hi = float(confidence_filter.get("max", 1.0))
    only_unlabeled = confidence_filter.get("onlyUnlabeled", True)
    limit = int(confidence_filter.get("limit", 40))
    hits = [(s, pid) for pid, s in zip(patch_ids, scores)
            if lo <= s <= hi and not (only_unlabeled and pid in labels)]
    # most uncertain first (closest to 0.5): the most informative ones to judge
    hits.sort(key=lambda t: abs(t[0] - 0.5))
    return [pid for _, pid in hits[:limit]]
