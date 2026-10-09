"""Model steps of the design.

model_1 – a promptable segmentation model: [model_1 extract] in processes 2, 3 and 4.
model_2 – a monocular depth model: [model_2 translate] in process 4.
Both run through llm.call_model with separate system prompts.
"""
from __future__ import annotations

import os

import cv2
import numpy as np

from llm import ModelError, call_model

MODEL_1_SYSTEM = """You are a precise promptable image segmentation model.
You receive photographs and return object outlines as polygons in PIXEL coordinates of the
original image (x to the right, y down, origin at the top-left). Trace the visible silhouette of
the object closely with 8 to 30 vertices in order around the outline. A grid with labelled pixel
coordinates is drawn on the annotated copies to help you measure positions; never outline the grid."""

MODEL_2_SYSTEM = """You are a monocular depth estimation model.
Given a photograph divided into a grid of cells, you estimate for every cell the relative
distance from the camera to the surface seen in that cell: 0.0 = the nearest surface in the
image, 1.0 = the farthest. Be consistent: surfaces on the same plane change smoothly,
objects standing on a floor are slightly nearer than the floor directly behind them."""

GRID_ROWS, GRID_COLS = 12, 16


def _hex_to_bgr(hexstr):
    hexstr = hexstr.lstrip("#")
    r, g, b = (int(hexstr[i:i + 2], 16) for i in (0, 2, 4))
    return (b, g, r)


def _draw_grid(img, step=80):
    h, w = img.shape[:2]
    out = img.copy()
    for x in range(0, w, step):
        cv2.line(out, (x, 0), (x, h), (255, 255, 255), 1)
        cv2.putText(out, str(x), (x + 2, 12), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (0, 0, 0), 2)
        cv2.putText(out, str(x), (x + 2, 12), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (255, 255, 255), 1)
    for y in range(0, h, step):
        cv2.line(out, (0, y), (w, y), (255, 255, 255), 1)
        cv2.putText(out, str(y), (2, y + 12), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (0, 0, 0), 2)
        cv2.putText(out, str(y), (2, y + 12), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (255, 255, 255), 1)
    return out


def _clean_polygon(poly, w, h):
    if not isinstance(poly, list):
        return None
    pts = []
    for p in poly:
        if isinstance(p, (list, tuple)) and len(p) >= 2:
            try:
                pts.append([float(np.clip(float(p[0]), 0, w - 1)), float(np.clip(float(p[1]), 0, h - 1))])
            except (TypeError, ValueError):
                continue
    if len(pts) < 3 or cv2.contourArea(np.float32(pts)) < 16:
        return None
    return [[round(x, 1), round(y, 1)] for x, y in pts]


def validate_key_mask(poly, prompt, w, h):
    """Constraint for r8: the polygon must contain every positive point, exclude negatives,
    and stay within the box when one is given."""
    issues = []
    poly = _clean_polygon(poly, w, h)
    if poly is None:
        return None, ["no valid polygon (needs ≥ 3 vertices and some area)"]
    c = np.float32(poly).reshape(-1, 1, 2)
    for p in prompt.get("pos", []):
        if cv2.pointPolygonTest(c, (float(p[0]), float(p[1])), True) < -4:
            issues.append(f"positive point ({p[0]:.0f},{p[1]:.0f}) lies outside the outline")
    for p in prompt.get("neg", []):
        if cv2.pointPolygonTest(c, (float(p[0]), float(p[1])), True) > 4:
            issues.append(f"negative point ({p[0]:.0f},{p[1]:.0f}) lies inside the outline")
    box = prompt.get("box")
    if box:
        x0, y0, x1, y1 = box
        pad = 0.1 * max(x1 - x0, y1 - y0)
        arr = np.array(poly)
        if (arr[:, 0] < x0 - pad).any() or (arr[:, 0] > x1 + pad).any() or \
           (arr[:, 1] < y0 - pad).any() or (arr[:, 1] > y1 + pad).any():
            issues.append("outline extends beyond the box")
    return poly, issues


