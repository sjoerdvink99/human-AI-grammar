"""dataset_1 (artifact tabular): a synthetic shapes dataset with a spurious corner marker.

Class 0 = horizontal bar, class 1 = vertical bar. In the *train* split a small red marker in the
top-left corner co-occurs with class 1 (probability ``bias``) — a shortcut a classifier
can learn instead of the shape. In the *test* split the marker is independent of the label.
The *conflict* subset of test contains images where marker and label disagree with the
training correlation; accuracy there reveals reliance on the shortcut.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

IMG = 32
MARKER = (1, 1, 7)  # top, left, size (pixels)
COLORS = np.array(
    [[0.2, 0.5, 1.0], [0.2, 0.85, 0.3], [0.95, 0.85, 0.2], [0.9, 0.9, 0.9], [0.7, 0.4, 0.95]],
    dtype=np.float32,
)
CLASS_NAMES = ["horizontal", "vertical"]


@dataclass
class Dataset:
    images: np.ndarray  # [N, 3, 32, 32] float32 in [0, 1]
    labels: np.ndarray  # [N] int64
    split: np.ndarray  # [N] str: "train" | "test"
    has_marker: np.ndarray  # [N] bool

    def __len__(self) -> int:
        return len(self.labels)

    def indices(self, split: str) -> np.ndarray:
        return np.nonzero(self.split == split)[0]

    def conflict_indices(self) -> np.ndarray:
        test = self.split == "test"
        conflict = self.has_marker != (self.labels == 1)
        return np.nonzero(test & conflict)[0]

    def rows(self) -> list[dict]:
        return [
            {
                "id": int(i),
                "split": str(self.split[i]),
                "label": CLASS_NAMES[int(self.labels[i])],
                "has_marker": bool(self.has_marker[i]),
            }
            for i in range(len(self))
        ]


def _draw(rng: np.random.Generator, label: int, marker: bool) -> np.ndarray:
    img = np.clip(rng.normal(0.35, 0.08, size=(IMG, IMG)), 0, 1).astype(np.float32)
    img = np.repeat(img[None], 3, axis=0)
    color = COLORS[rng.integers(len(COLORS))]
    half_len = rng.integers(5, 9)
    half_w = 1
    cy, cx = rng.integers(12, 22, size=2)
    yy, xx = np.mgrid[0:IMG, 0:IMG]
    if label == 0:  # horizontal bar
        mask = (np.abs(yy - cy) <= half_w) & (np.abs(xx - cx) <= half_len)
    else:  # vertical bar
        mask = (np.abs(xx - cx) <= half_w) & (np.abs(yy - cy) <= half_len)
    img[:, mask] = color[:, None]
    if marker:
        t, l, s = MARKER
        img[:, t : t + s, l : l + s] = np.array([1.0, 0.1, 0.1], dtype=np.float32)[:, None, None]
    return img


def make_dataset(n_train: int = 2000, n_test: int = 600, bias: float = 0.95, seed: int = 0) -> Dataset:
    rng = np.random.default_rng(seed)
    imgs, labels, splits, markers = [], [], [], []
    for split, n in (("train", n_train), ("test", n_test)):
        for _ in range(n):
            y = int(rng.integers(2))
            if split == "train":
                m = bool(rng.random() < (bias if y == 1 else 1 - bias))
            else:
                m = bool(rng.random() < 0.5)
            imgs.append(_draw(rng, y, m))
            labels.append(y)
            splits.append(split)
            markers.append(m)
    return Dataset(
        images=np.stack(imgs),
        labels=np.array(labels, dtype=np.int64),
        split=np.array(splits),
        has_marker=np.array(markers),
    )
