"""[tool_3 translate] -> [tool_3 execute] -> [tool_3 extract]: lift 2D masks into 3D objects."""
from __future__ import annotations

import cv2
import numpy as np


def polygon_mask(poly, w, h):
    m = np.zeros((h, w), np.uint8)
    if poly and len(poly) >= 3:
        cv2.fillPoly(m, [np.int32(np.round(poly))], 1)
    return m.astype(bool)


def _pose(cameras, frame):
    p = cameras["poses"].get(str(frame))
    if p is None:
        return None
    return np.array(p["R"]), np.array(p["t"])


def _project(K, R, t, X):
    c = (R @ X.T).T + t
    z = c[:, 2]
    uv = (K @ c.T).T
    uv = uv[:, :2] / np.where(np.abs(uv[:, 2:]) < 1e-9, 1e-9, uv[:, 2:])
    return uv, z


def tool_3_translate(frame_masks: dict, depths: dict, cameras: dict, cloud: dict, stride: int = 6):
    """r10 masks + r11 relative depths + r3 cameras (+ r4 for metric alignment) -> r12 points.

    Returns {"frame:label": {"points": [[x,y,z]...], "scene_inside": [ids of r4 points inside
    the mask], "scene_visible": [ids of r4 points in view]}} in world coordinates.
    """
    K = np.array(cameras["K"])
    Kinv = np.linalg.inv(K)
    w, h = cameras["width"], cameras["height"]
    P = np.array(cloud["points"])
    obs = cloud["observations"]
    out = {}
    by_frame: dict[str, list] = {}
    for key, poly in frame_masks.items():
        by_frame.setdefault(key.split(":", 1)[0], []).append((key, poly))
    for frame, items in by_frame.items():
        pose = _pose(cameras, frame)
        grid = depths.get(frame)
        if pose is None or grid is None:
            continue
        R, t = pose
        dmap = cv2.resize(np.float32(grid), (w, h), interpolation=cv2.INTER_LINEAR)
        # metric alignment: sparse points this frame observed
        ids = [i for i, o in enumerate(obs) if frame in o]
        uv, z = _project(K, R, t, P[ids]) if ids else (np.zeros((0, 2)), np.zeros(0))
        inside = (z > 0) & (uv[:, 0] >= 0) & (uv[:, 0] < w) & (uv[:, 1] >= 0) & (uv[:, 1] < h)
        uv, z = uv[inside], z[inside]
        drel = dmap[uv[:, 1].astype(int), uv[:, 0].astype(int)] if len(uv) else np.zeros(0)
        a, b = None, None
        if len(z) >= 8 and np.ptp(drel) > 1e-3:
            A = np.stack([drel, np.ones_like(drel)], 1)
            (a, b), *_ = np.linalg.lstsq(A, z, rcond=None)
        if a is None or a <= 0:
            a, b = (np.median(z) / max(np.median(drel), 1e-3) if len(z) else 1.0), 0.0
        uv_all, z_all = _project(K, R, t, P)
        vis_all = (z_all > 0) & (uv_all[:, 0] >= 0) & (uv_all[:, 0] < w) & (uv_all[:, 1] >= 0) & (uv_all[:, 1] < h)
        ui = np.clip(uv_all[:, 0].astype(int), 0, w - 1)
        vi = np.clip(uv_all[:, 1].astype(int), 0, h - 1)
        visible_ids = np.where(vis_all)[0]
        for key, poly in items:
            m = polygon_mask(poly, w, h)
            inside_ids = np.where(vis_all & m[vi, ui])[0]
            vs, us = np.mgrid[0:h:stride, 0:w:stride]
            sel = m[vs, us]
            us, vs = us[sel].astype(float), vs[sel].astype(float)
            if len(us) == 0:
                continue
            zz = a * dmap[vs.astype(int), us.astype(int)] + b
            # per-mask correction from sparse points inside this mask
            if len(uv):
                inm = m[uv[:, 1].astype(int), uv[:, 0].astype(int)]
                if inm.sum() >= 5:
                    pred = a * drel[inm] + b
                    zz = zz + np.median(z[inm] - pred)
            zz = np.clip(zz, 1e-2, None)
            rays = (Kinv @ np.stack([us, vs, np.ones_like(us)])).T
            Xc = rays * zz[:, None]
            Xw = (R.T @ (Xc - t).T).T
            out[key] = {"points": Xw.round(4).tolist(), "scene_inside": inside_ids.tolist(),
                        "scene_visible": visible_ids.tolist()}
    return out


