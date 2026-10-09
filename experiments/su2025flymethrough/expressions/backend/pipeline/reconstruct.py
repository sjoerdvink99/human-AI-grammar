"""Process 1, [tool_2 execute]: video_frames_1* -> camera_poses_1 + mesh_1.

Incremental structure-from-motion (SIFT, essential matrix, PnP, triangulation, sparse bundle
adjustment), followed by ground-plane alignment, metric scaling from the stated flight altitude,
and a 2.5D heightfield mesh with an orthophoto texture.
"""
from __future__ import annotations

import json
from pathlib import Path

import cv2
import numpy as np
from scipy.interpolate import griddata
from scipy.ndimage import median_filter, binary_dilation, binary_fill_holes
from scipy.optimize import least_squares
from scipy.sparse import lil_matrix


# ----------------------------------------------------------------- helpers
def _rodrigues_rotate(points, rvecs):
    theta = np.linalg.norm(rvecs, axis=1)[:, None]
    with np.errstate(invalid="ignore", divide="ignore"):
        v = np.nan_to_num(rvecs / theta)
    dot = np.sum(points * v, axis=1)[:, None]
    c, s = np.cos(theta), np.sin(theta)
    return c * points + s * np.cross(v, points) + dot * (1 - c) * v


def _bundle_adjust(K, cams, points, obs, fixed_cam):
    """cams: {i: (R, t)}, points: (P,3), obs: list of (cam_i, point_j, u, v)."""
    cam_ids = sorted(cams)
    cam_pos = {c: k for k, c in enumerate(cam_ids)}
    obs = np.array(obs, float)
    ci = np.array([cam_pos[int(c)] for c in obs[:, 0]])
    pj = obs[:, 1].astype(int)
    uv = obs[:, 2:4]
    x0 = np.concatenate([np.concatenate([cv2.Rodrigues(cams[c][0])[0].ravel(), cams[c][1]]) for c in cam_ids]
                        + [points.ravel()])
    nc, npnt = len(cam_ids), len(points)
    fx, fy, cx, cy = K[0, 0], K[1, 1], K[0, 2], K[1, 2]
    fixed = cam_pos[fixed_cam]

    def unpack(x):
        cp = x[:nc * 6].reshape(nc, 6).copy()
        cp[fixed] = x0[fixed * 6:fixed * 6 + 6]
        return cp, x[nc * 6:].reshape(npnt, 3)

    def resid(x):
        cp, P = unpack(x)
        Xc = _rodrigues_rotate(P[pj], cp[ci, :3]) + cp[ci, 3:]
        z = np.where(np.abs(Xc[:, 2]) < 1e-6, 1e-6, Xc[:, 2])
        return np.c_[fx * Xc[:, 0] / z + cx - uv[:, 0], fy * Xc[:, 1] / z + cy - uv[:, 1]].ravel()

    m = len(obs) * 2
    A = lil_matrix((m, nc * 6 + npnt * 3), dtype=int)
    rows = np.arange(len(obs))
    for s in range(6):
        A[2 * rows, ci * 6 + s] = 1
        A[2 * rows + 1, ci * 6 + s] = 1
    for s in range(3):
        A[2 * rows, nc * 6 + pj * 3 + s] = 1
        A[2 * rows + 1, nc * 6 + pj * 3 + s] = 1
    res = least_squares(resid, x0, jac_sparsity=A, x_scale="jac", loss="huber", f_scale=2.0,
                        method="trf", max_nfev=40, verbose=0)
    cp, P = unpack(res.x)
    out = {c: (cv2.Rodrigues(cp[k, :3])[0], cp[k, 3:].copy()) for k, c in enumerate(cam_ids)}
    err = np.abs(resid(res.x)).reshape(-1, 2)
    return out, P, np.hypot(err[:, 0], err[:, 1])


