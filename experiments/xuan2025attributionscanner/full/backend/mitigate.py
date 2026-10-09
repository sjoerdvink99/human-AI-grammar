"""tool_7: attribution-guided noise corruption and model retraining (process 5).

[tool_7 select] select_target_slices: spuriousness_scores + slice_annotations -> target_slices
[tool_7 modify] corrupt_images:       images + attribution_masks + memberships -> corrupted_images
[tool_7 train]  retrain:              corrupted_images + labels -> classifier_{n+1}
"""
from __future__ import annotations

import numpy as np

from . import classifier as clf_mod


def select_target_slices(scores: np.ndarray, annotations: dict[int, str], threshold: float) -> list[int]:
    out = []
    for s, p in enumerate(scores):
        lab = annotations.get(s)
        if lab == "core":
            continue  # expert says it relies on core features: never corrupt
        if lab == "spurious" or p >= threshold:
            out.append(s)
    return out


def corrupt_images(images: np.ndarray, masks: np.ndarray, memberships: np.ndarray, target_slices: list[int],
                   mask_threshold: float = 0.7, sigma: float = 0.5, seed: int = 0) -> tuple[np.ndarray, np.ndarray]:
    """Cover the high-attribution (spurious) region of every image in the target slices with
    Gaussian noise. The noise is centred on the image's own median colour and scaled to the
    image's own spread (times `sigma`), so the covered region does not itself become a new,
    easy-to-learn shortcut. Returns (corrupted_images, boolean array of corrupted rows)."""
    rng = np.random.default_rng(seed)
    out = images.copy()
    hit = np.isin(memberships, target_slices)
    for i in np.where(hit)[0]:
        img = images[i].astype(np.float32)
        region = masks[i] >= mask_threshold
        centre = np.median(img.reshape(-1, 3), axis=0)
        spread = img.reshape(-1, 3).std(axis=0) * sigma * 2
        noise = rng.normal(centre, spread, img.shape)
        out[i][region] = np.clip(noise[region], 0, 255).astype(np.uint8)
    return out, hit


def retrain(corrupted_images: np.ndarray, labels: np.ndarray, class_names: list[str], version: int,
            log=None) -> clf_mod.Classifier:
    return clf_mod.train(corrupted_images, labels, class_names, version, log=log)
