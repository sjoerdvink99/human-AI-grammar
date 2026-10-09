"""tool_1 extract: instrument_track -> regions (demonstration spans from loudness)."""
from __future__ import annotations

import uuid

import numpy as np

from .audio import frame_signal

HOP_S = 0.05
MERGE_GAP_S = 1.0
MIN_LEN_S = 1.5
PAD_S = 0.15


def detect_regions(guitar: np.ndarray, sr: int) -> list[dict]:
    hop = int(HOP_S * sr)
    frames = frame_signal(guitar, hop * 2, hop)
    db = 20 * np.log10(np.sqrt(np.mean(frames ** 2, axis=1)) + 1e-9)
    if len(db) == 0:
        return []
    thresh = max(db.max() - 30, -50)
    active = db > thresh
    spans: list[list[float]] = []
    for i, a in enumerate(active):
        t = i * HOP_S
        if a:
            if spans and t - spans[-1][1] <= MERGE_GAP_S:
                spans[-1][1] = t + HOP_S
            else:
                spans.append([t, t + HOP_S])
    dur = len(guitar) / sr
    regions = []
    for s, e in spans:
        if e - s >= MIN_LEN_S:
            regions.append({"id": uuid.uuid4().hex[:8], "start": round(max(0, s - PAD_S), 2),
                            "end": round(min(dur, e + PAD_S), 2), "label": f"Region {len(regions) + 1}",
                            "origin": "auto"})
    return regions