class _SfM:
    def __init__(self, images, K, progress):
        self.images, self.K, self.progress = images, K, progress
        self.n = len(images)
        sift = cv2.SIFT_create(nfeatures=8000, contrastThreshold=0.02)
        self.kps, self.desc, self.colors = [], [], []
        for i, img in enumerate(images):
            g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
            kp, d = sift.detectAndCompute(g, None)
            pts = np.array([k.pt for k in kp], np.float32).reshape(-1, 2)
            self.kps.append(pts)
            self.desc.append(d)
            self.progress("features", 0.02 + 0.18 * (i + 1) / self.n, f"frame {i}: {len(pts)} features")
        self.matcher = cv2.BFMatcher(cv2.NORM_L2)
        self.cams: dict[int, tuple[np.ndarray, np.ndarray]] = {}
        self.track: list[dict[int, int]] = [dict() for _ in range(self.n)]  # frame -> {kp: point}
        self.points: list[np.ndarray] = []
        self.point_obs: list[list[tuple[int, int]]] = []

    def match(self, a, b):
        if self.desc[a] is None or self.desc[b] is None or len(self.desc[a]) < 8 or len(self.desc[b]) < 8:
            return np.zeros((0, 2), int)
        knn = self.matcher.knnMatch(self.desc[a], self.desc[b], k=2)
        good = [(m.queryIdx, m.trainIdx) for m, n in (p for p in knn if len(p) == 2) if m.distance < 0.75 * n.distance]
        if len(good) < 8:
            return np.zeros((0, 2), int)
        g = np.array(good)
        _, mask = cv2.findFundamentalMat(self.kps[a][g[:, 0]], self.kps[b][g[:, 1]], cv2.FM_RANSAC, 2.0, 0.999)
        return g[mask.ravel() > 0] if mask is not None else np.zeros((0, 2), int)

    def P(self, i):
        R, t = self.cams[i]
        return self.K @ np.c_[R, t]

    def reproj(self, i, X, uv):
        R, t = self.cams[i]
        Xc = X @ R.T + t
        p = Xc @ self.K.T
        return np.hypot(*(p[:, :2] / p[:, 2:3] - uv).T), Xc[:, 2]

    def add_point(self, X, observations):
        pid = len(self.points)
        self.points.append(X)
        self.point_obs.append(list(observations))
        for f, k in observations:
            self.track[f][k] = pid

    def triangulate(self, a, b, m):
        """Triangulate matches between registered frames a and b that have no 3D point yet."""
        new = [(ka, kb) for ka, kb in m if ka not in self.track[a] and kb not in self.track[b]]
        if not new:
            return 0
        new = np.array(new)
        pa, pb = self.kps[a][new[:, 0]], self.kps[b][new[:, 1]]
        Xh = cv2.triangulatePoints(self.P(a), self.P(b), pa.T.astype(float), pb.T.astype(float))
        X = (Xh[:3] / Xh[3]).T
        ea, za = self.reproj(a, X, pa)
        eb, zb = self.reproj(b, X, pb)
        ca, cb = -self.cams[a][0].T @ self.cams[a][1], -self.cams[b][0].T @ self.cams[b][1]
        ra, rb = X - ca, X - cb
        cosang = np.sum(ra * rb, 1) / (np.linalg.norm(ra, axis=1) * np.linalg.norm(rb, axis=1) + 1e-12)
        ok = (za > 0) & (zb > 0) & (ea < 3) & (eb < 3) & (cosang < np.cos(np.deg2rad(1.0)))
        for (ka, kb), x in zip(new[ok], X[ok]):
            self.add_point(x, [(a, int(ka)), (b, int(kb))])
        return int(ok.sum())

    def extend_tracks(self, a, b, m):
        """Observations in b of points already seen in a."""
        n = 0
        for ka, kb in m:
            pid = self.track[a].get(int(ka))
            if pid is not None and int(kb) not in self.track[b]:
                e, z = self.reproj(b, self.points[pid][None], self.kps[b][kb][None])
                if e[0] < 4 and z[0] > 0:
                    self.track[b][int(kb)] = pid
                    self.point_obs[pid].append((b, int(kb)))
                    n += 1
        return n

    def run(self):
        n = self.n
        matches = {}
        for i in range(n):
            for j in range(i + 1, min(n, i + 4)):
                matches[(i, j)] = self.match(i, j)
            self.progress("matching", 0.2 + 0.2 * (i + 1) / n, f"frame {i}: {len(matches.get((i, i + 1), []))} matches to next")
        # initial pair: first frame and the neighbour with the best inlier count / parallax
        best = None
        for j in range(1, min(n, 4)):
            m = matches[(0, j)]
            if len(m) < 50:
                continue
            p0, pj = self.kps[0][m[:, 0]], self.kps[j][m[:, 1]]
            E, mask = cv2.findEssentialMat(p0, pj, self.K, cv2.RANSAC, 0.999, 1.0)
            if E is None or E.shape != (3, 3):
                continue
            inl, R, t, mask2 = cv2.recoverPose(E, p0, pj, self.K, mask=mask)
            flow = np.median(np.linalg.norm(p0 - pj, axis=1))
            score = inl * min(1.0, flow / 20)
            if best is None or score > best[0]:
                best = (score, j, R, t.ravel(), m[mask2.ravel() > 0])
        if best is None:
            raise RuntimeError("could not initialise reconstruction: too few matches between the first frames")
        _, j0, R, t, m = best
        self.cams[0] = (np.eye(3), np.zeros(3))
        self.cams[j0] = (R, t)
        self.triangulate(0, j0, m)
        self.progress("registration", 0.42, f"initialised with frames 0 and {j0}: {len(self.points)} points")
        order = [k for k in range(1, n) if k != j0]
        pending = list(order)
        since_ba = 0
        while pending:
            progressed = False
            for k in list(pending):
                pts2d, pts3d = [], []
                for r in self.cams:
                    a, b = (r, k) if r < k else (k, r)
                    m = matches.get((a, b))
                    if m is None or len(m) == 0:
                        continue
                    mk = m if r < k else m[:, ::-1]  # columns: (kp in r, kp in k)
                    for kr, kk in mk:
                        pid = self.track[r].get(int(kr))
                        if pid is not None:
                            pts2d.append(self.kps[k][kk])
                            pts3d.append(self.points[pid])
                if len(pts3d) < 25:
                    continue
                ok, rvec, tvec, inl = cv2.solvePnPRansac(np.array(pts3d), np.array(pts2d), self.K, None,
                                                         reprojectionError=3.0, iterationsCount=300,
                                                         flags=cv2.SOLVEPNP_EPNP)
                if not ok or inl is None or len(inl) < 20:
                    continue
                inl = inl.ravel()
                ok, rvec, tvec = cv2.solvePnP(np.array(pts3d)[inl], np.array(pts2d)[inl], self.K, None, rvec, tvec,
                                              useExtrinsicGuess=True, flags=cv2.SOLVEPNP_ITERATIVE)
                self.cams[k] = (cv2.Rodrigues(rvec)[0], tvec.ravel())
                newp = 0
                for r in list(self.cams):
                    if r == k:
                        continue
                    a, b = (r, k) if r < k else (k, r)
                    m = matches.get((a, b))
                    if m is None or len(m) == 0:
                        continue
                    self.extend_tracks(a, b, m)
                    self.extend_tracks(b, a, m[:, ::-1])
                    newp += self.triangulate(a, b, m)
                pending.remove(k)
                progressed = True
                since_ba += 1
                self.progress("registration", 0.42 + 0.33 * (n - len(pending)) / n,
                              f"registered frame {k} ({len(inl)} PnP inliers, +{newp} points)")
                if since_ba >= 4:
                    self.bundle_adjust()
                    since_ba = 0
                break  # restart so frames are registered in best-connected order
            if not progressed:
                break
        self.bundle_adjust(final=True)
        return pending

    def bundle_adjust(self, final=False):
        obs = []
        for pid, ob in enumerate(self.point_obs):
            if len(ob) >= 2:
                for f, k in ob:
                    if f in self.cams:
                        u, v = self.kps[f][k]
                        obs.append((f, pid, u, v))
        if not obs:
            return
        self.progress("bundle adjustment", 0.75 if final else None, f"{len(self.cams)} cameras, {len(self.points)} points")
        cams, P, err = _bundle_adjust(self.K, self.cams, np.array(self.points), obs, fixed_cam=0)
        self.cams = cams
        self.points = list(P)
        # drop observations with large error
        bad = err > 4.0
        if bad.any():
            for (f, pid, _, _), b in zip(obs, bad):
                if b:
                    self.point_obs[int(pid)] = [(ff, kk) for ff, kk in self.point_obs[int(pid)] if ff != f]
        self.progress("bundle adjustment", 0.76 if final else None, f"median reprojection error {np.median(err):.2f}px")


