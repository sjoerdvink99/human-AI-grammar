"""[tool_2 execute]: incremental structure-from-motion over the frames r2*.

Produces r3 (cameras: intrinsics + per-frame pose) and r4 (sparse scene point cloud).
Plain OpenCV: ORB features, essential-matrix initialisation, PnP registration,
two-view triangulation. Convention: x_cam = R @ X + t, OpenCV axes (y down, z forward).
"""
from __future__ import annotations

import cv2
import numpy as np


def _features(imgs):
    orb = cv2.ORB_create(nfeatures=4000, fastThreshold=10)
    out = []
    for im in imgs:
        g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)
        kp, des = orb.detectAndCompute(g, None)
        out.append((np.float32([k.pt for k in kp]), des))
    return out


_matcher = cv2.BFMatcher(cv2.NORM_HAMMING)


def _match(fa, fb, ratio=0.8):
    if fa[1] is None or fb[1] is None or len(fa[1]) < 2 or len(fb[1]) < 2:
        return np.zeros((0, 2), int)
    pairs = _matcher.knnMatch(fa[1], fb[1], k=2)
    good = [(m.queryIdx, m.trainIdx) for m, *n in pairs if n and m.distance < ratio * n[0].distance]
    if not good:
        return np.zeros((0, 2), int)
    good = np.array(good)
    # keep one-to-one matches
    _, uniq = np.unique(good[:, 1], return_index=True)
    return good[np.sort(uniq)]


def _triangulate(K, Ra, ta, Rb, tb, pa, pb):
    Pa = K @ np.hstack([Ra, ta.reshape(3, 1)])
    Pb = K @ np.hstack([Rb, tb.reshape(3, 1)])
    X = cv2.triangulatePoints(Pa, Pb, pa.T.astype(float), pb.T.astype(float))
    X = (X[:3] / X[3]).T
    ok = np.ones(len(X), bool)
    for R, t, p in ((Ra, ta, pa), (Rb, tb, pb)):
        c = (R @ X.T).T + t
        ok &= c[:, 2] > 1e-3
        uv = (K @ c.T).T
        uv = uv[:, :2] / np.where(np.abs(uv[:, 2:]) < 1e-9, 1e-9, uv[:, 2:])
        ok &= np.linalg.norm(uv - p, axis=1) < 3.0
    # reject near-degenerate (tiny parallax) points
    ca, cb = -Ra.T @ ta, -Rb.T @ tb
    ra, rb = X - ca, X - cb
    cosang = np.sum(ra * rb, 1) / (np.linalg.norm(ra, axis=1) * np.linalg.norm(rb, axis=1) + 1e-12)
    ok &= cosang < np.cos(np.deg2rad(1.0))
    return X, ok


def _retriangulate(K, poses, feats, obs, P, max_err=2.0, min_views=3):
    """Linear multi-view triangulation of every track; flags tracks that reproject well."""
    Ps = {i: K @ np.hstack([R, t.reshape(3, 1)]) for i, (R, t) in poses.items()}
    newP = P.copy()
    good = np.zeros(len(P), bool)
    for pid, o in enumerate(obs):
        views = [(f, k) for f, k in o.items() if f in Ps]
        if len(views) < min_views:
            continue
        A = []
        for f, k in views:
            u, v = feats[f][0][k]
            A.append(u * Ps[f][2] - Ps[f][0])
            A.append(v * Ps[f][2] - Ps[f][1])
        _, _, Vt = np.linalg.svd(np.array(A))
        X = Vt[-1]
        if abs(X[3]) < 1e-12:
            continue
        X = X[:3] / X[3]
        errs = []
        for f, k in views:
            x = Ps[f] @ np.append(X, 1)
            if x[2] <= 0:
                errs.append(1e9)
                break
            errs.append(np.linalg.norm(x[:2] / x[2] - feats[f][0][k]))
        if max(errs) < max_err:
            newP[pid] = X
            good[pid] = True
    return newP, good


