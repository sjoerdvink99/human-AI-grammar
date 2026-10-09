"""Dataset handling: images_1, labels_1, label_statistics_1, and the [tool decompose] split."""
from __future__ import annotations

import csv
import io
import random
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np


@dataclass
class Dataset:
    root: Path                      # directory with image files
    images: list[str]               # images_1: image ids (file names)
    label_names: list[str]
    labels: np.ndarray              # labels_1: (n_images, n_labels) of 0/1

    def label_row(self, image_id: str) -> dict[str, int]:
        i = self.images.index(image_id)
        return {l: int(self.labels[i, j]) for j, l in enumerate(self.label_names)}

    def index(self) -> dict[str, int]:
        return {im: i for i, im in enumerate(self.images)}


def parse_labels_csv(text: str, available: set[str]) -> tuple[list[str], list[str], np.ndarray]:
    """Accepts `image,<label…>` with 0/1 columns, or `image,labels` with '|'-separated names."""
    reader = csv.reader(io.StringIO(text))
    header = [h.strip() for h in next(reader)]
    if len(header) < 2:
        raise ValueError("labels.csv needs an image column and at least one label column")
    rows = [r for r in reader if r and r[0].strip()]
    if len(header) == 2 and header[1].lower() in {"labels", "findings"}:
        names = sorted({l.strip() for r in rows for l in r[1].split("|") if l.strip() and l.strip().lower() != "no finding"})
        images, mat = [], []
        for r in rows:
            present = {l.strip() for l in r[1].split("|")}
            images.append(r[0].strip())
            mat.append([1 if n in present else 0 for n in names])
    else:
        names = header[1:]
        images, mat = [], []
        for r in rows:
            images.append(r[0].strip())
            vals = []
            for v in r[1:1 + len(names)]:
                v = v.strip().lower()
                vals.append(1 if v in {"1", "1.0", "true", "yes", "y"} else 0)
            mat.append(vals + [0] * (len(names) - len(vals)))
    keep = [i for i, im in enumerate(images) if im in available]
    missing = len(images) - len(keep)
    if not keep:
        raise ValueError("no image in labels.csv matches an uploaded image file name")
    images = [images[i] for i in keep]
    labels = np.array([mat[i] for i in keep], dtype=np.int64)
    if missing:
        print(f"[data] {missing} label rows had no matching image and were skipped")
    return images, names, labels


def extract_label_statistics(ds: Dataset) -> dict:
    """[tool extract] -> label_statistics_1: frequencies and co-occurrence counts."""
    L = ds.labels
    freq = L.sum(axis=0)
    co = (L.T @ L)
    per_image = L.sum(axis=1)
    return {
        "n_images": int(len(ds.images)),
        "labels": ds.label_names,
        "frequency": [
            {"label": l, "count": int(freq[j]), "fraction": float(freq[j] / max(1, len(ds.images)))}
            for j, l in enumerate(ds.label_names)
        ],
        "cooccurrence": co.astype(int).tolist(),
        "labels_per_image": {str(k): int((per_image == k).sum()) for k in range(int(per_image.max()) + 1)},
    }


def decompose_split(ds: Dataset, val_fraction: float, test_fraction: float, seed: int) -> dict[str, list[str]]:
    """[tool decompose] -> training_images_1, validation_images_1, test_images_1.

    Iterative stratification-lite: images are grouped by their label combination and each
    group is split proportionally, so rare label combinations appear in every split.
    """
    rng = random.Random(seed)
    groups: dict[tuple, list[str]] = {}
    for i, im in enumerate(ds.images):
        groups.setdefault(tuple(ds.labels[i].tolist()), []).append(im)
    train, val, test = [], [], []
    for key in sorted(groups):
        items = groups[key][:]
        rng.shuffle(items)
        n = len(items)
        n_test = int(round(n * test_fraction))
        n_val = int(round(n * val_fraction))
        test += items[:n_test]
        val += items[n_test:n_test + n_val]
        train += items[n_test + n_val:]
    if not val or not test or not train:
        raise ValueError("split produced an empty set; upload more images or change fractions")
    return {"training_images": train, "validation_images": val, "test_images": test}
