"""Mesh container, OBJ I/O and basic geometry helpers (part of tool_1, the mesh processing library)."""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import scipy.sparse as sp


@dataclass
class Mesh:
    vertices: np.ndarray  # (N,3) float64
    faces: np.ndarray  # (M,3) int64
    colors: np.ndarray | None = None  # (N,3) float in [0,1]
    meta: dict = field(default_factory=dict)

    def copy(self) -> "Mesh":
        return Mesh(self.vertices.copy(), self.faces.copy(),
                    None if self.colors is None else self.colors.copy(), dict(self.meta))

    # ---------- derived quantities ----------
    def face_normals_raw(self) -> np.ndarray:
        v = self.vertices
        f = self.faces
        return np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])

    def face_areas(self) -> np.ndarray:
        return 0.5 * np.linalg.norm(self.face_normals_raw(), axis=1)

    def face_normals(self) -> np.ndarray:
        n = self.face_normals_raw()
        ln = np.linalg.norm(n, axis=1, keepdims=True)
        ln[ln == 0] = 1
        return n / ln

    def face_centroids(self) -> np.ndarray:
        return self.vertices[self.faces].mean(axis=1)

    def vertex_normals(self) -> np.ndarray:
        n = self.face_normals_raw()  # area weighted
        vn = np.zeros_like(self.vertices)
        for k in range(3):
            np.add.at(vn, self.faces[:, k], n)
        ln = np.linalg.norm(vn, axis=1, keepdims=True)
        ln[ln == 0] = 1
        return vn / ln

    def face_adjacency(self):
        """Pairs of faces sharing an edge, and the shared edge's vertex indices.

        Returns (pairs (K,2), edges (K,2)). Non-manifold edges contribute all pairs.
        """
        f = self.faces
        e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
        fid = np.tile(np.arange(len(f)), 3)
        es = np.sort(e, axis=1)
        order = np.lexsort((es[:, 1], es[:, 0]))
        es, fid = es[order], fid[order]
        same = np.all(es[1:] == es[:-1], axis=1)
        idx = np.nonzero(same)[0]
        pairs = np.stack([fid[idx], fid[idx + 1]], axis=1)
        edges = es[idx]
        keep = pairs[:, 0] != pairs[:, 1]
        return pairs[keep], edges[keep]

    def vertex_adjacency(self) -> sp.csr_matrix:
        f = self.faces
        r = np.concatenate([f[:, 0], f[:, 1], f[:, 2], f[:, 1], f[:, 2], f[:, 0]])
        c = np.concatenate([f[:, 1], f[:, 2], f[:, 0], f[:, 0], f[:, 1], f[:, 2]])
        n = len(self.vertices)
        a = sp.coo_matrix((np.ones(len(r)), (r, c)), shape=(n, n)).tocsr()
        a.data[:] = 1
        return a

    def bbox(self):
        return self.vertices.min(axis=0), self.vertices.max(axis=0)

    def to_json(self, face_values=None) -> dict:
        d = {
            "positions": np.round(self.vertices, 5).astype(float).ravel().tolist(),
            "faces": self.faces.astype(int).ravel().tolist(),
            "n_vertices": int(len(self.vertices)),
            "n_faces": int(len(self.faces)),
        }
        if self.colors is not None:
            d["colors"] = np.round(self.colors, 3).astype(float).ravel().tolist()
        if face_values is not None:
            d["face_segments"] = np.asarray(face_values).astype(int).tolist()
        return d


def merge_duplicate_vertices(mesh: Mesh, tol: float = 1e-7) -> Mesh:
    v = mesh.vertices
    scale = max(np.ptp(v, axis=0).max(), 1e-12)
    q = np.round(v / (scale * tol)).astype(np.int64) if tol > 0 else v
    _, first, inv = np.unique(q, axis=0, return_index=True, return_inverse=True)
    inv = inv.ravel()
    faces = inv[mesh.faces]
    good = (faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 0] != faces[:, 2])
    colors = mesh.colors[first] if mesh.colors is not None else None
    return remove_unreferenced(Mesh(v[first], faces[good], colors, dict(mesh.meta)))


def remove_unreferenced(mesh: Mesh) -> Mesh:
    used = np.unique(mesh.faces)
    remap = -np.ones(len(mesh.vertices), dtype=np.int64)
    remap[used] = np.arange(len(used))
    colors = mesh.colors[used] if mesh.colors is not None else None
    return Mesh(mesh.vertices[used], remap[mesh.faces], colors, dict(mesh.meta))


def parse_obj(text: str) -> Mesh:
    verts, faces = [], []
    for line in text.splitlines():
        if line.startswith("v "):
            p = line.split()
            verts.append([float(p[1]), float(p[2]), float(p[3])])
        elif line.startswith("f "):
            idx = []
            for tok in line.split()[1:]:
                i = int(tok.split("/")[0])
                idx.append(i - 1 if i > 0 else len(verts) + i)
            for k in range(1, len(idx) - 1):  # fan triangulation of polygons
                faces.append([idx[0], idx[k], idx[k + 1]])
    if not verts or not faces:
        raise ValueError("OBJ contains no vertices or faces")
    v = np.asarray(verts, dtype=np.float64)
    f = np.asarray(faces, dtype=np.int64)
    if f.min() < 0 or f.max() >= len(v):
        raise ValueError("OBJ face index out of range")
    return merge_duplicate_vertices(Mesh(v, f))


def to_obj(mesh: Mesh, header: str = "") -> str:
    out = [f"# {line}" for line in header.splitlines()]
    if mesh.colors is not None:  # common "v x y z r g b" extension
        for p, c in zip(mesh.vertices, mesh.colors):
            out.append(f"v {p[0]:.6f} {p[1]:.6f} {p[2]:.6f} {c[0]:.4f} {c[1]:.4f} {c[2]:.4f}")
    else:
        out.extend(f"v {p[0]:.6f} {p[1]:.6f} {p[2]:.6f}" for p in mesh.vertices)
    out.extend(f"f {a + 1} {b + 1} {c + 1}" for a, b, c in mesh.faces)
    return "\n".join(out) + "\n"


def subdivide_midpoint(mesh: Mesh, face_values: np.ndarray | None = None):
    """1->4 midpoint subdivision. Returns (mesh, child face values, parent vertex count)."""
    v, f = mesh.vertices, mesh.faces
    e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
    es = np.sort(e, axis=1)
    uniq, inv = np.unique(es, axis=0, return_inverse=True)
    inv = inv.ravel()
    mids = 0.5 * (v[uniq[:, 0]] + v[uniq[:, 1]])
    n = len(v)
    m = len(f)
    a, b, c = f[:, 0], f[:, 1], f[:, 2]
    ab, bc, ca = inv[:m] + n, inv[m:2 * m] + n, inv[2 * m:] + n
    nf = np.concatenate([
        np.stack([a, ab, ca], 1), np.stack([ab, b, bc], 1),
        np.stack([ca, bc, c], 1), np.stack([ab, bc, ca], 1)])
    colors = None
    if mesh.colors is not None:
        colors = np.concatenate([mesh.colors, 0.5 * (mesh.colors[uniq[:, 0]] + mesh.colors[uniq[:, 1]])])
    out = Mesh(np.concatenate([v, mids]), nf, colors, dict(mesh.meta))
    fv = None if face_values is None else np.tile(np.asarray(face_values), 4)
    return out, fv, n
