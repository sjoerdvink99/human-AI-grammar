"""Procedural shape builders used for the labeled example library and the bundled sample OBJs.

Every builder returns (vertices, faces, part_names_per_face) so example segments can be labeled."""
from __future__ import annotations

import numpy as np

from .mesh import Mesh


def _grid_faces(rows: int, cols: int, wrap: bool) -> np.ndarray:
    f = []
    cc = cols if wrap else cols - 1
    for i in range(rows - 1):
        for j in range(cc):
            a = i * cols + j
            b = i * cols + (j + 1) % cols
            c = (i + 1) * cols + j
            d = (i + 1) * cols + (j + 1) % cols
            f += [[a, c, b], [b, c, d]]
    return np.array(f, dtype=np.int64)


def revolve(profile: list[tuple[float, float, str]], n_theta: int = 48, steps_per_seg: int = 4):
    """Profile: list of (radius, height, part) points, the part names the segment that *starts* there.
    Each profile segment is refined into steps_per_seg rings."""
    pts, parts = [], []
    for (r0, y0, p), (r1, y1, _) in zip(profile[:-1], profile[1:]):
        for t in np.linspace(0, 1, steps_per_seg, endpoint=False):
            pts.append(((1 - t) * r0 + t * r1, (1 - t) * y0 + t * y1))
            parts.append(p)
    pts.append(profile[-1][:2])
    th = np.linspace(0, 2 * np.pi, n_theta, endpoint=False)
    V = np.array([[r * np.cos(t), y, r * np.sin(t)] for r, y in pts for t in th])
    F = _grid_faces(len(pts), n_theta, wrap=True)
    face_parts = [parts[i] for i in range(len(pts) - 1) for _ in range(2 * n_theta)]
    return V, F, face_parts


def tube(curve: np.ndarray, radius: float, part: str, n_around: int = 14):
    curve = np.asarray(curve, float)
    T = np.gradient(curve, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    ref = np.array([0, 0, 1.0]) if abs(T[0, 2]) < 0.9 else np.array([1.0, 0, 0])
    V = []
    for p, t in zip(curve, T):
        nrm = np.cross(t, ref)
        nrm /= np.linalg.norm(nrm)
        bn = np.cross(t, nrm)
        for a in np.linspace(0, 2 * np.pi, n_around, endpoint=False):
            V.append(p + radius * (np.cos(a) * nrm + np.sin(a) * bn))
    F = _grid_faces(len(curve), n_around, wrap=True)
    # caps
    V = np.array(V)
    n = len(curve)
    c0, c1 = len(V), len(V) + 1
    V = np.vstack([V, curve[0], curve[-1]])
    caps = [[c0, (j + 1) % n_around, j] for j in range(n_around)]
    base = (n - 1) * n_around
    caps += [[c1, base + j, base + (j + 1) % n_around] for j in range(n_around)]
    F = np.vstack([F, np.array(caps)])
    return V, F, [part] * len(F)


def ellipsoid(center, radii, part: str, n_lat: int = 16, n_lon: int = 28):
    prof = []
    for i in range(n_lat + 1):
        phi = np.pi * i / n_lat
        prof.append((np.sin(phi), -np.cos(phi)))
    th = np.linspace(0, 2 * np.pi, n_lon, endpoint=False)
    V = np.array([[r * np.cos(t), y, r * np.sin(t)] for r, y in prof for t in th])
    V = V * np.asarray(radii) + np.asarray(center)
    F = _grid_faces(len(prof), n_lon, wrap=True)
    return V, F, [part] * len(F)


def box(center, size, part_of_side, n: int = 8):
    """Subdivided box. part_of_side: str or dict side-> part, sides in {'+x','-x','+y','-y','+z','-z'}."""
    Vs, Fs, Ps = [], [], []
    cen, half = np.asarray(center, float), np.asarray(size, float) / 2
    off = 0
    for axis in range(3):
        for sign in (1, -1):
            u, v = [a for a in range(3) if a != axis]
            g = np.linspace(-1, 1, n + 1)
            P = np.zeros(((n + 1) ** 2, 3))
            uu, vv = np.meshgrid(g, g, indexing="ij")
            P[:, axis] = sign
            P[:, u] = uu.ravel()
            P[:, v] = vv.ravel()
            F = _grid_faces(n + 1, n + 1, wrap=False)
            # orient outward
            nrm = np.cross(P[F[0, 1]] - P[F[0, 0]], P[F[0, 2]] - P[F[0, 0]])
            if nrm[axis] * sign < 0:
                F = F[:, [0, 2, 1]]
            Vs.append(P * half + cen)
            Fs.append(F + off)
            off += len(P)
            side = ("+" if sign > 0 else "-") + "xyz"[axis]
            part = part_of_side if isinstance(part_of_side, str) else part_of_side.get(side, part_of_side.get("*"))
            Ps += [part] * len(F)
    return np.vstack(Vs), np.vstack(Fs), Ps


def combine(*pieces):
    V, F, P, off = [], [], [], 0
    for v, f, p in pieces:
        V.append(v)
        F.append(f + off)
        P += list(p)
        off += len(v)
    return np.vstack(V), np.vstack(F), P


def weld(V, F, P) -> tuple[Mesh, list[str]]:
    q = np.round(V / 1e-6).astype(np.int64)
    _, first, inv = np.unique(q, axis=0, return_index=True, return_inverse=True)
    inv = inv.ravel()
    f = inv[F]
    good = (f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])
    return Mesh(V[first], f[good]), [p for p, g in zip(P, good) if g]


