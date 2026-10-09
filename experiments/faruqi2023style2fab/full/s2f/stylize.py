"""[model modify]~ : mesh_2 + segments + functionality_labels_2 + style_prompt -> mesh_3

The design's model is a CLIP-guided neural stylisation method. Only a text model is available here, so
the step is split in two:
  1. the model reads the style prompt and a description of every segment, and writes a *style program*
     (a pattern, displacement amplitude, frequency and colours for each aesthetic segment);
  2. deterministic code validates the program and applies it as per-vertex displacement and colour.
Functional geometry is preserved by construction: every vertex touching a functional face keeps
its exact position, and displacement fades in over a few vertex rings away from functional regions."""
from __future__ import annotations

import re

import numpy as np
import scipy.sparse as sp
import scipy.sparse.csgraph as csg
from scipy.spatial import cKDTree

from .llm import ModelError, call_model, extract_json
from .mesh import Mesh, subdivide_midpoint

PATTERNS = {
    "smooth": "no relief, colour only",
    "noise": "organic, irregular bumpy relief (stone, bark, coral, rough)",
    "ridges": "horizontal ridges or grooves stacked along the height",
    "ribs": "vertical ribs/flutes running around the object",
    "waves": "flowing diagonal waves",
    "bumps": "regular grid of rounded studs/dots",
    "cells": "cellular/voronoi pattern with grooves between cells (scales, honeycomb, cracked)",
    "spikes": "sharp pointed protrusions (thorny, crystalline, spiky)",
}
MAX_AMPLITUDE = 0.025  # fraction of bbox diagonal at amplitude=1
FALLOFF_RINGS = 4
TARGET_FACES = 15000

SYSTEM = ("You are the stylisation component of a 3D-printing design tool. You translate a natural-language "
          "style description into a JSON style program for selected mesh segments. Reply with one JSON object only.")


def describe_segments(features: list[dict], labels: dict[int, str]) -> str:
    lines = []
    for seg in features:
        f = seg["features"]
        s = seg["segment"]
        h = f["rel_height"]
        pos = "top" if h > 0.7 else "bottom" if h < 0.3 else "middle"
        facing = ("faces up" if f["mean_normal_y"] > 0.5 else "faces down" if f["mean_normal_y"] < -0.5
                  else "faces inward" if f["inwardness"] > 0.5 else "faces outward/sideways")
        shape = "flat" if f["normal_coherence"] > 0.95 else "curved"
        lines.append(f"- segment {s} [{labels[s].upper()}]: {shape}, at the {pos} of the object, {facing}, "
                     f"{round(f['area_frac'] * 100)}% of surface area, {'elongated' if f['elongation'] < 0.4 else 'compact'}")
    return "\n".join(lines)


def build_prompt(style_prompt: str, features: list[dict], labels: dict[int, str]) -> str:
    aesthetic = [s for s, l in labels.items() if l == "aesthetic"]
    pats = "\n".join(f'  "{k}": {v}' for k, v in PATTERNS.items())
    return f"""Style description from the user:
\"\"\"{style_prompt}\"\"\"

The object has been segmented. FUNCTIONAL segments must not be changed (they keep geometry and get the base colour).
Only these AESTHETIC segment ids may be styled: {aesthetic}

Segments:
{describe_segments(features, labels)}

Available relief patterns:
{pats}

Return JSON with exactly this shape:
{{
  "interpretation": "<one sentence: how you read the style>",
  "base_color": "#rrggbb",          // material colour, also used for functional regions
  "segments": [
    {{"id": <aesthetic segment id>, "pattern": "<one of {list(PATTERNS)}>",
      "amplitude": <0..1, relief depth>, "frequency": <1..40, pattern repetitions across the object>,
      "sharpness": <0..1>, "color": "#rrggbb", "accent_color": "#rrggbb",
      "rationale": "<short>"}}
  ]
}}
Include one entry for every aesthetic segment. Choose patterns, colours and amplitudes that best evoke the style."""


_HEX = re.compile(r"^#[0-9a-fA-F]{6}$")


def _hex(v, default: str) -> str:
    return v if isinstance(v, str) and _HEX.match(v) else default


