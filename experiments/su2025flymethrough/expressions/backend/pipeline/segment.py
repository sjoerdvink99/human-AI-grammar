"""[model_1 extract]: the segmentation model.

Two uses of the same model role (one system prompt, one output schema):
  * process 2/3: annotation_points -> masks (one object in one selected frame)
  * process 4:   confirmed_masks -> propagated_masks (same objects in other video frames)
Masks are polygons in pixel coordinates; every output is validated here, where it is produced.
"""
from __future__ import annotations

from pathlib import Path

import cv2
import numpy as np

from ..model_provider import call_model

SYSTEM = ("You are model_1, a precise image segmentation model for aerial drone imagery. You outline "
          "objects as polygons in pixel coordinates of the image you are given (origin top-left, x to the "
          "right, y down). Trace the visible outline of the whole object, including walls or sides seen "
          "obliquely, with 8-40 vertices. Never include surrounding ground, shadows, or neighbouring objects.")

POLY = {"type": "array", "minItems": 3, "maxItems": 80,
        "items": {"type": "array", "items": {"type": "number"}, "minItems": 2, "maxItems": 2}}

SEG_SCHEMA = {"type": "object", "properties": {
    "polygon": POLY,
    "confidence": {"type": "number", "minimum": 0, "maximum": 1},
    "note": {"type": "string"}}, "required": ["polygon", "confidence"]}

PROP_SCHEMA = {"type": "object", "properties": {"objects": {"type": "array", "items": {
    "type": "object", "properties": {
        "object_id": {"type": "integer"},
        "visible": {"type": "boolean"},
        "polygon": POLY},
    "required": ["object_id", "visible"]}}}, "required": ["objects"]}


def _grid_overlay(img: np.ndarray, step: int = 100) -> np.ndarray:
    """Faint pixel grid with coordinate labels so the model can read positions."""
    out = img.copy()
    h, w = out.shape[:2]
    ov = out.copy()
    for x in range(step, w, step):
        cv2.line(ov, (x, 0), (x, h), (255, 255, 255), 1)
        cv2.putText(out, str(x), (x + 2, 12), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (255, 255, 255), 1, cv2.LINE_AA)
    for y in range(step, h, step):
        cv2.line(ov, (0, y), (w, y), (255, 255, 255), 1)
        cv2.putText(out, str(y), (2, y - 2), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (255, 255, 255), 1, cv2.LINE_AA)
    return cv2.addWeighted(ov, 0.25, out, 0.75, 0)


def _clean_polygon(poly, w, h):
    p = np.array(poly, float).reshape(-1, 2)
    p[:, 0] = np.clip(p[:, 0], 0, w - 1)
    p[:, 1] = np.clip(p[:, 1], 0, h - 1)
    return p


def polygon_area(p) -> float:
    p = np.asarray(p, float)
    return float(abs(cv2.contourArea(p.astype(np.float32)))) if len(p) >= 3 else 0.0


def validate_mask(poly, points, w, h):
    """Return (clean polygon, warnings). Enforces the meaning of annotation points."""
    warnings = []
    p = _clean_polygon(poly, w, h)
    area = polygon_area(p)
    if len(p) < 3 or area < 30:
        return None, ["mask is empty or too small"]
    if area > 0.6 * w * h:
        warnings.append("mask covers most of the frame")
    c = p.astype(np.float32).reshape(-1, 1, 2)
    for pt in points:
        d = cv2.pointPolygonTest(c, (float(pt["x"]), float(pt["y"])), True)
        if pt["positive"] and d < -4:
            warnings.append(f"include point ({pt['x']:.0f},{pt['y']:.0f}) is outside the mask")
        if not pt["positive"] and d > 4:
            warnings.append(f"exclude point ({pt['x']:.0f},{pt['y']:.0f}) is inside the mask")
    return p, warnings


