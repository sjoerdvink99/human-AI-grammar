"""model_1 decompose: audio_1 -> voice_track_1 + instrument_track_1.

tool_1 describes each 0.5 s window numerically, model_1 labels the windows
(voice / guitar / both / silence), tool_1 applies the labels as masks.
"""
from __future__ import annotations

import numpy as np
from scipy.signal import butter, sosfiltfilt

from .audio import frame_signal
from .models import ModelError, ModelTask, run_model

WIN_S = 0.5
LABELS = ["voice", "guitar", "both", "silence"]
CHUNK = 400  # windows per model call


def _f0_autocorr(frame: np.ndarray, sr: int) -> tuple[float, float]:
    """(f0 Hz, harmonicity 0..1) from normalized autocorrelation."""
    f = frame - frame.mean()
    n = len(f)
    spec = np.fft.rfft(f, 2 * n)
    ac = np.fft.irfft(np.abs(spec) ** 2)[:n]
    if ac[0] <= 1e-9:
        return 0.0, 0.0
    ac = ac / ac[0]
    lo, hi = int(sr / 1000), int(sr / 70)
    hi = min(hi, n - 1)
    if hi <= lo:
        return 0.0, 0.0
    lag = lo + int(np.argmax(ac[lo:hi]))
    return sr / lag, float(max(0.0, ac[lag]))


def window_features(x: np.ndarray, sr: int) -> list[dict]:
    win = int(WIN_S * sr)
    frames = frame_signal(x, win, win)
    feats = []
    peak_db = None
    for i, fr in enumerate(frames):
        rms = float(np.sqrt(np.mean(fr ** 2)) + 1e-9)
        db = 20 * np.log10(rms)
        p = np.abs(np.fft.rfft(fr * np.hanning(len(fr)))) ** 2 + 1e-12
        freqs = np.fft.rfftfreq(len(fr), 1 / sr)
        flat = float(np.exp(np.mean(np.log(p))) / np.mean(p))
        centroid = float(np.sum(freqs * p) / np.sum(p))
        zcr = float(np.mean(np.abs(np.diff(np.sign(fr))) > 0))
        # pitch behaviour across 10 sub-frames of 50 ms: guitar notes hold a pitch and jump
        # between notes, speech glides continuously
        subs = np.array_split(fr, 10)
        f0s, harms = zip(*[_f0_autocorr(s, sr) for s in subs])
        voiced = [f if h > 0.4 else 0.0 for f, h in zip(f0s, harms)]
        pairs = [(a, b) for a, b in zip(voiced, voiced[1:]) if a > 0 and b > 0]
        held = (sum(abs(12 * np.log2(b / a)) < 0.35 for a, b in pairs) / len(pairs)) if pairs else -1.0
        vf = [f for f in voiced if f > 0]
        feats.append({
            "i": i, "t": round(i * WIN_S, 2), "db": round(float(db), 1), "flat": round(flat, 3),
            "centroid": int(centroid), "zcr": round(zcr, 3),
            "harm": round(float(np.mean(harms)), 2),
            "f0": int(np.median(vf)) if vf else 0,
            "voiced": round(len(vf) / len(voiced), 2),
            "held": round(float(held), 2),
        })
        peak_db = db if peak_db is None else max(peak_db, db)
    for f in feats:
        f["rel_db"] = round(float(f["db"] - (peak_db or 0)), 1)
    return feats


# ---------------------------------------------------------------- model_1 task

SYSTEM = (
    "You are model_1, an audio source-separation model for guitar lesson videos. "
    "You receive numeric descriptors of consecutive 0.5-second windows of a lesson soundtrack "
    "and decide which sources are audible in each window: the instructor speaking, the guitar "
    "being played, both at once, or neither. Return only the structured output."
)