def validate_program(raw: dict, labels: dict[int, str]) -> tuple[dict, list[str]]:
    """Enforce the representation constraints: only aesthetic segments, known patterns, bounded values."""
    warnings = []
    base = _hex(raw.get("base_color"), "#c8c8c8")
    aesthetic = {s for s, l in labels.items() if l == "aesthetic"}
    segs = {}
    for e in raw.get("segments", []) or []:
        try:
            sid = int(e.get("id"))
        except (TypeError, ValueError):
            warnings.append(f"dropped entry with invalid id {e.get('id')!r}")
            continue
        if sid not in aesthetic:
            warnings.append(f"ignored styling for segment {sid}: it is functional or unknown")
            continue
        pat = e.get("pattern") if e.get("pattern") in PATTERNS else "noise"
        if pat != e.get("pattern"):
            warnings.append(f"segment {sid}: unknown pattern {e.get('pattern')!r} replaced by 'noise'")

        def num(key, lo, hi, d):
            try:
                return float(np.clip(float(e.get(key, d)), lo, hi))
            except (TypeError, ValueError):
                return d
        segs[sid] = {"id": sid, "pattern": pat, "amplitude": num("amplitude", 0, 1, 0.4),
                     "frequency": num("frequency", 1, 40, 8), "sharpness": num("sharpness", 0, 1, 0.3),
                     "color": _hex(e.get("color"), base), "accent_color": _hex(e.get("accent_color"), base),
                     "rationale": str(e.get("rationale", ""))[:300]}
    for sid in sorted(aesthetic - set(segs)):
        warnings.append(f"segment {sid}: no style returned, left smooth")
        segs[sid] = {"id": sid, "pattern": "smooth", "amplitude": 0, "frequency": 1, "sharpness": 0,
                     "color": base, "accent_color": base, "rationale": "not specified by model"}
    return {"interpretation": str(raw.get("interpretation", ""))[:500], "base_color": base,
            "segments": [segs[k] for k in sorted(segs)]}, warnings


def generate_program(style_prompt: str, features: list[dict], labels: dict[int, str]) -> tuple[dict, list[str]]:
    prompt = build_prompt(style_prompt, features, labels)
    last_err = None
    for _ in range(2):  # one retry on malformed output
        try:
            return validate_program(extract_json(call_model(prompt, system=SYSTEM)), labels)
        except ModelError as e:
            last_err = e
    raise last_err


# ---------------- deterministic application ----------------
def _rgb(h: str) -> np.ndarray:
    return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])


def _pattern(name: str, P: np.ndarray, freq: float, sharp: float, seed: int) -> np.ndarray:
    """Return values in [-1, 1] for points P (unit-scale, Y-up)."""
    rng = np.random.default_rng(seed)
    theta = np.arctan2(P[:, 2], P[:, 0])
    y = P[:, 1]
    if name == "smooth":
        return np.zeros(len(P))
    if name == "noise" or name == "spikes":
        val = np.zeros(len(P))
        amp, f = 1.0, freq
        for _ in range(3):
            dirs = rng.normal(size=(6, 3))
            dirs /= np.linalg.norm(dirs, axis=1, keepdims=True)
            ph = rng.uniform(0, 2 * np.pi, 6)
            val += amp * np.sin(P @ dirs.T * f * 2 * np.pi / 4 + ph).mean(1)
            amp, f = amp * 0.5, f * 2.1
        val /= np.abs(val).max() + 1e-9
        if name == "spikes":
            val = np.clip(val, 0, None) ** (3 + 6 * sharp) * 2 - 0.15
            return np.clip(val / (np.abs(val).max() + 1e-9), -1, 1)
    elif name == "ridges":
        val = np.sin(2 * np.pi * freq * y)
    elif name == "ribs":
        val = np.sin(max(round(freq * 2), 3) * theta)
    elif name == "waves":
        val = np.sin(2 * np.pi * freq * y + 2.5 * np.sin(3 * theta))
    elif name == "bumps":
        val = np.sin(2 * np.pi * freq * P[:, 0]) * np.sin(2 * np.pi * freq * y) * np.sin(2 * np.pi * freq * P[:, 2])
        val = np.clip(val, 0, None) * 2 - 0.3
    elif name == "cells":
        n = int(np.clip(freq ** 2 * 2, 8, 2000))
        lo, hi = P.min(0), P.max(0)
        seeds = rng.uniform(lo, hi, size=(n, 3))
        d, _ = cKDTree(seeds).query(P, k=2)
        edge = d[:, 1] - d[:, 0]
        width = 0.3 / freq
        val = np.clip(edge / width, 0, 1) * 2 - 1  # grooves (-1) along cell borders
    else:
        val = np.zeros(len(P))
    # sharpness: push toward square-ish profile
    if sharp > 0:
        val = np.sign(val) * np.abs(val) ** (1 - 0.7 * sharp)
    return val


