"""tool_2: spectral mesh segmentation.

[tool_2 extract]   mesh_2 -> segment_count  (eigengap of the dual-graph normalised Laplacian)
[tool_2 decompose] mesh_2 + segment_count -> segments  (spectral clustering + connectivity cleanup)
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import scipy.sparse as sp
import scipy.sparse.csgraph as csg
import scipy.sparse.linalg as sla
from scipy.cluster.vq import kmeans2

from .mesh import Mesh

MAX_SEGMENTS = 15
MIN_SEGMENTS = 2
N_EIGEN = MAX_SEGMENTS + 1


@dataclass
class Spectrum:
    """Cached spectral embedding of mesh_2's face dual graph (computed once per mesh)."""
    eigvals: np.ndarray
    eigvecs: np.ndarray
    pairs: np.ndarray
    edge_len: np.ndarray
    n_components: int


def dual_graph_affinity(mesh: Mesh, delta: float = 0.35, eta_convex: float = 0.4):
    pairs, edges = mesh.face_adjacency()
    n = mesh.face_normals()
    c = mesh.face_centroids()
    v = mesh.vertices
    i, j = pairs[:, 0], pairs[:, 1]
    cosang = np.clip((n[i] * n[j]).sum(1), -1, 1)
    concave = ((c[j] - c[i]) * n[i]).sum(1) > 1e-12
    eta = np.where(concave, 1.0, eta_convex)
    ang = eta * (1 - cosang)
    mid = 0.5 * (v[edges[:, 0]] + v[edges[:, 1]])
    geo = np.linalg.norm(c[i] - mid, axis=1) + np.linalg.norm(c[j] - mid, axis=1)
    edge_len = np.linalg.norm(v[edges[:, 0]] - v[edges[:, 1]], axis=1)
    mg = geo.mean() or 1.0
    ma = ang.mean() if ang.mean() > 1e-9 else 1.0
    d = delta * geo / mg + (1 - delta) * ang / ma
    w = np.exp(-d) + 1e-9
    m = len(mesh.faces)
    W = sp.coo_matrix((np.concatenate([w, w]), (np.concatenate([i, j]), np.concatenate([j, i]))),
                      shape=(m, m)).tocsr()
    return W, pairs, edge_len


def spectrum(mesh: Mesh) -> Spectrum:
    W, pairs, edge_len = dual_graph_affinity(mesh)
    m = W.shape[0]
    deg = np.asarray(W.sum(1)).ravel()
    deg[deg == 0] = 1e-9
    dinv = sp.diags(1 / np.sqrt(deg))
    L = sp.identity(m) - dinv @ W @ dinv
    k = min(N_EIGEN, m - 2)
    try:
        vals, vecs = sla.eigsh(L.tocsc(), k=k, sigma=-1e-3, which="LM")
    except Exception:  # fallback: dense for small meshes
        vals, vecs = np.linalg.eigh(L.toarray())
        vals, vecs = vals[:k], vecs[:, :k]
    order = np.argsort(vals)
    n_comp, _ = csg.connected_components(W, directed=False)
    return Spectrum(np.clip(vals[order], 0, None), vecs[:, order], pairs, edge_len, int(n_comp))


def estimate_segment_count(spec: Spectrum) -> tuple[int, dict]:
    """[tool_2 extract] Pick k with the largest (log-scale) eigengap between lambda_{k-1} and lambda_k.

    Sharp creases make parts nearly disconnected, giving near-zero eigenvalues; a log-scale gap
    finds the jump after them instead of noise in the tail."""
    lam = spec.eigvals
    eps = 1e-4
    lo = max(MIN_SEGMENTS, min(spec.n_components, MAX_SEGMENTS))
    best_k, best_gap = lo, -1.0
    gaps = {}
    for k in range(lo, min(MAX_SEGMENTS, len(lam) - 1) + 1):
        g = float(np.log((lam[k] + eps) / (lam[k - 1] + eps))) - 0.02 * k
        gaps[k] = g
        if g > best_gap:
            best_k, best_gap = k, g
    return best_k, {"eigenvalues": lam.round(5).tolist(), "gaps": {k: round(g, 5) for k, g in gaps.items()},
                    "components": spec.n_components}


def _components_within_labels(m: int, pairs: np.ndarray, labels: np.ndarray):
    same = labels[pairs[:, 0]] == labels[pairs[:, 1]]
    p = pairs[same]
    G = sp.coo_matrix((np.ones(len(p)), (p[:, 0], p[:, 1])), shape=(m, m))
    _, comp = csg.connected_components(G, directed=False)
    return comp


def decompose(mesh: Mesh, spec: Spectrum, k: int, seed: int = 0) -> np.ndarray:
    """[tool_2 decompose] Return face -> segment id (0..S-1), segments connected, sorted top-down."""
    k = int(np.clip(k, MIN_SEGMENTS, MAX_SEGMENTS))
    m = len(mesh.faces)
    U = spec.eigvecs[:, :k].copy()
    U /= np.linalg.norm(U, axis=1, keepdims=True) + 1e-12
    rng = np.random.default_rng(seed)
    best, best_inertia = None, np.inf
    for _ in range(6):
        cent, lab = kmeans2(U, k, minit="++", seed=rng, iter=50)
        inertia = ((U - cent[lab]) ** 2).sum()
        if inertia < best_inertia:
            best, best_inertia = lab, inertia
    labels = _components_within_labels(m, spec.pairs, best)
    labels = _merge_small(mesh, spec, labels)
    return _relabel(mesh, labels)


def _merge_small(mesh: Mesh, spec: Spectrum, labels: np.ndarray) -> np.ndarray:
    area = mesh.face_areas()
    total = area.sum()
    pairs, el = spec.pairs, spec.edge_len
    for _ in range(200):
        ids, inv = np.unique(labels, return_inverse=True)
        seg_area = np.bincount(inv, weights=area)
        seg_n = np.bincount(inv)
        small = np.nonzero((seg_area < 0.01 * total) | (seg_n < 12))[0]
        if len(small) == 0:
            break
        s = small[np.argmin(seg_area[small])]
        a, b = inv[pairs[:, 0]], inv[pairs[:, 1]]
        border = ((a == s) & (b != s)) | ((b == s) & (a != s))
        if not border.any():  # isolated component: keep it
            area[inv == s] += total  # mark as large so we skip it
            continue
        other = np.where(a[border] == s, b[border], a[border])
        shared = np.bincount(other, weights=el[border], minlength=len(ids))
        labels = np.where(inv == s, ids[np.argmax(shared)], labels)
    return labels


def _relabel(mesh: Mesh, labels: np.ndarray) -> np.ndarray:
    ids, inv = np.unique(labels, return_inverse=True)
    cy = np.bincount(inv, weights=mesh.face_centroids()[:, 1]) / np.bincount(inv)
    order = np.argsort(-cy)  # segment 0 = highest
    rank = np.empty_like(order)
    rank[order] = np.arange(len(order))
    return rank[inv]


def segment_adjacency(spec: Spectrum, labels: np.ndarray) -> dict[int, dict[int, float]]:
    a, b = labels[spec.pairs[:, 0]], labels[spec.pairs[:, 1]]
    out: dict[int, dict[int, float]] = {int(s): {} for s in np.unique(labels)}
    mask = a != b
    for x, y, l in zip(a[mask], b[mask], spec.edge_len[mask]):
        out[int(x)][int(y)] = out[int(x)].get(int(y), 0.0) + float(l)
        out[int(y)][int(x)] = out[int(y)].get(int(x), 0.0) + float(l)
    return out
