"""[tool_1 modify]: mesh_1 -> mesh_2. Standardise orientation, scale and resolution."""
from __future__ import annotations

import numpy as np

from .mesh import Mesh, merge_duplicate_vertices, remove_unreferenced, subdivide_midpoint

MIN_FACES = 2500
MAX_FACES = 6000


def _cluster_decimate(mesh: Mesh, cell: float) -> Mesh:
    v = mesh.vertices
    keys = np.floor((v - v.min(axis=0)) / cell).astype(np.int64)
    _, inv = np.unique(keys, axis=0, return_inverse=True)
    inv = inv.ravel()
    k = inv.max() + 1
    sums = np.zeros((k, 3))
    np.add.at(sums, inv, v)
    cnt = np.bincount(inv, minlength=k)[:, None]
    nv = sums / cnt
    f = inv[mesh.faces]
    good = (f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])
    f = f[good]
    # drop duplicate faces (same vertex set)
    _, ui = np.unique(np.sort(f, axis=1), axis=0, return_index=True)
    f = f[np.sort(ui)]
    return remove_unreferenced(Mesh(nv, f, None, dict(mesh.meta)))


def standardize(mesh_1: Mesh, up_axis: str = "y") -> tuple[Mesh, dict]:
    """Return (mesh_2, report). mesh_2 is Y-up, resting on y=0, centred in x/z,
    scaled to unit bounding-box diagonal and resampled to MIN_FACES..MAX_FACES faces.
    The inverse transform is stored in mesh_2.meta so results can be exported in original units."""
    m = merge_duplicate_vertices(mesh_1)
    v = m.vertices.copy()
    if up_axis.lower() == "z":  # Z-up -> Y-up: (x, y, z) -> (x, z, -y)
        v = np.stack([v[:, 0], v[:, 2], -v[:, 1]], axis=1)
    lo, hi = v.min(axis=0), v.max(axis=0)
    diag = float(np.linalg.norm(hi - lo)) or 1.0
    offset = np.array([(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2])
    v = (v - offset) / diag
    m = Mesh(v, m.faces.copy())
    steps = []
    if len(m.faces) > MAX_FACES:
        lo_c, hi_c = 1e-4, 0.2
        best = None
        for _ in range(25):  # binary search on cluster cell size
            mid = np.sqrt(lo_c * hi_c)
            d = _cluster_decimate(m, mid)
            if len(d.faces) > MAX_FACES:
                lo_c = mid
            else:
                hi_c = mid
                best = d
                if len(d.faces) >= MIN_FACES:
                    break
        if best is not None:
            steps.append(f"decimated {len(m.faces)} -> {len(best.faces)} faces (vertex clustering)")
            m = best
    while len(m.faces) < MIN_FACES:
        before = len(m.faces)
        m, _, _ = subdivide_midpoint(m)
        steps.append(f"subdivided {before} -> {len(m.faces)} faces (midpoint)")
    m.meta = {"up_axis": up_axis.lower(), "offset": offset.tolist(), "scale": diag}
    report = {
        "input_vertices": int(len(mesh_1.vertices)), "input_faces": int(len(mesh_1.faces)),
        "vertices": int(len(m.vertices)), "faces": int(len(m.faces)),
        "steps": steps or ["resolution already within range"],
        "original_size": (hi - lo).round(4).tolist(),
    }
    return m, report


def to_original_units(mesh: Mesh) -> Mesh:
    """Undo standardize()'s normalisation so exported meshes keep the user's units/orientation."""
    out = mesh.copy()
    meta = mesh.meta
    v = out.vertices * meta.get("scale", 1.0) + np.asarray(meta.get("offset", [0, 0, 0]))
    if meta.get("up_axis") == "z":  # inverse of (x, y, z) -> (x, z, -y)
        v = np.stack([v[:, 0], -v[:, 2], v[:, 1]], axis=1)
    out.vertices = v
    return out
