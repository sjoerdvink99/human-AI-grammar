"""images_1 + labels_1: the analysis dataset.

Default: a synthetic 3-class shapes dataset with a planted spurious cue
(a red patch in the top-left corner). In the pre-training split the patch
co-occurs with "circle" 95% of the time; in the analysis split it appears
on half of all images regardless of class, so slices of errors emerge.
"""
from __future__ import annotations

import os
from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageDraw

SIZE = 64
CLASSES = ["circle", "square", "triangle"]


@dataclass
class Dataset:
    images: np.ndarray  # uint8 [N, 64, 64, 3]  (images_1)
    labels: np.ndarray  # int [N]               (labels_1)
    classes: list[str]
    has_patch: np.ndarray | None = None  # ground truth of the planted cue (synthetic only)


def _draw(rng: np.random.Generator, cls: int, patch: bool) -> np.ndarray:
    bg = rng.integers(30, 110, size=3)
    noise = rng.normal(0, 12, size=(SIZE, SIZE, 3))
    arr = np.clip(bg[None, None, :] + noise, 0, 255).astype(np.uint8)
    img = Image.fromarray(arr)
    d = ImageDraw.Draw(img)
    color = tuple(int(c) for c in rng.integers(150, 255, size=3))
    r = int(rng.integers(10, 17))
    cx = int(rng.integers(r + 18, SIZE - r - 4))
    cy = int(rng.integers(r + 18, SIZE - r - 4))
    if cls == 0:
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=color)
    elif cls == 1:
        d.rectangle([cx - r, cy - r, cx + r, cy + r], fill=color)
    else:
        d.polygon([(cx, cy - r), (cx - r, cy + r), (cx + r, cy + r)], fill=color)
    if patch:
        s = int(rng.integers(9, 13))
        d.rectangle([2, 2, 2 + s, 2 + s], fill=(230, 20, 20))
    return np.asarray(img, dtype=np.uint8)


def synthetic(n: int, spurious_rate: float | None, seed: int) -> Dataset:
    """spurious_rate: P(patch | circle) with P(patch | other) = 1 - rate.
    None means the patch is independent of the class (p = 0.5)."""
    rng = np.random.default_rng(seed)
    labels = rng.integers(0, len(CLASSES), size=n)
    patches = np.zeros(n, dtype=bool)
    images = np.zeros((n, SIZE, SIZE, 3), dtype=np.uint8)
    for i, y in enumerate(labels):
        if spurious_rate is None:
            p = 0.5
        else:
            p = spurious_rate if y == 0 else 1 - spurious_rate
        patches[i] = rng.random() < p
        images[i] = _draw(rng, int(y), bool(patches[i]))
    return Dataset(images, labels.astype(np.int64), list(CLASSES), patches)


def load_folder(path: str) -> Dataset:
    """Load `path/<class>/*.png|jpg` resized to 64x64."""
    classes = sorted(d for d in os.listdir(path) if os.path.isdir(os.path.join(path, d)))
    imgs, labels = [], []
    for ci, c in enumerate(classes):
        for f in sorted(os.listdir(os.path.join(path, c))):
            if f.lower().endswith((".png", ".jpg", ".jpeg")):
                im = Image.open(os.path.join(path, c, f)).convert("RGB").resize((SIZE, SIZE))
                imgs.append(np.asarray(im, dtype=np.uint8))
                labels.append(ci)
    return Dataset(np.stack(imgs), np.array(labels, dtype=np.int64), classes)
