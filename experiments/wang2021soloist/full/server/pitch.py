"""model_2 extract: audio -> pitch_estimates (monophonic f0 over time).

tool_1 computes, per 50 ms frame, spectral peaks and a YIN f0 candidate;
model_2 decides the fundamental frequency of every voiced frame.
"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor

import numpy as np

from .audio import frame_signal
from .models import ModelError, ModelTask, run_model

HOP_S = 0.05
FRAME = 2048
FMIN, FMAX = 70.0, 1400.0
CHUNK = 300
PARALLEL = 4


def yin(frame: np.ndarray, sr: int, thresh: float = 0.15) -> tuple[float, float]:
    """Return (f0 Hz, aperiodicity 0..1) with the YIN algorithm."""
    x = frame.astype(np.float64)
    w = len(x) // 2
    tmin, tmax = int(sr / FMAX), min(int(sr / FMIN), w - 1)
    n = 1 << int(np.ceil(np.log2(len(x) + w)))
    corr = np.fft.irfft(np.fft.rfft(x, n) * np.conj(np.fft.rfft(x[:w], n)), n)[: tmax + 2]
    e = np.concatenate([[0.0], np.cumsum(x ** 2)])
    taus = np.arange(tmax + 2)
    d = e[w] + (e[taus + w] - e[taus]) - 2 * corr
    d[0] = 0
    cm = np.ones_like(d)
    cs = np.cumsum(d[1:])
    cm[1:] = d[1:] * np.arange(1, len(d)) / np.maximum(cs, 1e-12)
    region = cm[tmin: tmax + 1]
    below = np.where(region < thresh)[0]
    if len(below):
        k = below[0]
        while k + 1 < len(region) and region[k + 1] < region[k]:
            k += 1
    else:
        k = int(np.argmin(region))
    tau = k + tmin
    ap = float(cm[tau])
    if 1 <= tau < len(cm) - 1:  # parabolic interpolation
        a, b, c = cm[tau - 1], cm[tau], cm[tau + 1]
        den = a - 2 * b + c
        tau = tau + (0.5 * (a - c) / den if abs(den) > 1e-12 else 0)
    return float(sr / tau), min(1.0, ap)


def spectral_peaks(frame: np.ndarray, sr: int, k: int = 5) -> list[tuple[int, int]]:
    spec = np.abs(np.fft.rfft(frame * np.hanning(len(frame)))) + 1e-12
    db = 20 * np.log10(spec)
    freqs = np.fft.rfftfreq(len(frame), 1 / sr)
    lo, hi = np.searchsorted(freqs, 60), np.searchsorted(freqs, 5000)
    m = db[lo:hi]
    is_peak = np.where((m[1:-1] > m[:-2]) & (m[1:-1] >= m[2:]))[0] + 1
    if len(is_peak) == 0:
        return []
    top = is_peak[np.argsort(m[is_peak])[::-1][:k]]
    mx = m[top].max()
    out = []
    for p in sorted(top):
        a, b, c = m[p - 1], m[p], m[p + 1]
        den = a - 2 * b + c
        off = 0.5 * (a - c) / den if abs(den) > 1e-12 else 0
        f = freqs[lo + p] + off * (freqs[1] - freqs[0])
        out.append((int(round(f)), int(round(b - mx))))
    return out


def frame_features(x: np.ndarray, sr: int) -> tuple[list[dict], np.ndarray]:
    hop = int(HOP_S * sr)
    frames = frame_signal(x, FRAME, hop)
    db = 20 * np.log10(np.sqrt(np.mean(frames ** 2, axis=1)) + 1e-9)
    peak = db.max() if len(db) else 0
    active = (db > peak - 35) & (db > -55)
    feats = []
    for i in np.where(active)[0]:
        f0, ap = yin(frames[i], sr)
        feats.append({"i": int(i), "t": round(i * HOP_S, 2), "db": round(float(db[i] - peak), 1),
                      "yin": int(round(f0)), "ap": round(ap, 2), "peaks": spectral_peaks(frames[i], sr)})
    return feats, db


# ---------------------------------------------------------------- model_2 task

SYSTEM = (
    "You are model_2, a monophonic pitch-estimation model for guitar audio. For each analysis "
    "frame you receive spectral peaks and a YIN f0 candidate; you output the fundamental "
    "frequency of the single note sounding in the frame, or omit the frame if no clear pitched "
    "note sounds. Return only the structured output."
)


def _prompt(frames: list[dict]) -> str:
    rows = "\n".join(
        f"{f['i']},{f['t']},{f['db']},{f['yin']},{f['ap']},"
        + ";".join(f"{hz}:{d}" for hz, d in f["peaks"])
        for f in frames
    )
    return (
        "Estimate the fundamental frequency (Hz) of each 50 ms frame of monophonic guitar audio.\n"
        "Columns: i (frame index), t (s), db (loudness relative to loudest frame), yin (YIN f0 "
        "candidate Hz), ap (YIN aperiodicity 0..1, low = reliable), peaks (spectral peak Hz:dB "
        "relative to strongest peak).\n"
        "Guidance: guitar f0 lies between 80 and 1200 Hz. The harmonic peaks of one note are integer "
        "multiples of its f0; the f0 is the greatest common spacing, which may be weaker than its "
        "harmonics. Correct YIN octave errors using the peaks and neighbouring frames (notes last "
        "several frames). Omit frames with no pitched note (noise, attack transients with no "
        "harmonic structure, or very aperiodic frames). Read the frequency from the measured peaks / YIN value (or the peak spacing); do not snap to note names. Give hz with one decimal.\n\n"
        "i,t,db,yin,ap,peaks\n" + rows
    )


SCHEMA = {
    "type": "object",
    "properties": {
        "f0": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"i": {"type": "integer"}, "hz": {"type": "number"}},
                "required": ["i", "hz"],
            },
        }
    },
    "required": ["f0"],
}


def _validate(out: dict, frames: list[dict]) -> dict[int, float]:
    valid = {f["i"] for f in frames}
    res = {}
    for item in out.get("f0", []):
        i, hz = item.get("i"), item.get("hz")
        if i in valid and isinstance(hz, (int, float)) and FMIN <= hz <= FMAX:
            res[int(i)] = float(hz)
    if frames and not res and len(frames) > 10:
        raise ModelError("model_2 returned no voiced frames for a chunk with audible sound")
    return res


def _local(frames: list[dict]) -> dict[int, float]:
    """dsp provider: accept the YIN candidate where it is periodic enough."""
    return {f["i"]: float(f["yin"]) for f in frames if f["ap"] < 0.25 and FMIN <= f["yin"] <= FMAX}


PITCH = ModelTask(
    name="model_2 extract (pitch estimation)", system=SYSTEM, build_prompt=_prompt,
    schema=SCHEMA, validate=_validate, local=_local,
)


def estimate_pitch(x: np.ndarray, sr: int) -> tuple[list[dict], str]:
    """Returns pitch_estimates [{t, hz, db}] for every frame (hz=0 unvoiced) and the provider."""
    feats, db = frame_features(x, sr)
    chunks = [feats[s:s + CHUNK] for s in range(0, len(feats), CHUNK)]
    f0: dict[int, float] = {}
    providers = set()
    with ThreadPoolExecutor(PARALLEL) as pool:
        for res, prov in pool.map(lambda c: run_model(PITCH, c), chunks):
            f0.update(res)
            providers.add(prov)
    est = [{"t": round(i * HOP_S, 3), "hz": round(f0.get(i, 0.0), 2), "db": round(float(db[i]), 1)}
           for i in range(len(db))]
    return est, "+".join(sorted(providers)) or "none"