def _fit_ground(points, cam_centers):
    """RANSAC plane through the dominant (ground) surface; returns rotation, offset."""
    rng = np.random.default_rng(0)
    c = np.median(points, 0)
    scale = np.median(np.linalg.norm(points - c, axis=1))
    thr = 0.02 * scale
    best, best_n = None, -1
    for _ in range(500):
        s = points[rng.choice(len(points), 3, replace=False)]
        nrm = np.cross(s[1] - s[0], s[2] - s[0])
        if np.linalg.norm(nrm) < 1e-9:
            continue
        nrm /= np.linalg.norm(nrm)
        d = np.abs((points - s[0]) @ nrm)
        k = int((d < thr).sum())
        if k > best_n:
            best, best_n = (nrm, s[0]), k
    nrm, p0 = best
    inl = np.abs((points - p0) @ nrm) < thr
    # refine with SVD
    q = points[inl]
    qc = q.mean(0)
    nrm = np.linalg.svd(q - qc)[2][2]
    if np.median((cam_centers - qc) @ nrm) < 0:
        nrm = -nrm
    z = nrm
    x = np.cross([0, 1.0, 0], z) if abs(z[1]) < 0.9 else np.cross([1.0, 0, 0], z)
    x /= np.linalg.norm(x)
    y = np.cross(z, x)
    Ra = np.vstack([x, y, z])
    return Ra, qc, inl