def tool_3_execute(frame_points: dict, cloud: dict, vote: float = 0.75, dense: int = 150):
    """r12 per-frame points + r4 scene cloud -> r13 fused object clouds per label.

    Scene points vote for a label when they fall inside that label's masks in most of the
    frames where they are visible; back-projected points are kept where they agree with them.
    """
    P = np.array(cloud["points"])
    labels = sorted({k.split(":", 1)[1] for k in frame_points})
    out = {}
    for lab in labels:
        items = [v for k, v in frame_points.items() if k.split(":", 1)[1] == lab]
        visible = np.zeros(len(P))
        inside = np.zeros(len(P))
        for v in items:
            visible[v["scene_visible"]] += 1
            inside[v["scene_inside"]] += 1
        voted = P[(visible >= 2) & (inside >= vote * np.maximum(visible, 1))]
        lifted = [np.array(v["points"]) for v in items if v["points"]]
        lifted = np.concatenate(lifted) if lifted else np.zeros((0, 3))
        if len(voted) >= dense:
            # enough multi-view evidence: the reconstruction is more reliable than monocular depth
            pts = voted
        elif len(voted) >= 20:
            lo, hi = np.percentile(voted, 2, 0), np.percentile(voted, 98, 0)
            pad = 0.15 * (hi - lo) + 1e-3
            keep = np.all((lifted >= lo - pad) & (lifted <= hi + pad), axis=1)
            pts = np.concatenate([voted, lifted[keep]])
        else:
            pts = np.concatenate([voted, lifted])
        if len(pts) >= 10:  # robust outlier removal around the median
            med = np.median(pts, 0)
            d = np.linalg.norm(pts - med, axis=1)
            pts = pts[d < 3.0 * np.median(d) + 1e-6]
        if len(pts):  # voxel downsample
            vox = 0.01
            _, idx = np.unique(np.floor(pts / vox).astype(int), axis=0, return_index=True)
            pts = pts[np.sort(idx)]
        out[lab] = {"points": pts.round(4).tolist(), "n_scene": int(len(voted)),
                    "n_lifted": int(len(lifted))}
    return out


def tool_3_extract(object_clouds: dict):
    """r13 object clouds -> r14 gravity-aligned oriented 3D boxes (world +y is up)."""
    boxes = {}
    for lab, oc in object_clouds.items():
        pts = np.array(oc["points"])
        if len(pts) < 4:
            continue
        xz = pts[:, [0, 2]]
        mu = xz.mean(0)
        evals, evecs = np.linalg.eigh(np.cov((xz - mu).T))
        ax = evecs[:, -1]
        yaw = float(np.arctan2(ax[1], ax[0]))
        Rz = np.array([[np.cos(yaw), np.sin(yaw)], [-np.sin(yaw), np.cos(yaw)]])
        loc = (xz - mu) @ Rz.T
        lo2, hi2 = np.percentile(loc, 3, 0), np.percentile(loc, 97, 0)
        ylo, yhi = np.percentile(pts[:, 1], 3), np.percentile(pts[:, 1], 97)
        cl = (lo2 + hi2) / 2
        cxz = mu + cl @ Rz
        center = [float(cxz[0]), float((ylo + yhi) / 2), float(cxz[1])]
        size = [float(hi2[0] - lo2[0]), float(yhi - ylo), float(hi2[1] - lo2[1])]
        corners = []
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1):
                    l = np.array([sx * size[0] / 2, sz * size[2] / 2]) @ Rz
                    corners.append([center[0] + l[0], center[1] + sy * size[1] / 2, center[2] + l[1]])
        boxes[lab] = {"center": center, "size": size, "yaw": yaw,
                      "corners": np.round(corners, 4).tolist(), "n_points": int(len(pts))}
    return boxes
