"""tool_1 train + tool_2 extract/translate: gaze mapping, regions of interest, heatmap.

Coordinates: raw eye positions are arbitrary sensor units; mapped gaze is normalized screen
coordinates (0..1). Gaze samples sent for a photo are normalized to the photo's box (0..1).
"""
from __future__ import annotations

from dataclasses import dataclass, asdict
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont


# ---------- tool_1 train: calibration_samples -> gaze_mapping ----------

def _features(ex: np.ndarray, ey: np.ndarray) -> np.ndarray:
    # second-order polynomial, the usual choice for video-based eye trackers
    return np.stack([np.ones_like(ex), ex, ey, ex * ey, ex**2, ey**2], axis=1)


@dataclass
class GazeMapping:
    coef_x: list[float]
    coef_y: list[float]
    rmse: float  # in normalized screen units
    n_samples: int

    def apply(self, ex, ey):
        F = _features(np.asarray(ex, float), np.asarray(ey, float))
        return F @ np.array(self.coef_x), F @ np.array(self.coef_y)

    def to_dict(self):
        return asdict(self)


def train_mapping(samples: list[dict]) -> GazeMapping:
    """samples: [{eye_x, eye_y, target_x, target_y}] recorded while following the target."""
    if len(samples) < 12:
        raise ValueError("too few calibration samples (need at least 12)")
    ex = np.array([s["eye_x"] for s in samples], float)
    ey = np.array([s["eye_y"] for s in samples], float)
    tx = np.array([s["target_x"] for s in samples], float)
    ty = np.array([s["target_y"] for s in samples], float)
    F = _features(ex, ey)
    lam = 1e-6 * np.eye(F.shape[1])
    cx = np.linalg.solve(F.T @ F + lam, F.T @ tx)
    cy = np.linalg.solve(F.T @ F + lam, F.T @ ty)
    px, py = F @ cx, F @ cy
    rmse = float(np.sqrt(np.mean((px - tx) ** 2 + (py - ty) ** 2)))
    return GazeMapping(cx.tolist(), cy.tolist(), rmse, len(samples))


# ---------- tool_2 extract: gaze_samples -> rois ----------

GRID = 64


def density(samples: list[dict], grid: int = GRID, sigma: float = 0.04) -> np.ndarray:
    """Gaussian-smoothed gaze density on a grid over the photo (rows=y, cols=x), max-normalized."""
    pts = np.array([[s["x"], s["y"]] for s in samples if 0 <= s["x"] <= 1 and 0 <= s["y"] <= 1], float)
    D = np.zeros((grid, grid))
    if len(pts) == 0:
        return D
    centers = (np.arange(grid) + 0.5) / grid
    gx = np.exp(-((centers[None, :] - pts[:, 0:1]) ** 2) / (2 * sigma**2))  # n x grid
    gy = np.exp(-((centers[None, :] - pts[:, 1:2]) ** 2) / (2 * sigma**2))
    D = gy.T @ gx
    return D / D.max() if D.max() > 0 else D


@dataclass
class ROI:
    x: float
    y: float
    w: float
    h: float
    weight: float  # share of gaze samples inside the region


def extract_rois(samples: list[dict], k: int = 3, threshold: float = 0.5) -> list[ROI]:
    """Top-k regions of highest gaze density: greedy peak picking, each region = connected
    area above `threshold` x peak around that peak."""
    D = density(samples)
    if D.max() == 0:
        return []
    work = D.copy()
    rois: list[ROI] = []
    pts = np.array([[s["x"], s["y"]] for s in samples], float)
    for _ in range(k):
        peak = work.max()
        if peak < 0.15:
            break
        r, c = np.unravel_index(np.argmax(work), work.shape)
        mask = _flood(work, r, c, peak * threshold)
        ys, xs = np.nonzero(mask)
        x0, x1 = xs.min() / GRID, (xs.max() + 1) / GRID
        y0, y1 = ys.min() / GRID, (ys.max() + 1) / GRID
        inside = ((pts[:, 0] >= x0) & (pts[:, 0] <= x1) & (pts[:, 1] >= y0) & (pts[:, 1] <= y1)).mean()
        rois.append(ROI(*(round(float(v), 4) for v in (x0, y0, x1 - x0, y1 - y0)), round(float(inside), 3)))
        # suppress the whole hill around this peak so its halo is not picked as another region
        work[_flood(work, r, c, peak * 0.1)] = 0
    return rois


def _flood(D: np.ndarray, r: int, c: int, thr: float) -> np.ndarray:
    mask = np.zeros_like(D, bool)
    stack = [(r, c)]
    while stack:
        i, j = stack.pop()
        if 0 <= i < D.shape[0] and 0 <= j < D.shape[1] and not mask[i, j] and D[i, j] >= thr:
            mask[i, j] = True
            stack += [(i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)]
    return mask


# ---------- tool_2 translate: gaze_samples + rois + photo -> heatmap ----------

def _colormap(v: np.ndarray) -> np.ndarray:
    """v in 0..1 -> RGB uint8, blue→green→yellow→red."""
    stops = np.array([[0, 0, 255], [0, 200, 120], [255, 230, 0], [230, 0, 0]], float)
    pos = np.clip(v, 0, 1) * (len(stops) - 1)
    i = np.minimum(pos.astype(int), len(stops) - 2)
    f = (pos - i)[..., None]
    return (stops[i] * (1 - f) + stops[i + 1] * f).astype(np.uint8)


def render_heatmap(photo_path: Path, samples: list[dict], rois: list[ROI], out_path: Path) -> Path:
    img = Image.open(photo_path).convert("RGB")
    W, H = img.size
    D = density(samples)
    heat = Image.fromarray((D * 255).astype(np.uint8)).resize((W, H), Image.BILINEAR)
    v = np.asarray(heat, float) / 255
    rgb = _colormap(v)
    alpha = (np.clip(v * 1.4, 0, 1) * 0.6 * 255).astype(np.uint8)
    overlay = Image.fromarray(np.dstack([rgb, alpha]), "RGBA")
    out = Image.alpha_composite(img.convert("RGBA"), overlay)
    draw = ImageDraw.Draw(out)
    font = ImageFont.load_default(size=max(14, W // 40))
    for n, roi in enumerate(rois, 1):
        box = [roi.x * W, roi.y * H, (roi.x + roi.w) * W, (roi.y + roi.h) * H]
        draw.rectangle(box, outline=(255, 255, 255, 255), width=max(2, W // 300))
        draw.text((box[0] + 6, box[1] + 2), str(n), fill=(255, 255, 255, 255), font=font,
                  stroke_width=2, stroke_fill=(0, 0, 0, 255))
    out.convert("RGB").save(out_path, "PNG")
    return out_path
