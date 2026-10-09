"""Process 4, [model_2 translate]: video frame -> depth map (a separate model role from model_1)."""
from __future__ import annotations

from pathlib import Path

import cv2
import numpy as np

from ..model_provider import call_model
from .segment import _grid_overlay

SYSTEM = ("You are model_2, a monocular depth estimator for aerial drone images. You report, for a grid of "
          "cells over the image, the distance from the camera to the surface visible at each cell centre. "
          "Use perspective cues: in oblique views the bottom of the image is nearer than the top; roofs and "
          "tall structures are nearer than the ground around them; sky is the farthest value.")

COLS = 16


def grid_shape(w: int, h: int) -> tuple[int, int]:
    return max(4, round(COLS * h / w)), COLS


def estimate_depth(frame_path: Path, work_dir: Path, tag: str) -> dict:
    img = cv2.imread(str(frame_path))
    h, w = img.shape[:2]
    rows, cols = grid_shape(w, h)
    work_dir.mkdir(parents=True, exist_ok=True)
    vis = img.copy()
    for c in range(1, cols):
        cv2.line(vis, (round(c * w / cols), 0), (round(c * w / cols), h), (255, 255, 255), 1)
    for r in range(1, rows):
        cv2.line(vis, (0, round(r * h / rows)), (w, round(r * h / rows)), (255, 255, 255), 1)
    p = work_dir / f"{tag}_depthgrid.png"
    cv2.imwrite(str(p), cv2.addWeighted(vis, 0.35, img, 0.65, 0))
    schema = {"type": "object", "properties": {
        "depth": {"type": "array", "minItems": rows, "maxItems": rows, "items": {
            "type": "array", "minItems": cols, "maxItems": cols, "items": {"type": "number", "minimum": 0}}},
        "units": {"type": "string"}}, "required": ["depth"]}
    prompt = (f"The image ({w}x{h} px) is divided by faint white lines into {rows} rows x {cols} columns of cells. "
              f"Return `depth` as {rows} rows (top to bottom) of {cols} numbers (left to right): the estimated "
              f"distance from the camera to the surface at each cell centre, in metres if you can judge scale, "
              f"otherwise in consistent relative units. Larger = farther.")
    out = call_model(prompt, [p], schema, SYSTEM)
    d = np.array(out.get("depth", []), float)
    if d.ndim != 2 or d.size < 4 or not np.isfinite(d).all() or (d <= 0).all():
        raise ValueError("model_2 returned an invalid depth grid")
    if d.shape != (rows, cols):  # validate shape; resample if the model deviated
        d = cv2.resize(d.astype(np.float32), (cols, rows), interpolation=cv2.INTER_LINEAR).astype(float)
    d = np.maximum(d, 1e-3)
    return {"grid": np.round(d, 3).tolist(), "rows": rows, "cols": cols, "model": out.get("_meta")}


def depth_image(grid, w, h, path: Path) -> None:
    g = np.array(grid, np.float32)
    g = (g - g.min()) / max(1e-6, g.max() - g.min())
    up = cv2.resize(g, (w, h), interpolation=cv2.INTER_CUBIC)
    cv2.imwrite(str(path), cv2.applyColorMap((255 * (1 - np.clip(up, 0, 1))).astype(np.uint8), cv2.COLORMAP_TURBO))
