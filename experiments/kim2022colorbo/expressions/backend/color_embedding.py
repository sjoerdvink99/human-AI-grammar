"""Process 1: (training_palettes_1: artifact tabular) -> [model train] -> (color_embedding_1: artifact numeric).

The model is a learned colour-co-occurrence embedding: colours are quantised into tokens
(hue x saturation x value bins plus neutrals), co-occurrence within each training palette is
counted, converted to positive PMI and factorised with a truncated SVD. Colours that tend to
appear together in palettes end up close together.
"""
from __future__ import annotations

import colorsys
import csv
import io
import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
PALETTES_CSV = DATA_DIR / "training_palettes.csv"
EMBEDDING_JSON = DATA_DIR / "color_embedding.json"

HUE_BINS = 12
SAT_BINS = 2
VAL_BINS = 3
NEUTRAL_BINS = 5
DIM = 12


def hex_to_rgb(h: str) -> tuple[int, int, int]:
    h = h.strip().lstrip("#")
    if len(h) != 6:
        raise ValueError(f"bad hex colour: {h!r}")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def rgb_to_hex(rgb) -> str:
    r, g, b = (int(max(0, min(255, round(float(c))))) for c in rgb)
    return f"#{r:02x}{g:02x}{b:02x}"


def n_tokens() -> int:
    return HUE_BINS * SAT_BINS * VAL_BINS + NEUTRAL_BINS


def color_token(rgb) -> int:
    r, g, b = (c / 255.0 for c in rgb)
    h, s, v = colorsys.rgb_to_hsv(r, g, b)
    if s < 0.15 or v < 0.12:
        return HUE_BINS * SAT_BINS * VAL_BINS + min(NEUTRAL_BINS - 1, int(v * NEUTRAL_BINS))
    hb = int(((h * 360 + 15) % 360) / (360 / HUE_BINS))
    sb = 0 if s < 0.55 else 1
    vb = min(VAL_BINS - 1, int(v * VAL_BINS))
    return (hb * SAT_BINS + sb) * VAL_BINS + vb


def token_bin_center(t: int) -> tuple[int, int, int]:
    if t >= HUE_BINS * SAT_BINS * VAL_BINS:
        v = (t - HUE_BINS * SAT_BINS * VAL_BINS + 0.5) / NEUTRAL_BINS
        return tuple(int(v * 255) for _ in range(3))  # type: ignore[return-value]
    vb = t % VAL_BINS
    sb = (t // VAL_BINS) % SAT_BINS
    hb = t // (VAL_BINS * SAT_BINS)
    h = (hb * 30) / 360.0
    s = 0.35 if sb == 0 else 0.8
    v = (vb + 0.6) / VAL_BINS
    r, g, b = colorsys.hsv_to_rgb(h, s, min(v, 1.0))
    return int(r * 255), int(g * 255), int(b * 255)


def load_training_palettes(text: str | None = None) -> list[dict]:
    """Rows of the training_palettes table: {name, colors:[hex...]}."""
    if text is None:
        text = PALETTES_CSV.read_text()
    rows = []
    for i, row in enumerate(csv.reader(io.StringIO(text))):
        if not row or (i == 0 and row[0].strip().lower() == "name"):
            continue
        colors = []
        for cell in row[1:]:
            try:
                hex_to_rgb(cell)
                colors.append("#" + cell.strip().lstrip("#").lower())
            except ValueError:
                pass
        if len(colors) >= 2:
            rows.append({"name": row[0].strip(), "colors": colors})
    if len(rows) < 5:
        raise ValueError("need at least 5 palettes with 2+ valid hex colours")
    return rows


@dataclass
class ColorEmbedding:
    vectors: np.ndarray  # (n_tokens, DIM), L2-normalised
    centers: list[str]   # representative hex for each token
    counts: list[int]    # how often each token appeared in training
    coords2d: list[list[float]]
    n_palettes: int

    def token_vec(self, rgb) -> np.ndarray:
        return self.vectors[color_token(rgb)]

    def similarity(self, a_rgb, b_rgb) -> float:
        return float(self.token_vec(a_rgb) @ self.token_vec(b_rgb))

    def to_json(self) -> dict:
        return {
            "vectors": self.vectors.round(5).tolist(),
            "centers": self.centers,
            "counts": self.counts,
            "coords2d": self.coords2d,
            "n_palettes": self.n_palettes,
        }

    @classmethod
    def from_json(cls, d: dict) -> "ColorEmbedding":
        return cls(np.array(d["vectors"], dtype=float), d["centers"], d["counts"], d["coords2d"], d["n_palettes"])


def train_color_embedding(training_palettes: list[dict]) -> ColorEmbedding:
    """[model train]: PPMI + SVD colour co-occurrence embedding."""
    n = n_tokens()
    co = np.zeros((n, n))
    sums = np.zeros((n, 3))
    counts = np.zeros(n, dtype=int)
    for row in training_palettes:
        rgbs = [hex_to_rgb(c) for c in row["colors"]]
        toks = [color_token(c) for c in rgbs]
        for t, c in zip(toks, rgbs):
            sums[t] += c
            counts[t] += 1
        for i, a in enumerate(toks):
            for j, b in enumerate(toks):
                if i != j:
                    # neighbours in a palette co-occur more strongly
                    co[a, b] += 1.0 + (0.5 if abs(i - j) == 1 else 0.0)
    co += 0.05  # smoothing so unseen tokens still get a vector
    total = co.sum()
    pr = co.sum(1, keepdims=True) / total
    pc = co.sum(0, keepdims=True) / total
    pmi = np.log((co / total) / (pr @ pc))
    ppmi = np.maximum(pmi, 0)
    u, s, _ = np.linalg.svd(ppmi)
    vecs = u[:, :DIM] * np.sqrt(s[:DIM])
    vecs /= np.linalg.norm(vecs, axis=1, keepdims=True) + 1e-9
    # 2-D map for display (PCA of the embedding)
    centered = vecs - vecs.mean(0)
    _, _, vt = np.linalg.svd(centered, full_matrices=False)
    xy = centered @ vt[:2].T
    xy = (xy - xy.min(0)) / (np.ptp(xy, 0) + 1e-9)
    centers = [
        rgb_to_hex(sums[t] / counts[t]) if counts[t] else rgb_to_hex(token_bin_center(t)) for t in range(n)
    ]
    return ColorEmbedding(vecs, centers, counts.tolist(), xy.round(4).tolist(), len(training_palettes))


def save_embedding(emb: ColorEmbedding) -> None:
    EMBEDDING_JSON.write_text(json.dumps(emb.to_json()))


def load_or_train() -> ColorEmbedding:
    if EMBEDDING_JSON.exists():
        try:
            return ColorEmbedding.from_json(json.loads(EMBEDDING_JSON.read_text()))
        except (KeyError, ValueError):
            pass
    emb = train_color_embedding(load_training_palettes())
    save_embedding(emb)
    return emb
