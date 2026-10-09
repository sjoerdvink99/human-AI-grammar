"""Process 4, tool_3: deterministic 3D localisation.

  [tool_3 translate]  propagated_masks + depth_maps + camera_poses (+ mesh) -> segmentation_clouds
  [tool_3 execute]    segmentation_clouds + mesh                           -> intersection_points
  [tool_3 extract]    intersection_points + object_types                   -> bounding_boxes
"""
from __future__ import annotations

import cv2
import numpy as np
from scipy.optimize import least_squares

from .geometry import Camera, Heightfield
from .segment import rasterize

MAX_POINTS_PER_MASK = 1500
AGREEMENT_TOL = 0.2   # relative distance tolerance between depth-lifted point and mesh hit


def align_depth(grid, cam: Camera, hf: Heightfield) -> dict:
    """Fit metric distance = a * model_depth + b against the mesh, on the grid cell centres."""
    g = np.array(grid, float)
    rows, cols = g.shape
    uu, vv = np.meshgrid((np.arange(cols) + 0.5) * cam.width / cols, (np.arange(rows) + 0.5) * cam.height / rows)
    dirs, _ = cam.rays(np.c_[uu.ravel(), vv.ravel()])
    t = hf.intersect(cam.center, dirs)
    d = g.ravel()
    ok = np.isfinite(t)
    if ok.sum() >= 6:
        def r(p):
            return p[0] * d[ok] + p[1] - t[ok]
        a0 = np.median(t[ok]) / max(1e-6, np.median(d[ok]))
        sol = least_squares(r, [a0, 0.0], loss="soft_l1", f_scale=max(1.0, 0.05 * np.median(t[ok])))
        a, b = sol.x
        if a <= 0:
            a, b = a0, 0.0
        resid = np.abs(a * d[ok] + b - t[ok]) / t[ok]
        return {"a": float(a), "b": float(b), "median_rel_error": float(np.median(resid)), "cells": int(ok.sum())}
    s = float(np.linalg.norm(cam.center)) / max(1e-6, float(np.median(d)))
    return {"a": s, "b": 0.0, "median_rel_error": None, "cells": int(ok.sum())}


def lift_mask(polygon, grid, align: dict, cam: Camera, rng) -> dict:
    """[tool_3 translate]: masked pixels -> world points using the aligned depth map."""
    w, h = cam.width, cam.height
    m = rasterize(polygon, w, h, erode=2)
    if m.sum() < 10:
        m = rasterize(polygon, w, h)
    vs, us = np.nonzero(m)
    if len(us) > MAX_POINTS_PER_MASK:
        k = rng.choice(len(us), MAX_POINTS_PER_MASK, replace=False)
        us, vs = us[k], vs[k]
    uv = np.c_[us + 0.5, vs + 0.5]
    g = np.array(grid, np.float32)
    dense = cv2.resize(g, (w, h), interpolation=cv2.INTER_LINEAR)
    dist = align["a"] * dense[vs, us] + align["b"]
    dirs, _ = cam.rays(uv)
    pts = cam.center + dirs * dist[:, None]
    return {"points": pts, "dirs": dirs, "dist": dist}


def intersect_with_mesh(cloud: dict, cam: Camera, hf: Heightfield) -> dict:
    """[tool_3 execute]: cast the cloud's rays onto the mesh; keep hits consistent with the cloud."""
    t = hf.intersect(cam.center, cloud["dirs"])
    hit = np.isfinite(t)
    agree = hit & (np.abs(t - cloud["dist"]) <= AGREEMENT_TOL * np.maximum(cloud["dist"], 1e-6))
    use = agree if agree.sum() >= max(10, 0.3 * hit.sum()) else hit
    pts = cam.center + cloud["dirs"][use] * t[use, None]
    return {"points": pts, "n_cloud": int(len(t)), "n_hit": int(hit.sum()), "n_agree": int(agree.sum()),
            "used_depth_filter": bool(use is agree)}


