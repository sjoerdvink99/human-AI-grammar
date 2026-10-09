"""Model steps of the design, each a typed function around `call_model`.

model_1 = video segmentation model: `segment_object` (P2, P3) and `propagate_mask` (P4)
model_2 = monocular depth estimation model: `estimate_depth` (P4)
"""
from __future__ import annotations

import uuid
from pathlib import Path

import numpy as np
from PIL import Image

from .masks import Poly, clip_poly, draw_overlay, point_in_poly, poly_area, snap_to_edges
from .model import ModelError, call_model

# ---------------------------------------------------------------- model_1

MODEL_1_SYSTEM = (
    "You are model_1, an interactive video object segmentation model for indoor drone footage. "
    "You outline exactly one physical object per request as a tight polygon in pixel coordinates "
    "of the given image. You never outline background, walls or floor unless the clicks ask for it."
)

POLYGON = {
    "type": "array",
    "items": {"type": "array", "items": {"type": "number"}, "minItems": 2, "maxItems": 2},
}

SEGMENT_SCHEMA = {
    "type": "object",
    "properties": {
        "polygon": POLYGON,
        "object_seen": {"type": "string", "description": "a few words naming what was outlined"},
    },
    "required": ["polygon", "object_seen"],
}


def _size(path: Path) -> tuple[int, int]:
    with Image.open(path) as im:
        return im.size


def _to_norm(poly_px, w: int, h: int) -> Poly:
    return clip_poly([[x / w, y / h] for x, y in poly_px])


def segment_object(
    frame_path: Path,
    points: list[dict],
    work_dir: Path,
    object_type: str | None = None,
) -> dict:
    """[model_1 extract]: frame + clicks (+ object type in P2) -> segmentation mask polygon.

    `points` are {x, y, positive} in normalized coordinates. Returns
    {"polygon": normalized polygon, "object_seen": str}.
    """
    if not any(p["positive"] for p in points):
        raise ModelError("at least one positive click is required")
    w, h = _size(frame_path)
    marked = draw_overlay(frame_path, work_dir / f"seg_{uuid.uuid4().hex[:8]}.jpg", points=points)
    pos = [f"({p['x'] * w:.0f}, {p['y'] * h:.0f})" for p in points if p["positive"]]
    neg = [f"({p['x'] * w:.0f}, {p['y'] * h:.0f})" for p in points if not p["positive"]]
    prompt = (
        f"Image size: {w} x {h} pixels (x to the right, y down).\n"
        f"Positive clicks (on the target object, green dots): {', '.join(pos)}.\n"
        f"Negative clicks (NOT part of the target, red dots): {', '.join(neg) or 'none'}.\n"
        + (f"The target is a facility of type: {object_type}.\n" if object_type else "")
        + "The first image is the clean frame; the second is the same frame with the clicks drawn.\n"
        "Return a polygon (8-40 vertices, in pixel coordinates of the clean frame) that tightly "
        "outlines the single object under the positive clicks, containing every positive click and "
        "excluding every negative click. Follow the visible object boundary closely."
    )
    feedback = ""
    for attempt in range(2):
        out = call_model(system=MODEL_1_SYSTEM, prompt=prompt + feedback,
                         images=[frame_path, marked], schema=SEGMENT_SCHEMA)
        poly = _to_norm(out.get("polygon") or [], w, h)
        problems = _check(poly, points)
        if not problems:
            break
        feedback = "\n\nYour previous polygon was rejected: " + "; ".join(problems) + ". Fix it."
    else:
        raise ModelError("segmentation failed validation: " + "; ".join(problems))
    snapped = snap_to_edges(frame_path, poly, points)
    if _check(snapped, points):
        snapped = poly
    return {"polygon": snapped, "model_polygon": poly, "object_seen": str(out.get("object_seen", ""))}


def _check(poly: Poly, points: list[dict]) -> list[str]:
    probs = []
    if len(poly) < 3 or poly_area(poly) < 1e-5:
        probs.append("polygon is empty or degenerate")
        return probs
    if poly_area(poly) > 0.9:
        probs.append("polygon covers almost the whole image")
    for p in points:
        inside = point_in_poly(p["x"], p["y"], poly)
        if p["positive"] and not inside:
            probs.append(f"positive click ({p['x']:.2f},{p['y']:.2f} normalized) lies outside")
        if not p["positive"] and inside:
            probs.append(f"negative click ({p['x']:.2f},{p['y']:.2f} normalized) lies inside")
    return probs