def _bundle_adjust(K, poses, feats, obs, P, use, iters=60):
    """Sparse bundle adjustment (Huber loss) over all registered cameras and good tracks."""
    from scipy.optimize import least_squares
    from scipy.sparse import lil_matrix

    cams = sorted(poses)
    ci = {c: i for i, c in enumerate(cams)}
    pids = np.where(use)[0]
    pi = {p: i for i, p in enumerate(pids)}
    cam_idx, pt_idx, uv = [], [], []
    for p in pids:
        for f, k in obs[p].items():
            if f in ci:
                cam_idx.append(ci[f]); pt_idx.append(pi[p]); uv.append(feats[f][0][k])
    if len(uv) < 50:
        return P, poses
    cam_idx, pt_idx, uv = np.array(cam_idx), np.array(pt_idx), np.array(uv, float)
    nc, npnt = len(cams), len(pids)
    x0 = np.concatenate([np.concatenate([cv2.Rodrigues(poses[c][0])[0].ravel(), poses[c][1]]) for c in cams]
                        + [P[pids].ravel()])

    def rot(rv, X):
        th = np.linalg.norm(rv, axis=1)[:, None]
        with np.errstate(invalid="ignore", divide="ignore"):
            k = np.where(th > 1e-12, rv / th, 0)
        c, s_ = np.cos(th), np.sin(th)
        return X * c + np.cross(k, X) * s_ + k * np.sum(k * X, 1, keepdims=True) * (1 - c)

    def resid(x):
        cp = x[:6 * nc].reshape(nc, 6)
        X = x[6 * nc:].reshape(npnt, 3)
        cp = cp.copy()
        cp[0] = x0[:6]                       # gauge: first camera fixed
        Xc = rot(cp[cam_idx, :3], X[pt_idx]) + cp[cam_idx, 3:]
        z = np.where(np.abs(Xc[:, 2]) < 1e-6, 1e-6, Xc[:, 2])
        u = K[0, 0] * Xc[:, 0] / z + K[0, 2]
        v = K[1, 1] * Xc[:, 1] / z + K[1, 2]
        return np.concatenate([u - uv[:, 0], v - uv[:, 1]])

    m = len(uv)
    A = lil_matrix((2 * m, len(x0)), dtype=int)
    r = np.arange(m)
    for j in range(6):
        A[r, 6 * cam_idx + j] = 1
        A[m + r, 6 * cam_idx + j] = 1
    for j in range(3):
        A[r, 6 * nc + 3 * pt_idx + j] = 1
        A[m + r, 6 * nc + 3 * pt_idx + j] = 1
    res = least_squares(resid, x0, jac_sparsity=A, loss="huber", f_scale=1.5, x_scale="jac",
                        method="trf", max_nfev=iters, tr_solver="lsmr")
    x = res.x
    cp = x[:6 * nc].reshape(nc, 6)
    newposes = dict(poses)
    for c in cams[1:]:
        newposes[c] = (cv2.Rodrigues(cp[ci[c], :3])[0], cp[ci[c], 3:].copy())
    P = P.copy()
    P[pids] = x[6 * nc:].reshape(npnt, 3)
    return P, newposes