def _box_from_points(P: np.ndarray):
    xy = P[:, :2]
    med = np.median(xy, 0)
    dev = np.linalg.norm(xy - med, axis=1)
    mdev = np.median(dev)
    mad = 1.4826 * np.median(np.abs(dev - mdev)) + 1e-6
    P = P[dev <= mdev + 3.0 * mad]
    if len(P) < 5:
        return None
    lo_z, hi_z = np.percentile(P[:, 2], [2, 98])
    # trim the extreme 2% in xy before fitting the footprint rectangle
    xy = P[:, :2].astype(np.float32)
    c = xy.mean(0)
    r = np.linalg.norm(xy - c, axis=1)
    xy = xy[r <= np.percentile(r, 98)]
    (cx, cy), (sx, sy), ang = cv2.minAreaRect(xy)
    if sx < sy:  # length along the box's x axis
        sx, sy, ang = sy, sx, ang + 90
    yaw = float(np.deg2rad(ang % 180))
    # extents: robust percentiles in the box's own axes (mask edges spill onto the ground)
    c, s = np.cos(yaw), np.sin(yaw)
    loc = (P[:, :2] - [cx, cy]) @ np.array([[c, -s], [s, c]])
    (x0, y0), (x1, y1) = np.percentile(loc, 4, axis=0), np.percentile(loc, 96, axis=0)
    sx, sy = x1 - x0, y1 - y0
    mx, my = (x0 + x1) / 2, (y0 + y1) / 2
    cx, cy = cx + c * mx - s * my, cy + s * mx + c * my
    return {"center": [float(cx), float(cy), float((lo_z + hi_z) / 2)],
            "size": [float(max(sx, 0.2)), float(max(sy, 0.2)), float(max(hi_z - lo_z, 0.2))],
            "yaw": yaw, "n_points": int(len(P))}


def _footprint(box):
    cx, cy, _ = box["center"]
    sx, sy, _ = box["size"]
    c, s = np.cos(box["yaw"]), np.sin(box["yaw"])
    loc = np.array([[-sx, -sy], [sx, -sy], [sx, sy], [-sx, sy]]) / 2
    return loc @ np.array([[c, s], [-s, c]]) + [cx, cy]


def _overlap(a, b) -> float:
    pa, pb = _footprint(a).astype(np.float32), _footprint(b).astype(np.float32)
    inter, _ = cv2.intersectConvexConvex(pa, pb)
    small = min(cv2.contourArea(pa), cv2.contourArea(pb))
    return float(inter / small) if small > 0 else 0.0


def extract_boxes(per_object: dict[int, dict]) -> list[dict]:
    """[tool_3 extract]: intersection points per object -> one 3D box per physical facility.

    per_object: {object_id: {"type", "points": (N,3), "frames": [...]}}
    Objects of the same type whose footprints overlap by > 30% are the same facility.
    """
    items = []
    for oid, o in per_object.items():
        if len(o["points"]) < 5:
            continue
        b = _box_from_points(o["points"])
        if b:
            items.append({"object_ids": [oid], "type": o["type"], "points": o["points"], "frames": set(o["frames"]), **b})
    merged = True
    while merged:
        merged = False
        for i in range(len(items)):
            for j in range(i + 1, len(items)):
                a, b = items[i], items[j]
                if a["type"] == b["type"] and _overlap(a, b) > 0.3:
                    P = np.vstack([a["points"], b["points"]])
                    nb = _box_from_points(P)
                    items[i] = {"object_ids": a["object_ids"] + b["object_ids"], "type": a["type"], "points": P,
                                "frames": a["frames"] | b["frames"], **nb}
                    items.pop(j)
                    merged = True
                    break
            if merged:
                break
    out = []
    for k, it in enumerate(sorted(items, key=lambda x: (x["type"], x["center"][0]))):
        corners = _footprint(it)
        out.append({"id": f"F{k + 1}", "type": it["type"], "object_ids": it["object_ids"],
                    "center": [round(v, 2) for v in it["center"]], "size": [round(v, 2) for v in it["size"]],
                    "yaw": round(it["yaw"], 4), "footprint": np.round(corners, 2).tolist(),
                    "n_points": it["n_points"], "frames": sorted(it["frames"])})
    return out
