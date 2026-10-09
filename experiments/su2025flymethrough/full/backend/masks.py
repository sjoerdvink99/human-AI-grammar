"""Deterministic mask helpers: polygon rasterisation, edge snapping, drawing overlays."""
from __future__ import annotations

from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw

Poly = list[list[float]]  # normalized [x, y] in 0..1


def clip_poly(poly: Poly) -> Poly:
    return [[min(max(float(x), 0.0), 1.0), min(max(float(y), 0.0), 1.0)] for x, y in poly]


def poly_area(poly: Poly) -> float:
    if len(poly) < 3:
        return 0.0
    a = np.asarray(poly)
    x, y = a[:, 0], a[:, 1]
    return float(abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) / 2)


def rasterize(poly: Poly, w: int, h: int) -> np.ndarray:
    m = np.zeros((h, w), np.uint8)
    if len(poly) >= 3:
        pts = np.round(np.asarray(poly) * [w, h]).astype(np.int32)
        cv2.fillPoly(m, [pts], 1)
    return m.astype(bool)


def mask_to_poly(mask: np.ndarray, max_vertices: int = 60) -> Poly:
    h, w = mask.shape
    cnts, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not cnts:
        return []
    c = max(cnts, key=cv2.contourArea)
    eps = 0.002 * cv2.arcLength(c, True)
    approx = cv2.approxPolyDP(c, eps, True)
    while len(approx) > max_vertices:
        eps *= 1.5
        approx = cv2.approxPolyDP(c, eps, True)
    return [[float(p[0][0]) / w, float(p[0][1]) / h] for p in approx]


def point_in_poly(x: float, y: float, poly: Poly) -> bool:
    if len(poly) < 3:
        return False
    c = np.asarray(poly, np.float32).reshape(-1, 1, 2)
    return cv2.pointPolygonTest(c, (float(x), float(y)), False) >= 0


def snap_to_edges(image_path: Path, poly: Poly, points: list[dict] | None = None) -> Poly:
    """Tighten a coarse polygon to image edges with GrabCut, seeded by the polygon and clicks.

    Falls back to the input polygon when GrabCut changes the area implausibly.
    """
    img = cv2.imread(str(image_path))
    if img is None or len(poly) < 3:
        return poly
    h, w = img.shape[:2]
    inside = rasterize(poly, w, h).astype(np.uint8)
    if inside.sum() < 30:
        return poly
    k = max(3, int(0.015 * max(w, h)))
    kernel = np.ones((k, k), np.uint8)
    core = cv2.erode(inside, kernel)
    ring = cv2.dilate(inside, kernel, iterations=2)
    gc = np.full((h, w), cv2.GC_BGD, np.uint8)
    gc[ring > 0] = cv2.GC_PR_BGD
    gc[inside > 0] = cv2.GC_PR_FGD
    gc[core > 0] = cv2.GC_PR_FGD
    for p in points or []:
        cx, cy = int(p["x"] * w), int(p["y"] * h)
        cv2.circle(gc, (cx, cy), max(2, k // 2), cv2.GC_FGD if p["positive"] else cv2.GC_BGD, -1)
    try:
        bgd, fgd = np.zeros((1, 65), np.float64), np.zeros((1, 65), np.float64)
        cv2.grabCut(img, gc, None, bgd, fgd, 4, cv2.GC_INIT_WITH_MASK)
    except cv2.error:
        return poly
    fg = (gc == cv2.GC_FGD) | (gc == cv2.GC_PR_FGD)
    ratio = fg.sum() / max(1, inside.sum())
    if not 0.5 <= ratio <= 1.5:
        return poly
    snapped = mask_to_poly(fg)
    for p in points or []:
        if p["positive"] and not point_in_poly(p["x"], p["y"], snapped):
            return poly
    return snapped if len(snapped) >= 3 else poly


def draw_overlay(src: Path, dst: Path, points: list[dict] | None = None, poly: Poly | None = None) -> Path:
    """Copy of a frame with clicks (green +, red x) and/or a mask outline drawn on it."""
    im = Image.open(src).convert("RGB")
    w, h = im.size
    d = ImageDraw.Draw(im)
    if poly and len(poly) >= 3:
        pts = [(x * w, y * h) for x, y in poly]
        d.line(pts + [pts[0]], fill=(255, 220, 0), width=3)
    r = max(5, w // 90)
    for p in points or []:
        x, y = p["x"] * w, p["y"] * h
        if p["positive"]:
            d.ellipse([x - r, y - r, x + r, y + r], outline=(0, 0, 0), fill=(0, 230, 60), width=2)
        else:
            d.ellipse([x - r, y - r, x + r, y + r], outline=(0, 0, 0), fill=(240, 30, 30), width=2)
    dst.parent.mkdir(parents=True, exist_ok=True)
    im.save(dst, quality=92)
    return dst
