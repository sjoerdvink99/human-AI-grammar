"""images + labels: the labeled image dataset.

Default: a deterministic synthetic "shapes" dataset with planted spurious features
(red corner tag ~ circle, striped background ~ triangle) and some flipped labels.
Set DATASET_DIR to an ImageFolder-style directory (class subfolders) to use real data.
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field

import numpy as np
from PIL import Image, ImageDraw

SIZE = 64


@dataclass
class Dataset:
    images: np.ndarray          # uint8 [N, 64, 64, 3]
    labels: np.ndarray          # int64 [N]
    class_names: list[str]
    meta: dict = field(default_factory=dict)  # ground-truth of planted problems (synthetic only)


@dataclass
class Splits:
    train: Dataset   # images_1 / labels_1: the dataset analysed and mitigated
    test: Dataset    # held-out split used to report classifier accuracy


SHAPES = ["circle", "square", "triangle"]


def _draw_sample(rng: np.random.Generator, cls: int, tag: bool, stripes: bool) -> np.ndarray:
    base = rng.integers(70, 160)
    bg = np.clip(rng.normal(base, 18, (SIZE, SIZE, 3)), 0, 255).astype(np.uint8)
    if stripes:
        period = int(rng.integers(5, 8))
        for y in range(0, SIZE, period):
            bg[y:y + 2, :, :] = np.clip(bg[y:y + 2, :, :].astype(int) + 60, 0, 255)
    img = Image.fromarray(bg)
    d = ImageDraw.Draw(img)
    r = int(rng.integers(9, 16))
    cx = int(rng.integers(20, SIZE - 20))
    cy = int(rng.integers(20, SIZE - 20))
    off = int(rng.integers(45, 80)) * int(rng.choice([-1, 1]))
    col = tuple(int(np.clip(base + off + rng.integers(-20, 21), 0, 255)) for _ in range(3))
    if cls == 0:
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=col)
    elif cls == 1:
        d.rectangle([cx - r, cy - r, cx + r, cy + r], fill=col)
    else:
        d.polygon([(cx, cy - r), (cx - r, cy + r), (cx + r, cy + r)], fill=col)
    if tag:
        corner = int(rng.integers(0, 4))
        x0 = 2 if corner in (0, 2) else SIZE - 12
        y0 = 2 if corner in (0, 1) else SIZE - 12
        d.rectangle([x0, y0, x0 + 9, y0 + 9], fill=(230, 20, 20))
    arr = np.asarray(img).astype(np.int16)
    arr = arr + rng.normal(0, 18, arr.shape).astype(np.int16)
    return np.clip(arr, 0, 255).astype(np.uint8)


def synthetic(n: int, seed: int, spurious: bool, flip_rate: float) -> Dataset:
    rng = np.random.default_rng(seed)
    labels = rng.integers(0, 3, n)
    tags = np.zeros(n, bool)
    stripes = np.zeros(n, bool)
    for i, c in enumerate(labels):
        if spurious:
            tags[i] = rng.random() < (0.93 if c == 0 else 0.03)
            stripes[i] = rng.random() < (0.93 if c == 2 else 0.03)
        else:
            tags[i] = rng.random() < 0.33
            stripes[i] = rng.random() < 0.33
    images = np.stack([_draw_sample(rng, int(c), bool(t), bool(s)) for c, t, s in zip(labels, tags, stripes)])
    true_labels = labels.copy()
    flipped = rng.random(n) < flip_rate
    labels = labels.copy()
    labels[flipped] = (labels[flipped] + rng.integers(1, 3, flipped.sum())) % 3
    return Dataset(images, labels.astype(np.int64), list(SHAPES),
                   {"tag": tags, "stripes": stripes, "flipped": flipped, "true_labels": true_labels})


def load_imagefolder(root: str, seed: int = 0, test_frac: float = 0.2) -> Splits:
    classes = sorted(d for d in os.listdir(root) if os.path.isdir(os.path.join(root, d)))
    imgs, labs = [], []
    for ci, c in enumerate(classes):
        for f in sorted(os.listdir(os.path.join(root, c))):
            if f.lower().endswith((".png", ".jpg", ".jpeg", ".bmp", ".webp")):
                im = Image.open(os.path.join(root, c, f)).convert("RGB").resize((SIZE, SIZE))
                imgs.append(np.asarray(im))
                labs.append(ci)
    images, labels = np.stack(imgs), np.array(labs, np.int64)
    perm = np.random.default_rng(seed).permutation(len(labels))
    k = int(len(perm) * (1 - test_frac))
    tr, te = perm[:k], perm[k:]
    return Splits(Dataset(images[tr], labels[tr], classes), Dataset(images[te], labels[te], classes))


def load(n_train: int = 3000, n_test: int = 600) -> Splits:
    root = os.environ.get("DATASET_DIR")
    if root:
        return load_imagefolder(root)
    return Splits(synthetic(n_train, 1, spurious=True, flip_rate=0.03),
                  synthetic(n_test, 2, spurious=False, flip_rate=0.0))