def reconstruct(frames: list[dict], project: Path, focal_factor: float, altitude_m: float, progress) -> dict:
    images = [cv2.imread(str(project / f["file"])) for f in frames]
    h, w = images[0].shape[:2]
    f = focal_factor * w
    K = np.array([[f, 0, w / 2], [0, f, h / 2], [0, 0, 1.0]])
    sfm = _SfM(images, K, progress)
    unregistered = sfm.run()
    pts = np.array(sfm.points)
    nobs = np.array([len(o) for o in sfm.point_obs])
    pts = pts[nobs >= 2]
    cols = []
    centers = np.array([-R.T @ t for R, t in sfm.cams.values()])
    # filter far outliers
    med = np.median(pts, 0)
    dist = np.linalg.norm(pts - med, axis=1)
    pts = pts[dist < 4 * np.median(dist)]
    progress("ground alignment", 0.8, f"{len(pts)} sparse points")
    Ra, origin, _ = _fit_ground(pts, centers)
    Pw = (pts - origin) @ Ra.T
    Cw = (centers - origin) @ Ra.T
    s = altitude_m / max(1e-9, np.median(Cw[:, 2]))
    Pw *= s
    # camera poses in the aligned, metric frame: x ~ K (R' X' + t')
    poses = []
    for fr in frames:
        i = fr["index"]
        if i in sfm.cams:
            R, t = sfm.cams[i]
            R2 = R @ Ra.T
            t2 = s * (t + R @ origin)
            poses.append({"index": i, "registered": True, "K": K.tolist(), "R": R2.tolist(), "t": t2.tolist(),
                          "center": (-R2.T @ t2).tolist(), "width": w, "height": h})
        else:
            poses.append({"index": i, "registered": False, "width": w, "height": h})
    # colours of sparse points from the first observing frame
    from .geometry import Camera
    reg = [p for p in poses if p["registered"]]
    cam0 = Camera.from_pose(reg[len(reg) // 2])
    uv, z = cam0.project(Pw)
    img = images[reg[len(reg) // 2]["index"]]
    inside = (z > 0) & (uv[:, 0] >= 0) & (uv[:, 1] >= 0) & (uv[:, 0] < w - 1) & (uv[:, 1] < h - 1)
    cols = np.full((len(Pw), 3), 160, np.uint8)
    cols[inside] = img[uv[inside, 1].astype(int), uv[inside, 0].astype(int)][:, ::-1]
    progress("mesh", 0.85, "building heightfield mesh")
    mesh = _heightfield(Pw, reg, images, project)
    (project / "recon").mkdir(exist_ok=True)
    keep = np.random.default_rng(0).permutation(len(Pw))[:30000]
    (project / "recon" / "points.json").write_text(json.dumps(
        {"xyz": np.round(Pw[keep], 3).ravel().tolist(), "rgb": cols[keep].ravel().tolist()}))
    (project / "recon" / "poses.json").write_text(json.dumps(poses))
    progress("mesh", 0.98, f"mesh {mesh['nx']}x{mesh['ny']} cells of {mesh['cell']:.2f} m")
    return {"camera_poses": poses, "mesh": mesh, "unregistered": unregistered, "n_points": int(len(Pw)),
            "K": K.tolist()}


def _heightfield(P, poses, images, project: Path, target_cells=220):
    from .geometry import Camera
    lo = np.percentile(P[:, :2], 1, axis=0)
    hi = np.percentile(P[:, :2], 99, axis=0)
    cell = float(max(hi - lo) / target_cells)
    nx, ny = int(np.ceil((hi[0] - lo[0]) / cell)) + 1, int(np.ceil((hi[1] - lo[1]) / cell)) + 1
    ix = np.round((P[:, 0] - lo[0]) / cell).astype(int)
    iy = np.round((P[:, 1] - lo[1]) / cell).astype(int)
    ok = (ix >= 0) & (iy >= 0) & (ix < nx) & (iy < ny)
    ix, iy, z = ix[ok], iy[ok], P[ok, 2]
    # median height per cell
    key = iy * nx + ix
    order = np.argsort(key, kind="stable")
    key, z = key[order], z[order]
    uniq, start = np.unique(key, return_index=True)
    meds = np.array([np.median(zz) for zz in np.split(z, start[1:])])
    occ = np.zeros((ny, nx), bool)
    occ.flat[uniq] = True
    # support region: occupied cells, dilated and hole-filled
    support = binary_fill_holes(binary_dilation(occ, iterations=4))
    yy, xx = np.mgrid[0:ny, 0:nx]
    pts = np.c_[uniq % nx, uniq // nx]
    grid = griddata(pts, meds, (xx, yy), method="linear")
    near = griddata(pts, meds, (xx, yy), method="nearest")
    grid = np.where(np.isnan(grid), near, grid)
    grid = median_filter(grid, size=5)
    grid[~support] = np.nan
    # orthophoto: each cell coloured from the most nadir-looking camera that sees it
    tex_scale = 2
    tx, ty = nx * tex_scale, ny * tex_scale
    gx, gy = np.meshgrid((np.arange(tx) + 0.5) / tex_scale - 0.5, (np.arange(ty) + 0.5) / tex_scale - 0.5)
    X = lo[0] + gx.ravel() * cell
    Y = lo[1] + gy.ravel() * cell
    from .geometry import Heightfield
    hf = Heightfield(lo, cell, grid)
    Z = hf.sample(X, Y)
    Z = np.where(np.isnan(Z), np.nanmedian(grid), Z)
    W3 = np.c_[X, Y, Z]
    tex = np.zeros((len(W3), 3), np.uint8)
    best = np.full(len(W3), np.inf)
    for p in poses:
        cam = Camera.from_pose(p)
        uv, zc = cam.project(W3)
        img = images[p["index"]]
        h, w = img.shape[:2]
        inside = (zc > 0) & (uv[:, 0] >= 0) & (uv[:, 1] >= 0) & (uv[:, 0] < w - 1) & (uv[:, 1] < h - 1)
        d = np.linalg.norm(W3 - cam.center, axis=1)
        dirz = (cam.center[2] - W3[:, 2]) / np.maximum(d, 1e-9)
        score = d / np.maximum(dirz, 0.05)
        upd = inside & (score < best)
        best[upd] = score[upd]
        tex[upd] = img[uv[upd, 1].astype(int), uv[upd, 0].astype(int)]
    tex = tex.reshape(ty, tx, 3)
    alpha = (~np.isinf(best.reshape(ty, tx)) & ~np.isnan(hf.sample(X, Y)).reshape(ty, tx)).astype(np.uint8) * 255
    rgba = np.dstack([tex, alpha])
    (project / "recon").mkdir(exist_ok=True)
    cv2.imwrite(str(project / "recon" / "ortho.png"), rgba[::-1])  # row 0 = max y (north up)
    heights = [[None if np.isnan(v) else round(float(v), 3) for v in row] for row in grid]
    mesh = {"origin": [float(lo[0]), float(lo[1])], "cell": cell, "nx": nx, "ny": ny,
            "heights": heights, "texture": "recon/ortho.png", "file": "recon/mesh.json"}
    (project / "recon" / "mesh.json").write_text(json.dumps(mesh))
    _write_obj(project / "recon" / "mesh.obj", lo, cell, grid)
    return {k: v for k, v in mesh.items() if k != "heights"}


def _write_obj(path, lo, cell, grid):
    ny, nx = grid.shape
    lines, vid = [], -np.ones((ny, nx), int)
    k = 0
    for iy in range(ny):
        for ix in range(nx):
            if not np.isnan(grid[iy, ix]):
                k += 1
                vid[iy, ix] = k
                lines.append(f"v {lo[0] + ix * cell:.3f} {lo[1] + iy * cell:.3f} {grid[iy, ix]:.3f}")
    for iy in range(ny - 1):
        for ix in range(nx - 1):
            a, b, c, d = vid[iy, ix], vid[iy, ix + 1], vid[iy + 1, ix], vid[iy + 1, ix + 1]
            if min(a, b, c, d) > 0:
                lines.append(f"f {a} {b} {d}")
                lines.append(f"f {a} {d} {c}")
    Path(path).write_text("\n".join(lines))
