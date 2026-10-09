"""Deterministic stand-ins for model_1/2/3, used when MODEL_PROVIDER=mock.

They look at pixel colours of each tile (purple nuclei, near-black condensed chromatin)
so tests and offline demos produce plausible, repeatable numbers.
"""
from __future__ import annotations

from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image


def _components(mask: np.ndarray, min_size: int) -> list[tuple[float, float, int]]:
    h, w = mask.shape
    seen = np.zeros_like(mask, dtype=bool)
    out = []
    ys, xs = np.nonzero(mask)
    for y0, x0 in zip(ys, xs):
        if seen[y0, x0]:
            continue
        q = deque([(y0, x0)])
        seen[y0, x0] = True
        pts = []
        while q:
            y, x = q.popleft()
            pts.append((y, x))
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = y + dy, x + dx
                if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    q.append((ny, nx))
        if len(pts) >= min_size:
            arr = np.array(pts)
            out.append((float(arr[:, 1].mean()), float(arr[:, 0].mean()), len(pts)))
    return out


def _analyse(path: Path) -> dict:
    img = Image.open(path).convert("RGB")
    w, h = img.size
    small = np.asarray(img.resize((max(1, w // 2), max(1, h // 2)))).astype(int)
    r, g, b = small[..., 0], small[..., 1], small[..., 2]
    nuclei = (r < 190) & (b > g + 25)
    dark = (r + g + b) < 260
    nuc = _components(nuclei | dark, 6)
    mit = _components(dark, 4)
    sw, sh = small.shape[1], small.shape[0]
    return {
        "cells": len(nuc),
        "nuclear_fraction": float((nuclei | dark).mean()),
        "mitoses": [
            {"x": x / sw, "y": y / sh, "score": min(0.99, 0.45 + size / 120)} for x, y, size in mit
        ],
    }


def run(role: str, prompt: str, images: list[Path]) -> dict:
    tiles = []
    for p in images:
        a = _analyse(p)
        tid = p.stem
        if role == "model_1":
            tiles.append({"tile_id": tid, "cell_count": a["cells"]})
        elif role == "model_2":
            tiles.append({"tile_id": tid, "score": round(min(1.0, a["nuclear_fraction"] * 2.2), 3)})
        elif role == "model_3":
            tiles.append({"tile_id": tid, "candidates": [
                {"x": round(m["x"], 3), "y": round(m["y"], 3), "score": round(m["score"], 3)}
                for m in a["mitoses"]
            ]})
        else:
            raise ValueError(role)
    return {"tiles": tiles}
