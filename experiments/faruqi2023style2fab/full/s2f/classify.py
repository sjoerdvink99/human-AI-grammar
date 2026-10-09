"""tool_2: similarity-based functionality classification.

[tool_2 match]  segments + labeled_examples -> matches       (kNN over segment descriptors)
[tool_2 assign] segments + matches -> functionality_labels   (similarity vote + functional-relationship rules)
"""
from __future__ import annotations

import numpy as np

from .mesh import Mesh
from .segmentation import Spectrum, segment_adjacency

FEATURES = [
    "area_frac", "rel_size", "n_neighbors", "boundary_ratio", "normal_coherence",
    "mean_dihedral", "elongation", "flatness", "rel_height", "mean_normal_y",
    "bottom_contact", "inwardness", "concave_border",
    "d2_0", "d2_1", "d2_2", "d2_3", "d2_4", "d2_5",
]
# Relative weights in the match distance (topology/relationship features count more).
WEIGHTS = np.array([1.0, 0.8, 1.2, 1.0, 1.0, 1.0, 0.8, 0.8, 1.2, 1.2, 1.5, 1.5, 1.2] + [0.4] * 6)

FUNCTIONAL = "functional"
AESTHETIC = "aesthetic"


def segment_features(mesh: Mesh, spec: Spectrum, labels: np.ndarray, rng_seed: int = 0) -> list[dict]:
    """Scale-invariant descriptors per segment. mesh is a standardised mesh_2 (Y-up, on y=0)."""
    area = mesh.face_areas()
    total = area.sum()
    n = mesh.face_normals()
    c = mesh.face_centroids()
    ymin, ymax = mesh.vertices[:, 1].min(), mesh.vertices[:, 1].max()
    height = max(ymax - ymin, 1e-9)
    axis_xz = (area[:, None] * c).sum(0) / total  # global vertical axis through area centroid
    adj = segment_adjacency(spec, labels)
    pi, pj = spec.pairs[:, 0], spec.pairs[:, 1]
    li, lj = labels[pi], labels[pj]
    cosang = np.clip((n[pi] * n[pj]).sum(1), -1, 1)
    dihedral = np.arccos(cosang)
    concave = ((c[pj] - c[pi]) * n[pi]).sum(1) > 1e-12
    rng = np.random.default_rng(rng_seed)
    seg_ids = np.unique(labels)
    seg_area = {int(s): float(area[labels == s].sum()) for s in seg_ids}
    max_area = max(seg_area.values())
    out = []
    for s in seg_ids:
        s = int(s)
        mask = labels == s
        a = area[mask]
        A = a.sum()
        cs, ns = c[mask], n[mask]
        cen = (a[:, None] * cs).sum(0) / A
        internal = (li == s) & (lj == s)
        border = (li == s) ^ (lj == s)
        el = spec.edge_len
        mean_dihedral = float((dihedral[internal] * el[internal]).sum() / max(el[internal].sum(), 1e-12))
        blen = float(el[border].sum())
        cov = np.cov((cs - cen).T, aweights=a) if mask.sum() > 3 else np.eye(3) * 1e-6
        ev = np.sort(np.clip(np.linalg.eigvalsh(cov), 1e-12, None))[::-1]
        radial = cs - axis_xz
        radial[:, 1] = 0
        rl = np.linalg.norm(radial, axis=1, keepdims=True)
        rl[rl < 1e-9] = 1
        inward = float(-(a * ((ns * radial / rl).sum(1))).sum() / A)
        bottom = (cs[:, 1] - ymin < 0.02 * height) & (ns[:, 1] < -0.85)
        # D2 shape distribution of area-weighted samples
        k = min(200, mask.sum())
        idx = rng.choice(mask.sum(), size=k, p=a / A)
        pts = cs[idx]
        dd = np.linalg.norm(pts[:, None] - pts[None], axis=2)[np.triu_indices(k, 1)]
        dmax = dd.max() if dd.size and dd.max() > 0 else 1
        hist = np.histogram(dd / dmax, bins=6, range=(0, 1))[0].astype(float)
        hist /= max(hist.sum(), 1)
        out.append({
            "segment": s,
            "n_faces": int(mask.sum()),
            "neighbors": sorted(adj.get(s, {}).keys()),
            "centroid": cen.round(4).tolist(),
            "features": {
                "area_frac": A / total,
                "rel_size": A / max_area,
                "n_neighbors": min(len(adj.get(s, {})), 6) / 6,
                "boundary_ratio": min(blen / np.sqrt(A), 20) / 20,
                "normal_coherence": float(np.linalg.norm((a[:, None] * ns).sum(0)) / A),
                "mean_dihedral": min(mean_dihedral, 1.0),
                "elongation": float(np.sqrt(ev[1] / ev[0])),
                "flatness": float(np.sqrt(ev[2] / ev[0])),
                "rel_height": float((cen[1] - ymin) / height),
                "mean_normal_y": float((a * ns[:, 1]).sum() / A),
                "bottom_contact": float(a[bottom].sum() / A),
                "inwardness": inward,
                "concave_border": float(el[border & concave].sum() / max(blen, 1e-12)),
                **{f"d2_{i}": float(h) for i, h in enumerate(hist)},
            },
        })
    return out


