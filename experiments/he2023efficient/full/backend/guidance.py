"""tool_2: active-learning selection and attention-guidance computation pipeline.

[tool_2 select]   scores_1 + attention_maps_1 -> candidate_views_1
[tool_2 extract]  negative_points_1 -> negative_regions_1
[tool_2 evaluate] classifier_1 + points/regions -> loss_1
"""
from __future__ import annotations

import numpy as np
import torch

SIZE = 64


def select_candidates(pool_ids: np.ndarray, info: dict, batch_size: int, exclude: set[int]) -> list[int]:
    """Pick the top-scoring pool images, round-robin over mixture components so that each attention mode is covered."""
    score, comp = info["score"], info["component"]
    by_comp: dict[int, list[int]] = {}
    for k in np.argsort(-score):
        pid = int(pool_ids[k])
        if pid in exclude:
            continue
        by_comp.setdefault(int(comp[k]), []).append(k)
    # Order the components by their best score.
    queues = sorted(by_comp.values(), key=lambda q: -score[q[0]])
    chosen: list[int] = []
    while len(chosen) < batch_size and any(queues):
        for q in queues:
            if q and len(chosen) < batch_size:
                chosen.append(q.pop(0))
    return chosen  # indices into pool_ids


def _disc(cx: float, cy: float, r: float) -> np.ndarray:
    yy, xx = np.mgrid[0:SIZE, 0:SIZE]
    return (xx - cx) ** 2 + (yy - cy) ** 2 <= r * r


def _dilate(m: np.ndarray) -> np.ndarray:
    d = m.copy()
    d[1:] |= m[:-1]; d[:-1] |= m[1:]; d[:, 1:] |= m[:, :-1]; d[:, :-1] |= m[:, 1:]
    return d


def extract_negative_regions(image: np.ndarray, points: list[tuple[float, float]], radius: float, tolerance: float) -> np.ndarray:
    """Grow a region from each negative click. The region holds connected pixels with a colour
    similar to the clicked pixel, kept within `radius`, then dilated by 1 px. A small disc around
    the click is always included."""
    region = np.zeros((SIZE, SIZE), bool)
    img = image.astype(np.float32)
    for x, y in points:
        xi, yi = int(np.clip(round(x), 0, SIZE - 1)), int(np.clip(round(y), 0, SIZE - 1))
        allowed = (np.linalg.norm(img - img[yi, xi], axis=2) <= tolerance) & _disc(xi, yi, radius)
        r = np.zeros_like(allowed); r[yi, xi] = True
        for _ in range(int(radius) * 2 + 2):
            nr = _dilate(r) & allowed
            if (nr == r).all():
                break
            r = nr
        region |= _dilate(r) | _disc(xi, yi, 2.5)
    return region


def positive_mask(points: list[tuple[float, float]], radius: float) -> np.ndarray:
    m = np.zeros((SIZE, SIZE), bool)
    for x, y in points:
        m |= _disc(x, y, radius)
    return m


def guidance_loss_torch(cam: torch.Tensor, guides: list[dict]) -> torch.Tensor:
    """Attention-guidance loss. cam: (B, H, W) maps, each summing to 1.

    For each image: (attention mass inside negative regions) + (1 - attention mass inside positive
    discs). A term counts only when the image has clicks of that kind. Returns the mean over images.
    """
    terms = []
    for i, g in enumerate(guides):
        t = cam.new_zeros(())
        if g.get("neg") is not None:
            t = t + (cam[i] * torch.as_tensor(g["neg"], dtype=cam.dtype)).sum()
        if g.get("pos") is not None:
            t = t + (1 - (cam[i] * torch.as_tensor(g["pos"], dtype=cam.dtype)).sum())
        terms.append(t)
    return torch.stack(terms).mean() if terms else cam.new_zeros(())


def per_image_loss(cam: np.ndarray, g: dict) -> dict:
    neg = float((cam * g["neg"]).sum()) if g.get("neg") is not None else None
    pos = float((cam * g["pos"]).sum()) if g.get("pos") is not None else None
    total = (neg or 0.0) + ((1 - pos) if pos is not None else 0.0)
    return {"attention_in_negative": neg, "attention_in_positive": pos, "loss": total}