def model_1_extract(frame_path: str, work_dir: str, label: str, color: str, prompt: dict):
    """r5 keyframe + r6 label + r7 prompts -> r8 key mask (polygon) with validation report."""
    img = cv2.imread(frame_path)
    h, w = img.shape[:2]
    ann = _draw_grid(img)
    for p in prompt.get("pos", []):
        cv2.drawMarker(ann, (int(p[0]), int(p[1])), (0, 255, 0), cv2.MARKER_CROSS, 14, 3)
    for p in prompt.get("neg", []):
        cv2.drawMarker(ann, (int(p[0]), int(p[1])), (0, 0, 255), cv2.MARKER_TILTED_CROSS, 14, 3)
    if prompt.get("box"):
        x0, y0, x1, y1 = map(int, prompt["box"])
        cv2.rectangle(ann, (x0, y0), (x1, y1), (255, 0, 255), 2)
    os.makedirs(work_dir, exist_ok=True)
    ann_path = os.path.join(work_dir, f"prompt_{os.path.basename(frame_path)}_{abs(hash(label))}.png")
    cv2.imwrite(ann_path, ann)

    def fmt(pts):
        return ", ".join(f"({p[0]:.0f},{p[1]:.0f})" for p in pts) or "none"

    task = f"""Image 1 is the original frame ({w}x{h} px). Image 2 is the same frame with a coordinate
grid and the user's prompts drawn on it.

Object label: "{label}"
Positive points (green +, ON the object): {fmt(prompt.get('pos', []))}
Negative points (red x, NOT the object): {fmt(prompt.get('neg', []))}
Box (magenta, the object lies inside): {prompt.get('box') or 'none'}

Segment the single object instance labelled "{label}" that contains the positive points.
Return JSON: {{"polygon": [[x, y], ...], "confidence": number between 0 and 1}}"""
    images = [os.path.abspath(frame_path), os.path.abspath(ann_path)]
    out = call_model(MODEL_1_SYSTEM, task, images, role="model_1 extract")
    poly, issues = validate_key_mask(out.get("polygon"), prompt, w, h)
    if issues:  # one corrective retry with the validation feedback
        retry = task + "\n\nYour previous answer was rejected: " + "; ".join(issues) + \
            f"\nPrevious polygon: {out.get('polygon')}\nFix it."
        try:
            out2 = call_model(MODEL_1_SYSTEM, retry, images, role="model_1 extract")
            poly2, issues2 = validate_key_mask(out2.get("polygon"), prompt, w, h)
            if poly2 is not None and len(issues2) <= len(issues):
                poly, issues, out = poly2, issues2, out2
        except ModelError:
            pass
    if poly is None:
        raise ModelError("segmentation returned no valid polygon: " + "; ".join(issues))
    return {"polygon": poly, "confidence": float(out.get("confidence", 0) or 0), "issues": issues}


def _draw_seed(frame_path, polygons, out_path):
    """Draw seed masks (r9) on a keyframe for the propagation prompt."""
    img = cv2.imread(frame_path)
    over = img.copy()
    for lab, color, poly in polygons:
        pts = np.int32(np.round(poly))
        cv2.fillPoly(over, [pts], _hex_to_bgr(color))
    img = cv2.addWeighted(over, 0.4, img, 0.6, 0)
    for lab, color, poly in polygons:
        pts = np.int32(np.round(poly))
        cv2.polylines(img, [pts], True, _hex_to_bgr(color), 2)
        x, y = pts[:, 0].min(), max(pts[:, 1].min() - 6, 12)
        cv2.putText(img, lab, (int(x), int(y)), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 0), 3)
        cv2.putText(img, lab, (int(x), int(y)), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1)
    cv2.imwrite(out_path, img)
    return out_path


