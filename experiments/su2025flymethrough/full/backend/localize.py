"""Process 4 tool_3: depth-guided ray casting and oriented bounding boxes."""
from __future__ import annotations

import numpy as np
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

from .masks import rasterize

SAMPLES_PER_MASK = 400
DEPTH_TOLERANCE = 0.35  # relative depth window around the depth estimate


def _bilinear(grid: np.ndarray, u: np.ndarray, v: np.ndarray, w: int, h: int) -> np.ndarray:
    gh, gw = grid.shape
    gx = np.clip(u / w * gw - 0.5, 0, gw - 1)
    gy = np.clip(v / h * gh - 0.5, 0, gh - 1)
    x0, y0 = np.floor(gx).astype(int), np.floor(gy).astype(int)
    x1, y1 = np.minimum(x0 + 1, gw - 1), np.minimum(y0 + 1, gh - 1)
    fx, fy = gx - x0, gy - y0
    return (grid[y0, x0] * (1 - fx) * (1 - fy) + grid[y0, x1] * fx * (1 - fy)
            + grid[y1, x0] * (1 - fx) * fy + grid[y1, x1] * fx * fy)


def depth_scale(depth: np.ndarray, pose: dict, points: np.ndarray, obs: dict | None) -> float | None:
    """Scale that maps model_2 metric depth into the (up-to-scale) SfM frame for one view."""
    if not obs or len(obs["ids"]) < 5:
        return None
    uv = np.asarray(obs["uv"])
    ids = np.asarray(obs["ids"], int)
    R, t = np.asarray(pose["R"]), np.asarray(pose["t"])
    z = (points[ids] @ R.T + t)[:, 2]
    d = _bilinear(depth, uv[:, 0], uv[:, 1], pose["w"], pose["h"])
    ok = (z > 0) & (d > 0)
    if ok.sum() < 5:
        return None
    return float(np.median(z[ok] / d[ok]))


def mask_rays(poly, pose: dict, rng: np.random.Generator):
    """Sample pixels inside a mask; return pixel coords and world-space unit ray directions."""
    w, h = pose["w"], pose["h"]
    m = rasterize(poly, w, h)
    vs, us = np.nonzero(m)
    if len(us) == 0:
        return None
    if len(us) > SAMPLES_PER_MASK:
        pick = rng.choice(len(us), SAMPLES_PER_MASK, replace=False)
        us, vs = us[pick], vs[pick]
    u, v = us + 0.5, vs + 0.5
    dc = np.stack([(u - pose["cx"]) / pose["f"], (v - pose["cy"]) / pose["f"], np.ones_like(u)], 1)
    R = np.asarray(pose["R"])
    return u, v, dc, dc @ R  # camera-frame (z=1) dirs, world dirs (R^T d)


def segmentation_cloud(poly, pose: dict, depth: np.ndarray, scale: float, rng) -> dict | None:
    """[tool_3 translate]: propagated mask + depth map + camera pose -> segmentation cloud."""
    r = mask_rays(poly, pose, rng)
    if r is None:
        return None
    u, v, dc, dw = r
    z = _bilinear(depth, u, v, pose["w"], pose["h"]) * scale
    C = np.asarray(pose["center"])
    pts = C + dw * z[:, None]
    return {"points": pts, "z": z, "dirs": dw, "origin": C}