# ---------------- object families ----------------
def vessel(rng, kind: str):
    h = rng.uniform(0.8, 1.4)
    r = rng.uniform(0.3, 0.5)
    t = 0.04
    if kind == "vase":
        bulge = rng.uniform(1.1, 1.5)
        neck = rng.uniform(0.45, 0.7)
        prof = [(0, 0, "base"), (r * 0.8, 0, "foot"), (r * 0.85, 0.08 * h, "body"),
                (r * bulge, 0.4 * h, "body"), (r * neck, 0.85 * h, "neck"), (r * neck * 1.15, h, "rim"),
                (r * neck * 1.15 - t, h, "inner"), (r * neck - t, 0.85 * h, "inner"),
                (r * bulge - t, 0.4 * h, "inner"), (r * 0.8 - t, 0.1 * h, "inner_bottom"), (0, 0.1 * h, "x")]
        labels = {"base": "functional", "foot": "functional", "body": "aesthetic", "neck": "aesthetic",
                  "rim": "aesthetic", "inner": "functional", "inner_bottom": "functional"}
    elif kind == "bowl":
        prof = [(0, 0, "base"), (r * 0.5, 0, "foot"), (r * 0.5, 0.06, "outer"), (r * 1.6, 0.35 * h, "outer"),
                (r * 1.7, 0.5 * h, "rim"), (r * 1.7 - t, 0.5 * h, "inner"), (r * 1.6 - t, 0.35 * h, "inner"),
                (r * 0.5 - t, 0.08, "inner_bottom"), (0, 0.08, "x")]
        labels = {"base": "functional", "foot": "functional", "outer": "aesthetic", "rim": "aesthetic",
                  "inner": "functional", "inner_bottom": "functional"}
    else:  # mug / pen holder
        prof = [(0, 0, "base"), (r, 0, "outer"), (r * rng.uniform(1.0, 1.15), h * 0.97, "rim"),
                (r * 1.0, h, "rim"), (r - t, h, "inner"), (r - t, 0.06, "inner_bottom"), (0, 0.06, "x")]
        labels = {"base": "functional", "outer": "aesthetic", "rim": "functional", "inner": "functional",
                  "inner_bottom": "functional"}
    V, F, P = revolve(prof, n_theta=48, steps_per_seg=5)
    pieces = [(V, F, P)]
    if kind == "mug":
        a = np.linspace(-np.pi / 2 + 0.2, np.pi / 2 - 0.2, 24)
        hr = h * 0.3
        curve = np.stack([r + 0.02 + hr * 0.8 * np.cos(a), h * 0.5 + hr * np.sin(a), np.zeros_like(a)], 1)
        pieces.append(tube(curve, 0.05, "handle"))
        labels["handle"] = "functional"
    labels["x"] = "functional"
    return combine(*pieces), labels


