"""dataset_1 (artifact tabular): the image dataset the classifier is fine-tuned on.

Default: a synthetic, deliberately biased shapes dataset. Each class has a coloured
"tag" square in a random corner. In the pretraining split, the tag colour is perfectly
correlated with the class, so a classifier can shortcut on it. In the pool, which
users annotate, the tag is correlated 90% of the time. In the counterfactual test
split, the tag colour is random. That split measures whether the classifier looks at
the shape.

Optional: load an ImageFolder-style directory (one sub-folder per class).
"""
from __future__ import annotations

import math
import os
from dataclasses import dataclass, field

import numpy as np
from PIL import Image, ImageDraw

SIZE = 64
CLASSES = ["circle", "square", "triangle"]
TAG_COLORS = [(230, 40, 40), (40, 200, 60), (50, 90, 235)]
TAG = 14
CORNERS = ["top-left", "top-right", "bottom-left", "bottom-right"]


@dataclass
class Dataset:
    classes: list[str]
    images: np.ndarray  # (N, 64, 64, 3) uint8
    labels: np.ndarray  # (N,)
    split: np.ndarray  # (N,) str: pretrain | pool | val | test
    tag_mask: np.ndarray | None  # (N, 64, 64) bool, ground-truth spurious region (synthetic only)
    tag_corner: list[str] = field(default_factory=list)
    tag_class: list[int] = field(default_factory=list)  # class whose colour the tag has (-1 none)
    synthetic: bool = True

    def indices(self, split: str) -> np.ndarray:
        return np.nonzero(self.split == split)[0]

    def rows(self, ids, predictions=None, annotated=None):
        """Tabular view of the dataset (the 'tabular' medium)."""
        out = []
        for i in ids:
            i = int(i)
            row = {
                "id": i,
                "label": self.classes[int(self.labels[i])],
                "split": str(self.split[i]),
            }
            if self.synthetic:
                row["tag"] = f"{CLASSES[self.tag_class[i]]} colour, {self.tag_corner[i]}" if self.tag_class[i] >= 0 else "none"
                row["tag_matches_label"] = bool(self.tag_class[i] == int(self.labels[i]))
            if predictions is not None and i in predictions:
                p, conf = predictions[i]
                row["prediction"] = self.classes[p]
                row["confidence"] = round(float(conf), 3)
            if annotated is not None:
                row["annotated_round"] = annotated.get(i)
            out.append(row)
        return out


def _draw_shape(draw: ImageDraw.ImageDraw, cls: int, rng: np.random.Generator):
    r = rng.uniform(9, 15)
    cx = rng.uniform(22, 42)
    cy = rng.uniform(22, 42)
    shade = int(rng.uniform(150, 235))
    color = (shade, shade, int(shade * rng.uniform(0.8, 1.0)))
    if cls == 0:
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=color)
    elif cls == 1:
        a = rng.uniform(0, math.pi / 2)
        pts = [(cx + r * math.cos(a + k * math.pi / 2), cy + r * math.sin(a + k * math.pi / 2)) for k in range(4)]
        draw.polygon(pts, fill=color)
    else:
        a = rng.uniform(0, 2 * math.pi)
        pts = [(cx + r * math.cos(a + k * 2 * math.pi / 3), cy + r * math.sin(a + k * 2 * math.pi / 3)) for k in range(3)]
        draw.polygon(pts, fill=color)


def _make_image(cls: int, tag_cls: int, rng: np.random.Generator):
    base = rng.uniform(30, 90, size=3)
    noise = rng.normal(0, 14, size=(SIZE, SIZE, 3))
    arr = np.clip(base + noise, 0, 255).astype(np.uint8)
    img = Image.fromarray(arr)
    draw = ImageDraw.Draw(img)
    _draw_shape(draw, cls, rng)
    mask = np.zeros((SIZE, SIZE), bool)
    corner = CORNERS[int(rng.integers(0, 4))]
    if tag_cls >= 0:
        m = 3
        x0 = m if "left" in corner else SIZE - m - TAG
        y0 = m if "top" in corner else SIZE - m - TAG
        draw.rectangle([x0, y0, x0 + TAG - 1, y0 + TAG - 1], fill=TAG_COLORS[tag_cls])
        mask[y0 : y0 + TAG, x0 : x0 + TAG] = True
    return np.asarray(img), mask, corner


def make_synthetic(seed: int = 0, n_pretrain=1500, n_pool=600, n_val=300, n_test=300) -> Dataset:
    rng = np.random.default_rng(seed)
    images, labels, splits, masks, corners, tags = [], [], [], [], [], []
    plan = [("pretrain", n_pretrain, 1.0), ("pool", n_pool, 0.9), ("val", n_val, 0.9), ("test", n_test, None)]
    for split, n, corr in plan:
        for _ in range(n):
            cls = int(rng.integers(0, len(CLASSES)))
            if corr is None:
                tag_cls = int(rng.integers(0, len(CLASSES)))
            elif rng.random() < corr:
                tag_cls = cls
            else:
                tag_cls = int((cls + rng.integers(1, len(CLASSES))) % len(CLASSES))
            img, mask, corner = _make_image(cls, tag_cls, rng)
            images.append(img); labels.append(cls); splits.append(split)
            masks.append(mask); corners.append(corner); tags.append(tag_cls)
    return Dataset(
        classes=list(CLASSES),
        images=np.stack(images),
        labels=np.array(labels),
        split=np.array(splits),
        tag_mask=np.stack(masks),
        tag_corner=corners,
        tag_class=tags,
        synthetic=True,
    )


def load_image_folder(root: str, seed: int = 0) -> Dataset:
    """ImageFolder layout: root/<class>/<image>. Split 40/40/20 into pretrain/pool/val."""
    classes = sorted(d for d in os.listdir(root) if os.path.isdir(os.path.join(root, d)))
    images, labels = [], []
    for ci, c in enumerate(classes):
        for f in sorted(os.listdir(os.path.join(root, c))):
            try:
                im = Image.open(os.path.join(root, c, f)).convert("RGB").resize((SIZE, SIZE))
            except Exception:
                continue
            images.append(np.asarray(im)); labels.append(ci)
    rng = np.random.default_rng(seed)
    n = len(images)
    order = rng.permutation(n)
    split = np.empty(n, dtype=object)
    for k, i in enumerate(order):
        split[i] = "pretrain" if k < 0.4 * n else ("pool" if k < 0.8 * n else "val")
    return Dataset(
        classes=classes,
        images=np.stack(images),
        labels=np.array(labels),
        split=split.astype(str),
        tag_mask=None,
        tag_corner=["-"] * n,
        tag_class=[-1] * n,
        synthetic=False,
    )