def segment_from_points(frame_path: Path, points: list[dict], object_type: str, work_dir: Path, tag: str) -> dict:
    """annotation_points_n (+ selected frame, object type) -> masks_n for one object."""
    img = cv2.imread(str(frame_path))
    h, w = img.shape[:2]
    vis = _grid_overlay(img)
    for pt in points:
        x, y = int(round(pt["x"])), int(round(pt["y"]))
        if pt["positive"]:
            cv2.circle(vis, (x, y), 7, (0, 255, 0), 2)
            cv2.drawMarker(vis, (x, y), (0, 255, 0), cv2.MARKER_CROSS, 10, 2)
        else:
            cv2.circle(vis, (x, y), 7, (0, 0, 255), 2)
            cv2.drawMarker(vis, (x, y), (0, 0, 255), cv2.MARKER_TILTED_CROSS, 10, 2)
    work_dir.mkdir(parents=True, exist_ok=True)
    clean = work_dir / f"{tag}_frame.png"
    marked = work_dir / f"{tag}_points.png"
    cv2.imwrite(str(clean), img)
    cv2.imwrite(str(marked), vis)
    pos = [f"({p['x']:.0f}, {p['y']:.0f})" for p in points if p["positive"]]
    neg = [f"({p['x']:.0f}, {p['y']:.0f})" for p in points if not p["positive"]]
    prompt = (f"Image 1 is a drone video frame of {w}x{h} pixels. Image 2 is the same frame with a coordinate "
              f"grid and the annotator's clicks: green circles mark points ON the object, red crosses mark points "
              f"NOT on the object.\n"
              f"Object type: {object_type}.\n"
              f"Include points: {', '.join(pos) or 'none'}.\nExclude points: {', '.join(neg) or 'none'}.\n"
              f"Return the polygon outlining the single {object_type} that contains all include points and none of "
              f"the exclude points, in pixel coordinates of the {w}x{h} image.")
    feedback = ""
    last = None
    for attempt in range(2):
        out = call_model(prompt + feedback, [clean, marked], SEG_SCHEMA, SYSTEM)
        poly, warnings = validate_mask(out.get("polygon", []), points, w, h)
        last = {"polygon": None if poly is None else np.round(poly, 1).tolist(), "warnings": warnings,
                "confidence": out.get("confidence"), "note": out.get("note", ""), "model": out.get("_meta"),
                "attempts": attempt + 1}
        if poly is not None and not warnings:
            break
        feedback = ("\n\nYour previous polygon was rejected: " + "; ".join(warnings or ["empty"]) +
                    ". Correct it so all include points are inside and all exclude points outside.")
    last["valid"] = last["polygon"] is not None and not any("point" in x for x in last["warnings"])
    return last


def _draw_reference(img, objects):
    vis = img.copy()
    for o in objects:
        p = np.array(o["polygon"], np.int32).reshape(-1, 1, 2)
        ov = vis.copy()
        cv2.fillPoly(ov, [p], (0, 220, 255))
        vis = cv2.addWeighted(ov, 0.3, vis, 0.7, 0)
        cv2.polylines(vis, [p], True, (0, 220, 255), 2)
        m = p.reshape(-1, 2).mean(0).astype(int)
        label = f"#{o['id']}"
        cv2.putText(vis, label, (int(m[0]) - 10, int(m[1]) + 5), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 0), 3, cv2.LINE_AA)
        cv2.putText(vis, label, (int(m[0]) - 10, int(m[1]) + 5), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 1, cv2.LINE_AA)
    return vis


def propagate(references: list[dict], target_path: Path, work_dir: Path, tag: str) -> dict:
    """confirmed_masks_1 (in their reference frames) -> propagated masks in one target frame.

    references: [{"frame_path", "objects": [{"id", "type", "polygon"}]}]
    """
    work_dir.mkdir(parents=True, exist_ok=True)
    images, lines = [], []
    for k, ref in enumerate(references):
        img = cv2.imread(str(ref["frame_path"]))
        p = work_dir / f"{tag}_ref{k}.png"
        cv2.imwrite(str(p), _draw_reference(img, ref["objects"]))
        images.append(p)
        for o in ref["objects"]:
            lines.append(f"#{o['id']}: {o['type']} (outlined in reference image {k + 1})")
    tgt = cv2.imread(str(target_path))
    h, w = tgt.shape[:2]
    tp = work_dir / f"{tag}_target.png"
    cv2.imwrite(str(tp), _grid_overlay(tgt))
    images.append(tp)
    ids = sorted({o["id"] for r in references for o in r["objects"]})
    prompt = (f"Images 1-{len(references)} are reference frames from a drone video with confirmed object masks "
              f"(yellow outlines, labelled with ids). The last image is another frame of the same video "
              f"({w}x{h} pixels, with a faint coordinate grid). The drone moved, so objects shift, rotate and change "
              f"perspective.\nObjects:\n" + "\n".join(lines) +
              f"\n\nFor every object id ({', '.join(map(str, ids))}) say whether the same physical object is visible "
              f"in the last image and, if visible, return its polygon in that image's pixel coordinates. Identify "
              f"objects by their position relative to roads, buildings and other landmarks, not just by type.")
    out = call_model(prompt, images, PROP_SCHEMA, SYSTEM)
    res = {}
    for o in out.get("objects", []):
        oid = o.get("object_id")
        if oid not in ids or not o.get("visible") or not o.get("polygon"):
            continue
        poly, warn = validate_mask(o["polygon"], [], w, h)
        if poly is not None:
            res[int(oid)] = {"polygon": np.round(poly, 1).tolist(), "warnings": warn}
    return {"masks": res, "model": out.get("_meta")}


def rasterize(poly, w, h, erode: int = 0) -> np.ndarray:
    m = np.zeros((h, w), np.uint8)
    cv2.fillPoly(m, [np.array(poly, np.int32).reshape(-1, 1, 2)], 1)
    if erode:
        m = cv2.erode(m, np.ones((2 * erode + 1, 2 * erode + 1), np.uint8))
    return m.astype(bool)