def figurine(rng):
    pw = rng.uniform(0.6, 0.9)
    ph = rng.uniform(0.12, 0.25)
    pieces = [box((0, ph / 2, 0), (pw, ph, pw), {"-y": "plinth_bottom", "*": "plinth"}, n=8),
              ellipsoid((0, ph + 0.35, 0), (0.22, 0.35, 0.18), "torso"),
              ellipsoid((0, ph + 0.85, 0), (0.17, 0.17, 0.17), "head"),
              ellipsoid((0.27, ph + 0.4, 0), (0.07, 0.25, 0.07), "arm"),
              ellipsoid((-0.27, ph + 0.4, 0), (0.07, 0.25, 0.07), "arm")]
    labels = {"plinth_bottom": "functional", "plinth": "functional", "torso": "aesthetic", "head": "aesthetic",
              "arm": "aesthetic"}
    return combine(*pieces), labels


def wall_hook(rng):
    h = rng.uniform(0.8, 1.2)
    a = np.linspace(0, np.pi * 1.1, 26)
    R = rng.uniform(0.15, 0.25)
    y0 = h * 0.45
    # J-shaped hook leaving the plate, dipping down and curling back up
    curve = np.stack([np.zeros_like(a), y0 - R * np.sin(a), 0.04 + R * (1 - np.cos(a))], 1)
    pieces = [box((0, h / 2, 0), (0.3, h, 0.08), {"-z": "mount_face", "*": "back_plate"}, n=8),
              tube(curve, 0.045, "hook"),
              ellipsoid((0, h + 0.12, 0.02), (0.12, 0.12, 0.08), "ornament"),
              tube(np.stack([np.zeros(10), np.linspace(h * 0.55, h * 0.9, 10), np.full(10, 0.06)], 1), 0.03, "ornament")]
    labels = {"mount_face": "functional", "back_plate": "functional", "hook": "functional", "ornament": "aesthetic"}
    return combine(*pieces), labels


def planter(rng):
    r = rng.uniform(0.35, 0.5)
    lift = rng.uniform(0.25, 0.4)
    prof = [(0, lift, "pot_bottom"), (r * 0.8, lift, "pot_bottom"), (r * 1.3, lift + 0.6, "outer"),
            (r * 1.35, lift + 0.65, "rim"), (r * 1.35 - 0.04, lift + 0.65, "inner"),
            (r * 0.8 - 0.04, lift + 0.05, "inner_bottom"), (0, lift + 0.05, "x")]
    V, F, P = revolve(prof, 48, 5)
    pieces = [(V, F, P)]
    for k in range(3):
        ang = 2 * np.pi * k / 3
        x, z = r * 0.6 * np.cos(ang), r * 0.6 * np.sin(ang)
        pieces.append(tube(np.stack([np.full(10, x), np.linspace(0, lift + 0.02, 10), np.full(10, z)], 1), 0.04, "leg"))
    labels = {"pot_bottom": "functional", "outer": "aesthetic", "rim": "aesthetic", "inner": "functional",
              "inner_bottom": "functional", "leg": "functional", "x": "functional"}
    return combine(*pieces), labels


def phone_stand(rng):
    pieces = [box((0, 0.04, 0), (0.7, 0.08, 0.6), {"-y": "base_bottom", "*": "base"}, n=8),
              box((0, 0.4, -0.15), (0.6, 0.7, 0.06), "back_support", n=8),
              box((0, 0.12, 0.2), (0.6, 0.1, 0.06), "lip", n=6),
              ellipsoid((0.38, 0.35, -0.1), (0.05, rng.uniform(0.2, 0.3), 0.15), "wing"),
              ellipsoid((-0.38, 0.35, -0.1), (0.05, rng.uniform(0.2, 0.3), 0.15), "wing")]
    labels = {"base_bottom": "functional", "base": "functional", "back_support": "functional", "lip": "functional",
              "wing": "aesthetic"}
    return combine(*pieces), labels


FAMILIES = {
    "vase": lambda rng: vessel(rng, "vase"),
    "bowl": lambda rng: vessel(rng, "bowl"),
    "mug": lambda rng: vessel(rng, "mug"),
    "pen_holder": lambda rng: vessel(rng, "pen"),
    "figurine": figurine,
    "wall_hook": wall_hook,
    "planter": planter,
    "phone_stand": phone_stand,
}


def build(family: str, seed: int) -> tuple[Mesh, list[str], dict]:
    rng = np.random.default_rng(seed)
    (V, F, P), labels = FAMILIES[family](rng)
    mesh, parts = weld(V, F, P)
    return mesh, parts, labels