def tool_2_reconstruct(imgs, focal_scale: float = 0.9, progress=lambda *_: None):
    h, w = imgs[0].shape[:2]
    f = focal_scale * max(w, h)
    K = np.array([[f, 0, w / 2], [0, f, h / 2], [0, 0, 1.0]])
    n = len(imgs)
    feats = _features(imgs)
    progress("features", 0.2)

    # --- initial pair: frame 0 and the first frame with enough parallax
    j0 = None
    for j in range(1, n):
        m = _match(feats[0], feats[j])
        if len(m) < 80:
            break
        flow = np.median(np.linalg.norm(feats[0][0][m[:, 0]] - feats[j][0][m[:, 1]], axis=1))
        j0 = j
        if flow > 0.06 * w:
            break
    if j0 is None:
        raise RuntimeError("not enough matching features between the first frames")
    m = _match(feats[0], feats[j0])
    pa, pb = feats[0][0][m[:, 0]], feats[j0][0][m[:, 1]]
    E, inl = cv2.findEssentialMat(pa, pb, K, cv2.RANSAC, 0.999, 1.0)
    _, R, t, inl2 = cv2.recoverPose(E, pa, pb, K, mask=inl)
    poses = {0: (np.eye(3), np.zeros(3)), j0: (R, t.ravel())}

    points: list[np.ndarray] = []
    colors: list[np.ndarray] = []
    obs: list[dict] = []           # point id -> {frame: keypoint idx}
    track = [dict() for _ in range(n)]  # frame -> {keypoint idx: point id}

    def add_points(a, b, mm):
        Ra, ta = poses[a]
        Rb, tb = poses[b]
        mm = np.array([p for p in mm if p[0] not in track[a] and p[1] not in track[b]])
        if len(mm) == 0:
            return 0
        X, ok = _triangulate(K, Ra, ta, Rb, tb, feats[a][0][mm[:, 0]], feats[b][0][mm[:, 1]])
        added = 0
        for (ia, ib), x, good in zip(mm, X, ok):
            if not good:
                continue
            pid = len(points)
            points.append(x)
            u, v = feats[a][0][ia].astype(int)
            colors.append(imgs[a][min(v, h - 1), min(u, w - 1), ::-1].astype(float) / 255.0)
            obs.append({a: int(ia), b: int(ib)})
            track[a][int(ia)] = pid
            track[b][int(ib)] = pid
            added += 1
        return added

    add_points(0, j0, m[(inl2.ravel() > 0)])
    if len(points) < 30:
        raise RuntimeError("initialisation failed: too few triangulated points")

    # --- register remaining frames by PnP, nearest-first
    pending = [i for i in range(n) if i not in poses]
    failures = set()
    while pending:
        pending.sort(key=lambda i: min(abs(i - r) for r in poses))
        i = pending.pop(0)
        refs = sorted(poses, key=lambda r: abs(r - i))[:3]
        obj, img, matches = [], [], {}
        for r in refs:
            mm = _match(feats[r], feats[i])
            matches[r] = mm
            for ir, ii in mm:
                pid = track[r].get(int(ir))
                if pid is not None:
                    obj.append(points[pid])
                    img.append(feats[i][0][ii])
        if len(obj) < 12:
            failures.add(i)
            continue
        ok, rvec, tvec, inl = cv2.solvePnPRansac(np.float64(obj), np.float64(img), K, None,
                                                 reprojectionError=3.0, iterationsCount=300)
        if not ok or inl is None or len(inl) < 10:
            failures.add(i)
            continue
        Ri, _ = cv2.Rodrigues(rvec)
        poses[i] = (Ri, tvec.ravel())
        for r, mm in matches.items():
            # link existing tracks
            for ir, ii in mm:
                pid = track[r].get(int(ir))
                if pid is not None and int(ii) not in track[i]:
                    track[i][int(ii)] = pid
                    obs[pid][i] = int(ii)
            add_points(r, i, mm)
        progress("register", 0.2 + 0.8 * len(poses) / n)

    P = np.array(points)
    C = np.array(colors)
    # poor man's bundle adjustment: alternate multi-view re-triangulation and pose refinement
    for it in range(3):
        P, good = _retriangulate(K, poses, feats, obs, P)
        for i in list(poses):
            ids = [pid for pid in track[i].values() if good[pid]]
            if len(ids) < 12:
                continue
            kp = {pid: kidx for kidx, pid in track[i].items()}
            obj = np.float64([P[pid] for pid in ids])
            img = np.float64([feats[i][0][kp[pid]] for pid in ids])
            R0, t0 = poses[i]
            if i == 0:
                continue  # gauge: keep the first camera fixed
            rv, _ = cv2.Rodrigues(R0)
            ok, rv, tv = cv2.solvePnP(obj, img, K, None, rv, t0.reshape(3, 1).copy(),
                                      useExtrinsicGuess=True, flags=cv2.SOLVEPNP_ITERATIVE)
            if ok:
                poses[i] = (cv2.Rodrigues(rv)[0], tv.ravel())
        progress("refine", 1.0)
    P, good = _retriangulate(K, poses, feats, obs, P)
    P, poses = _bundle_adjust(K, poses, feats, obs, P, good)
    P, good = _retriangulate(K, poses, feats, obs, P)
    keep0 = good
    # drop far outliers
    med = np.median(P, 0)
    d = np.linalg.norm(P - med, axis=1)
    keep = keep0 & (d < 4 * np.median(d[keep0]))
    remap = -np.ones(len(P), int)
    remap[keep] = np.arange(keep.sum())
    # normalise the world frame: centre on the cloud, unit median radius, +y = mean camera up
    P, poses = P[keep], dict(poses)
    C = C[keep]
    c = np.median(P, 0)
    s = 1.0 / (np.median(np.linalg.norm(P - c, axis=1)) + 1e-9)
    # cameras rarely roll, so their right (x) axes are horizontal: up is the direction most
    # orthogonal to all of them. Fall back to the mean camera up when they barely rotate.
    mean_up = np.mean([R.T @ np.array([0, -1.0, 0]) for R, _ in poses.values()], 0)
    rights = np.array([R.T @ np.array([1.0, 0, 0]) for R, _ in poses.values()])
    evals, evecs = np.linalg.eigh(rights.T @ rights / len(rights))
    if evals[1] > 0.02:
        up = evecs[:, 0] * np.sign(evecs[:, 0] @ mean_up or 1.0)
    else:
        up = mean_up / np.linalg.norm(mean_up)
    fwd = poses[0][0].T @ np.array([0, 0, 1.0])
    x = np.cross(up, fwd); x /= np.linalg.norm(x)
    z = np.cross(x, up)
    Q = np.stack([x, up, z])            # rows: new axes expressed in old coordinates
    P = (s * (Q @ (P - c).T)).T
    poses = {i: (R @ Q.T, s * (R @ c + t)) for i, (R, t) in poses.items()}
    cameras = {
        "width": w, "height": h, "K": K.tolist(),
        "poses": {str(i): {"R": R.tolist(), "t": t.tolist()} for i, (R, t) in sorted(poses.items())},
        "unregistered": sorted(failures),
    }
    cloud = {
        "points": P.round(5).tolist(),
        "colors": C.round(3).tolist(),
        # per point: frames that observed it (used to align depth and fuse objects)
        "observations": [{str(k): v for k, v in obs[i].items()} for i in np.where(keep)[0]],
    }
    return cameras, cloud