def apply_program(mesh_2: Mesh, face_segments: np.ndarray, labels: dict[int, str], program: dict) -> tuple[Mesh, np.ndarray, dict]:
    """Return (mesh_3, face_segments_3, preservation report)."""
    mesh, fseg = mesh_2.copy(), np.asarray(face_segments)
    n_parent = len(mesh.vertices)
    while len(mesh.faces) < TARGET_FACES:
        mesh, fseg, _ = subdivide_midpoint(mesh, fseg)
    V, F = mesh.vertices, mesh.faces
    nv, S = len(V), int(fseg.max()) + 1
    # per-vertex incidence weights by segment
    inc = np.zeros((nv, S))
    for k in range(3):
        np.add.at(inc, (F[:, k], fseg), 1)
    inc /= inc.sum(1, keepdims=True) + 1e-12
    functional = np.array([labels.get(s) != "aesthetic" for s in range(S)])
    fixed = (inc[:, functional] > 0).any(1)
    # falloff by vertex-ring distance from fixed vertices
    A = mesh.vertex_adjacency()
    if fixed.any():
        dist = csg.dijkstra(A, unweighted=True, indices=np.nonzero(fixed)[0], min_only=True, limit=FALLOFF_RINGS + 1)
        t = np.clip(np.nan_to_num(dist, posinf=FALLOFF_RINGS) / FALLOFF_RINGS, 0, 1)
    else:
        t = np.ones(nv)
    mask = t * t * (3 - 2 * t)  # smoothstep
    mask[fixed] = 0.0
    normals = mesh.vertex_normals()
    base = _rgb(program["base_color"])
    disp = np.zeros(nv)
    colors = np.zeros((nv, 3))
    weight = np.zeros(nv)
    for i, seg in enumerate(program["segments"]):
        s = seg["id"]
        w = inc[:, s]
        sel = w > 0
        if not sel.any():
            continue
        val = _pattern(seg["pattern"], V[sel], seg["frequency"], seg["sharpness"], seed=1000 + s)
        disp[sel] += w[sel] * val * seg["amplitude"] * MAX_AMPLITUDE
        mix = ((val + 1) / 2)[:, None] if seg["pattern"] != "smooth" else np.zeros((sel.sum(), 1))
        c = (1 - mix) * _rgb(seg["color"]) + mix * _rgb(seg["accent_color"])
        colors[sel] += w[sel, None] * c
        weight[sel] += w[sel]
    colors += (1 - weight)[:, None] * base  # functional share of each vertex gets the base colour
    newV = V + normals * (disp * mask)[:, None]
    mesh_3 = Mesh(newV, F.copy(), np.clip(colors, 0, 1), dict(mesh_2.meta))
    # verification: functional vertices of mesh_3 are exactly where they are in the subdivided mesh_2
    dev = np.linalg.norm(newV[fixed] - V[fixed], axis=1)
    orig_fixed_parent = fixed[:n_parent]
    report = {
        "functional_vertices": int(fixed.sum()),
        "max_functional_deviation": float(dev.max()) if dev.size else 0.0,
        "max_functional_deviation_mm": float(dev.max() * mesh_2.meta.get("scale", 1.0)) if dev.size else 0.0,
        "original_functional_vertices_unchanged": bool(np.array_equal(newV[:n_parent][orig_fixed_parent],
                                                                      mesh_2.vertices[orig_fixed_parent])),
        "max_aesthetic_displacement_mm": float(np.abs(disp * mask).max() * mesh_2.meta.get("scale", 1.0)),
        "faces": int(len(F)),
    }
    return mesh_3, fseg, report


def stylize(mesh_2: Mesh, face_segments: np.ndarray, features: list[dict], labels: dict[int, str], style_prompt: str):
    if not style_prompt.strip():
        raise ValueError("style prompt is empty")
    if not any(l == "aesthetic" for l in labels.values()):
        raise ValueError("no aesthetic segments to stylise; mark at least one segment as aesthetic")
    program, warnings = generate_program(style_prompt, features, labels)
    mesh_3, fseg3, report = apply_program(mesh_2, face_segments, labels, program)
    return mesh_3, fseg3, program, warnings, report