def _prompt(windows: list[dict]) -> str:
    rows = "\n".join(
        f"{w['i']},{w['t']},{w['rel_db']},{w['flat']},{w['centroid']},{w['zcr']},{w['harm']},{w['f0']},{w['voiced']},{w['held']}"
        for w in windows
    )
    return (
        "Label every window of this guitar-lesson soundtrack.\n"
        "Columns: i (window index), t (start s), rel_db (loudness relative to loudest window), "
        "flat (spectral flatness 0..1, high=noisy), centroid (Hz), zcr (zero-crossing rate), "
        "harm (periodicity 0..1), f0 (median pitch Hz, 0=unvoiced), voiced (fraction of 50 ms "
        "sub-frames that are pitched), held (fraction of consecutive pitched sub-frames whose pitch "
        "stays within 0.35 semitone; -1=unknown).\n"
        "Cues: guitar = strongly periodic (harm high), pitch held steady within each note and jumping "
        "between notes (held high, e.g. > 0.6), voiced close to 1, f0 often 80-1000 Hz; voice = pitch "
        "glides continuously (held low), f0 ~85-260 Hz, interrupted by unvoiced sounds (voiced < 1, "
        "higher zcr/flatness), syllabic loudness; both = cues of each mixed; silence = rel_db below about -40 "
        "or nothing audible. Prefer temporally coherent labels (sources rarely change every window).\n"
        f"Labels allowed: {', '.join(LABELS)}. Return one label per window index.\n\n"
        "i,t,rel_db,flat,centroid,zcr,harm,f0,voiced,held\n" + rows
    )


SCHEMA = {
    "type": "object",
    "properties": {
        "labels": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"i": {"type": "integer"}, "label": {"type": "string", "enum": LABELS}},
                "required": ["i", "label"],
            },
        }
    },
    "required": ["labels"],
}


def _validate(out: dict, windows: list[dict]) -> list[str]:
    idx = {w["i"]: k for k, w in enumerate(windows)}
    labels = [None] * len(windows)
    for item in out.get("labels", []):
        k = idx.get(item.get("i"))
        if k is not None and item.get("label") in LABELS:
            labels[k] = item["label"]
    missing = sum(l is None for l in labels)
    if missing > 0.1 * len(windows):
        raise ModelError(f"model_1 labelled only {len(windows) - missing}/{len(windows)} windows")
    local = _local(windows)
    return [l if l is not None else local[k] for k, l in enumerate(labels)]


def _local(windows: list[dict]) -> list[str]:
    """dsp provider: rule-based labelling from the same descriptors."""
    out = []
    for w in windows:
        if w["rel_db"] < -40:
            out.append("silence")
        elif w["harm"] > 0.6 and w["held"] >= 0.6:
            out.append("guitar")
        elif 0 <= w["held"] < 0.4 or w["voiced"] < 0.7 or w["flat"] > 0.25 or w["zcr"] > 0.15:
            out.append("voice")
        else:
            out.append("both")
    # majority smoothing over 3 windows
    sm = out[:]
    for k in range(1, len(out) - 1):
        if out[k - 1] == out[k + 1] != out[k]:
            sm[k] = out[k - 1]
    return sm


SEPARATE = ModelTask(
    name="model_1 decompose (source separation)", system=SYSTEM, build_prompt=_prompt,
    schema=SCHEMA, validate=_validate, local=_local,
)


def label_windows(x: np.ndarray, sr: int) -> tuple[list[str], str, list[dict]]:
    windows = window_features(x, sr)
    labels: list[str] = []
    providers = set()
    for s in range(0, len(windows), CHUNK):
        chunk = windows[s:s + CHUNK]
        res, prov = run_model(SEPARATE, chunk)
        labels += res
        providers.add(prov)
    return labels, "+".join(sorted(providers)), windows


def apply_labels(x: np.ndarray, sr: int, labels: list[str]) -> tuple[np.ndarray, np.ndarray]:
    """tool_1 masking: window labels -> voice and instrument tracks (smooth gain envelopes)."""
    win = int(WIN_S * sr)
    centers = (np.arange(len(labels)) + 0.5) * win
    gv = np.array([1.0 if l == "voice" else 0.7 if l == "both" else 0.0 for l in labels])
    gg = np.array([1.0 if l in ("guitar", "both") else 0.0 for l in labels])
    t = np.arange(len(x))
    env_v = np.interp(t, centers, gv) if len(labels) else np.zeros(len(x))
    env_g = np.interp(t, centers, gg) if len(labels) else np.zeros(len(x))
    sos_voice = butter(4, [120, 3800], btype="band", fs=sr, output="sos")
    voice = sosfiltfilt(sos_voice, x) * env_v
    # in 'both' windows, attenuate the speech formant band in the guitar track
    sos_notch = butter(2, [700, 3000], btype="bandstop", fs=sr, output="sos")
    both = np.interp(t, centers, np.array([1.0 if l == "both" else 0.0 for l in labels])) if len(labels) else 0
    guitar = (x * (1 - both) + sosfiltfilt(sos_notch, x) * both) * env_g
    return voice.astype(np.float32), guitar.astype(np.float32)