def model_1_propagate(target_path: str, seeds: list[dict], labels: dict, work_dir: str):
    """r2 frame + r9 seed masks -> r10 masks for this frame: {label: polygon | None}.

    seeds: [{"frame_path", "label", "polygon"}]; labels: {name: color}.
    """
    img = cv2.imread(target_path)
    h, w = img.shape[:2]
    os.makedirs(work_dir, exist_ok=True)
    by_frame: dict[str, list] = {}
    for s in seeds:
        by_frame.setdefault(s["frame_path"], []).append((s["label"], labels[s["label"]], s["polygon"]))
    seed_imgs = []
    for i, (fp, polys) in enumerate(list(by_frame.items())[:4]):
        seed_imgs.append(_draw_seed(fp, polys, os.path.join(work_dir, f"seed_{i}_{os.path.basename(fp)}.png")))
    grid_path = os.path.join(work_dir, f"grid_{os.path.basename(target_path)}.png")
    cv2.imwrite(grid_path, _draw_grid(img))
    names = sorted({s["label"] for s in seeds})
    task = f"""Images 1..{len(seed_imgs)} are reference keyframes of the same scene with object masks
drawn and labelled. Image {len(seed_imgs) + 1} is a new frame ({w}x{h} px) and image
{len(seed_imgs) + 2} is that frame with a coordinate grid.

Track each labelled object into the new frame: {', '.join(names)}.
For every label, outline the same physical object instance in the new frame, or null if it is
not visible. Return JSON: {{"masks": {{"<label>": [[x, y], ...] or null}}}}"""
    images = [os.path.abspath(p) for p in seed_imgs] + [os.path.abspath(target_path), os.path.abspath(grid_path)]
    out = call_model(MODEL_1_SYSTEM, task, images, role="model_1 extract (propagate)")
    masks = out.get("masks", {}) if isinstance(out, dict) else {}
    # constraint: only labels that exist in r6 and were seeded
    return {lab: _clean_polygon(masks.get(lab), w, h) for lab in names}


def model_2_translate(frame_path: str, masks: dict, labels: dict, work_dir: str):
    """r2 frame + r10 masks -> r11 relative depth grid (GRID_ROWS x GRID_COLS, 0 near .. 1 far)."""
    img = cv2.imread(frame_path)
    h, w = img.shape[:2]
    ann = img.copy()
    cw, ch = w / GRID_COLS, h / GRID_ROWS
    for c in range(GRID_COLS + 1):
        cv2.line(ann, (int(c * cw), 0), (int(c * cw), h), (255, 255, 255), 1)
    for r in range(GRID_ROWS + 1):
        cv2.line(ann, (0, int(r * ch)), (w, int(r * ch)), (255, 255, 255), 1)
    for lab, poly in masks.items():
        if poly:
            cv2.polylines(ann, [np.int32(np.round(poly))], True, _hex_to_bgr(labels.get(lab, "#ffffff")), 2)
    os.makedirs(work_dir, exist_ok=True)
    ann_path = os.path.join(work_dir, f"depthgrid_{os.path.basename(frame_path)}.png")
    cv2.imwrite(ann_path, ann)
    names = [lab for lab, p in masks.items() if p]
    task = f"""Image 1 is a photograph ({w}x{h} px). Image 2 is the same photograph divided into
{GRID_ROWS} rows x {GRID_COLS} columns of cells, with these objects outlined: {', '.join(names) or 'none'}.
Depth matters most inside the outlined objects; be careful there.

Return JSON: {{"depth": [[...{GRID_COLS} numbers...], ... {GRID_ROWS} rows]}} with row 0 at the top."""
    out = call_model(MODEL_2_SYSTEM, task, [os.path.abspath(frame_path), os.path.abspath(ann_path)],
                     role="model_2 translate")
    grid = out.get("depth") if isinstance(out, dict) else None
    try:
        arr = np.array(grid, dtype=float)
        if arr.ndim != 2 or arr.size < 4:
            raise ValueError
    except (ValueError, TypeError):
        raise ModelError("depth model returned no numeric grid")
    if arr.shape != (GRID_ROWS, GRID_COLS):  # validate shape: resample to the agreed grid
        arr = cv2.resize(np.float32(arr), (GRID_COLS, GRID_ROWS), interpolation=cv2.INTER_LINEAR)
    arr = np.clip(np.nan_to_num(arr, nan=0.5), 0.0, 1.0)
    return arr.round(3).tolist()
