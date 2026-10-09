"""Process 3 (Interactive Slice Inspection), server side.

[tool_5 select]    select_slice_items: selected_slice + memberships -> slice_images + slice_masks
[tool_5 translate] render_heatmap:     image + mask -> heatmap overlay (slice_heatmaps)
"""
from __future__ import annotations

import io

import numpy as np
from PIL import Image


def select_slice_items(selected_slice: int, memberships: np.ndarray, confidences: np.ndarray,
                       predictions: np.ndarray, labels: np.ndarray) -> list[int]:
    """Indices of the slice's images; misclassified first, then by ascending confidence."""
    idx = np.where(memberships == selected_slice)[0]
    wrong = predictions[idx] != labels[idx]
    order = np.lexsort((confidences[idx], ~wrong))
    return idx[order].tolist()


def _jet(v: np.ndarray) -> np.ndarray:
    r = np.clip(1.5 - np.abs(4 * v - 3), 0, 1)
    g = np.clip(1.5 - np.abs(4 * v - 2), 0, 1)
    b = np.clip(1.5 - np.abs(4 * v - 1), 0, 1)
    return np.stack([r, g, b], -1)


def render_heatmap(image: np.ndarray, mask: np.ndarray, alpha: float = 0.5) -> np.ndarray:
    heat = _jet(mask) * 255
    a = alpha * (0.25 + 0.75 * mask[..., None])
    return np.clip(image * (1 - a) + heat * a, 0, 255).astype(np.uint8)


def png(arr: np.ndarray, scale: int = 1) -> bytes:
    im = Image.fromarray(arr)
    if scale > 1:
        im = im.resize((arr.shape[1] * scale, arr.shape[0] * scale), Image.NEAREST)
    buf = io.BytesIO()
    im.save(buf, format="PNG")
    return buf.getvalue()