def raycast_mesh(cloud: dict, verts: np.ndarray, faces: np.ndarray) -> np.ndarray:
    """[tool_3 execute]: rays through masked pixels hit the mesh; depth guides which hit is kept.

    For every ray the first mesh intersection inside the depth window
    [z(1-tol), z(1+tol)] is taken. Rays without such a hit fall back to the depth point.
    Returns (N, 4): xyz + flag (1 = mesh hit, 0 = depth fallback).
    """
    O, D, Z = cloud["origin"], cloud["dirs"], cloud["z"]
    out = np.concatenate([cloud["points"], np.zeros((len(Z), 1))], 1)
    if len(faces) == 0 or len(Z) == 0:
        return out
    v0, v1, v2 = verts[faces[:, 0]], verts[faces[:, 1]], verts[faces[:, 2]]
    # cull triangles far from the segmentation cloud (cheap bounding test)
    lo = cloud["points"].min(0) - (np.ptp(cloud["points"], 0) + Z.mean() * DEPTH_TOLERANCE)
    hi = cloud["points"].max(0) + (np.ptp(cloud["points"], 0) + Z.mean() * DEPTH_TOLERANCE)
    tmin, tmax = np.minimum(np.minimum(v0, v1), v2), np.maximum(np.maximum(v0, v1), v2)
    near = np.all((tmax >= lo) & (tmin <= hi), 1)
    v0, v1, v2 = v0[near], v1[near], v2[near]
    if len(v0) == 0:
        return out
    e1, e2 = v1 - v0, v2 - v0
    s = O - v0
    q = np.cross(s, e1)
    for i0 in range(0, len(D), 64):
        d = D[i0:i0 + 64]
        p = np.cross(d[:, None, :], e2[None])                  # (r, T, 3)
        det = np.einsum("rtk,tk->rt", p, e1)
        inv = np.where(np.abs(det) > 1e-12, 1.0 / np.where(det == 0, 1, det), 0)
        bu = np.einsum("rtk,tk->rt", p, s) * inv
        bv = np.einsum("rk,tk->rt", d, q) * inv
        tt = np.einsum("tk,tk->t", e2, q)[None] * inv          # distance along ray (ray dirs have z=1 in cam)
        hit = (np.abs(det) > 1e-12) & (bu >= 0) & (bv >= 0) & (bu + bv <= 1) & (tt > 0)
        z = Z[i0:i0 + 64, None]
        hit &= (tt >= z * (1 - DEPTH_TOLERANCE)) & (tt <= z * (1 + DEPTH_TOLERANCE))
        tt = np.where(hit, tt, np.inf)
        best = tt.min(1)
        ok = np.isfinite(best)
        idx = np.arange(i0, i0 + len(d))[ok]
        out[idx, :3] = O + D[idx] * best[ok, None]
        out[idx, 3] = 1
    return out


def cluster_and_box(points: np.ndarray) -> dict | None:
    """[tool_3 extract]: intersection points -> gravity-aligned oriented 3D bounding box.

    Points are clustered by Euclidean connectivity; the largest cluster is boxed with a
    PCA yaw in the horizontal (XZ) plane and robust (2-98 percentile) extents.
    """
    if len(points) < 4:
        return None
    tree = cKDTree(points)
    dnn, _ = tree.query(points, k=min(5, len(points)))
    eps = max(np.median(dnn[:, -1]) * 2.5, 1e-6)
    pairs = tree.query_pairs(eps, output_type="ndarray")
    from scipy.sparse import coo_matrix

    n = len(points)
    g = coo_matrix((np.ones(len(pairs)), (pairs[:, 0], pairs[:, 1])), shape=(n, n)) if len(pairs) else coo_matrix((n, n))
    _, labels = connected_components(g, directed=False)
    main = np.bincount(labels).argmax()
    P = points[labels == main]
    if len(P) < 4:
        P = points
    xz = P[:, [0, 2]]
    c = xz.mean(0)
    cov = np.cov((xz - c).T)
    evals, evecs = np.linalg.eigh(cov)
    ax = evecs[:, 1]
    yaw = float(np.arctan2(ax[1], ax[0]))
    ca, sa = np.cos(yaw), np.sin(yaw)
    loc = np.stack([(xz - c) @ np.array([ca, sa]), (xz - c) @ np.array([-sa, ca])], 1)
    lo_xz, hi_xz = np.percentile(loc, 2, 0), np.percentile(loc, 98, 0)
    lo_y, hi_y = np.percentile(P[:, 1], 2), np.percentile(P[:, 1], 98)
    mid = (lo_xz + hi_xz) / 2
    center_xz = c + mid[0] * np.array([ca, sa]) + mid[1] * np.array([-sa, ca])
    size = [float(hi_xz[0] - lo_xz[0]), float(hi_y - lo_y), float(hi_xz[1] - lo_xz[1])]
    size = [max(s, 1e-3) for s in size]
    return {
        "center": [float(center_xz[0]), float((lo_y + hi_y) / 2), float(center_xz[1])],
        "size": size,
        "yaw": yaw,
        "num_points": int(len(P)),
    }