PROPAGATE_SCHEMA = {
    "type": "object",
    "properties": {
        "frames": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "frame": {"type": "integer"},
                    "visible": {"type": "boolean"},
                    "polygon": POLYGON,
                },
                "required": ["frame", "visible", "polygon"],
            },
        }
    },
    "required": ["frames"],
}


def propagate_mask(
    source_frame: Path,
    source_poly: Poly,
    next_frames: list[tuple[int, Path]],
    work_dir: Path,
    object_type: str,
) -> list[dict]:
    """[model_1 extract] in P4: carry a confirmed mask forward to consecutive frames.

    Returns [{frame, visible, polygon}] in frame order, truncated after the first frame in
    which the object is no longer visible.
    """
    w, h = _size(source_frame)
    marked = draw_overlay(source_frame, work_dir / f"prop_{uuid.uuid4().hex[:8]}.jpg", poly=source_poly)
    poly_px = [[round(x * w), round(y * h)] for x, y in source_poly]
    listing = "\n".join(f"- frame {i}: image {n + 2}" for n, (i, _) in enumerate(next_frames))
    prompt = (
        f"Image 1 is a reference frame ({w} x {h} px) in which a '{object_type}' is outlined in yellow; "
        f"its polygon in pixels is {poly_px}.\n"
        f"The following images are the next consecutive frames of the same drone video:\n{listing}\n"
        "For each following frame, track the SAME physical object. If at least part of it is visible, "
        "set visible=true and give a tight polygon (pixel coordinates of that frame) around its visible "
        "part. If it has left the view or is fully occluded, set visible=false and polygon=[]."
    )
    out = call_model(system=MODEL_1_SYSTEM, prompt=prompt,
                     images=[marked] + [p for _, p in next_frames], schema=PROPAGATE_SCHEMA)
    by_frame = {int(f.get("frame", -1)): f for f in out.get("frames", [])}
    results = []
    for i, p in next_frames:
        f = by_frame.get(i)
        poly = _to_norm(f.get("polygon") or [], w, h) if f else []
        visible = bool(f and f.get("visible")) and len(poly) >= 3 and poly_area(poly) > 1e-5
        if not visible:
            results.append({"frame": i, "visible": False, "polygon": []})
            break
        results.append({"frame": i, "visible": True, "polygon": snap_to_edges(p, poly)})
    return results


# ---------------------------------------------------------------- model_2

MODEL_2_SYSTEM = (
    "You are model_2, a monocular metric depth estimation model for indoor scenes. "
    "Given one RGB frame you estimate, for a regular grid of cells, the depth in metres "
    "along the camera's optical axis (z-depth) of the visible surface at the cell centre."
)

GRID_W, GRID_H = 16, 9

DEPTH_SCHEMA = {
    "type": "object",
    "properties": {
        "depth_rows": {
            "type": "array",
            "description": f"{GRID_H} rows (top to bottom), each with {GRID_W} depths in metres (left to right)",
            "items": {"type": "array", "items": {"type": "number"}},
        }
    },
    "required": ["depth_rows"],
}


def estimate_depth(frame_path: Path) -> np.ndarray:
    """[model_2 translate]: frame -> coarse metric depth grid (GRID_H x GRID_W, metres)."""
    w, h = _size(frame_path)
    prompt = (
        f"The frame is {w} x {h} px, taken indoors by a small drone at roughly eye height. "
        f"Divide it into a grid of {GRID_W} columns x {GRID_H} rows of equal cells and estimate the z-depth "
        "in metres at the centre of every cell. Use typical indoor dimensions (doors ~2.1 m tall, "
        "ceilings ~2.5-3 m) as scale cues. Return exactly "
        f"{GRID_H} rows of {GRID_W} positive numbers."
    )
    feedback = ""
    for _ in range(2):
        out = call_model(system=MODEL_2_SYSTEM, prompt=prompt + feedback, images=[frame_path], schema=DEPTH_SCHEMA)
        rows = out.get("depth_rows") or []
        if len(rows) == GRID_H and all(len(r) == GRID_W for r in rows):
            grid = np.asarray(rows, float)
            if np.all(np.isfinite(grid)) and np.all(grid > 0):
                return np.clip(grid, 0.1, 60.0)
        feedback = f"\n\nThe previous answer did not have {GRID_H} rows of {GRID_W} positive numbers."
    raise ModelError("depth estimate failed validation")