def _vec(seg: dict) -> np.ndarray:
    return np.array([seg["features"][f] for f in FEATURES], dtype=float)


class ExampleIndex:
    """Standardised feature matrix over all labeled example segments."""

    def __init__(self, labeled_examples: list[dict]):
        rows, self.meta = [], []
        for ex in labeled_examples:
            for seg in ex["segments"]:
                rows.append(_vec(seg))
                self.meta.append({"example": ex["name"], "example_segment": seg["segment"],
                                  "label": seg["label"], "part": seg.get("part", "")})
        X = np.array(rows)
        self.mu = X.mean(0)
        self.sd = X.std(0) + 1e-6
        self.X = (X - self.mu) / self.sd * WEIGHTS


def match(features: list[dict], index: ExampleIndex, k: int = 5) -> list[dict]:
    """[tool_2 match] For every segment, the k most similar labeled example segments."""
    matches = []
    for seg in features:
        q = (_vec(seg) - index.mu) / index.sd * WEIGHTS
        d = np.linalg.norm(index.X - q, axis=1)
        order = np.argsort(d)[:k]
        scale = np.median(d) or 1.0
        for rank, i in enumerate(order):
            matches.append({
                "segment": seg["segment"], "rank": rank, **index.meta[i],
                "distance": round(float(d[i]), 3),
                "similarity": round(float(np.exp(-(d[i] / (0.5 * scale)) ** 2)), 3),
            })
    return matches


def assign(features: list[dict], matches: list[dict]) -> list[dict]:
    """[tool_2 assign] Combine the similarity vote with functional-relationship rules."""
    labels = []
    for seg in features:
        s = seg["segment"]
        f = seg["features"]
        ms = [m for m in matches if m["segment"] == s]
        wsum = sum(m["similarity"] for m in ms) + 1e-9
        vote = sum(m["similarity"] for m in ms if m["label"] == FUNCTIONAL) / wsum
        reasons = [f"{round(vote * 100)}% of similarity-weighted matches are functional"]
        score = vote
        if f["bottom_contact"] > 0.2:
            score = max(score, 0.95)
            reasons.append("rests on the build plate (load-bearing / print base)")
        if f["inwardness"] > 0.5 and f["area_frac"] > 0.03:
            score = min(1.0, score + 0.25)
            reasons.append("faces inward (holds or mates with another object)")
        if f["normal_coherence"] > 0.97 and f["n_neighbors"] * 6 >= 1 and f["rel_height"] < 0.98 and f["area_frac"] < 0.25:
            score = min(1.0, score + 0.1)
            reasons.append("planar surface (likely a contact or mounting face)")
        label = FUNCTIONAL if score >= 0.5 else AESTHETIC
        labels.append({"segment": s, "label": label, "confidence": round(abs(score - 0.5) * 2, 2),
                       "score": round(score, 3), "reasons": reasons})
    return labels
