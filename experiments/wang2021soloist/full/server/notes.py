"""tool_1 translate: pitch_estimates -> notes (reference_notes / performed_notes)."""
from __future__ import annotations

import math

NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
MIN_FRAMES = 2       # shortest note: 2 frames = 100 ms
ONSET_DB = 6.0       # loudness jump that starts a new note on the same pitch


def hz_to_midi(hz: float) -> float:
    return 69 + 12 * math.log2(hz / 440.0)


def note_name(midi: int) -> str:
    return f"{NAMES[midi % 12]}{midi // 12 - 1}"


def pitches_to_notes(est: list[dict], hop: float = 0.05) -> list[dict]:
    """Group consecutive voiced frames of the same rounded MIDI pitch into notes."""
    mid = [round(hz_to_midi(f["hz"])) if f["hz"] > 0 else None for f in est]
    # median-of-3 smoothing removes single-frame glitches
    sm = mid[:]
    for k in range(1, len(mid) - 1):
        a, b, c = mid[k - 1], mid[k], mid[k + 1]
        if a is not None and a == c and b != a:
            sm[k] = a
    notes: list[dict] = []
    start = None
    for k in range(len(sm) + 1):
        cur = sm[k] if k < len(sm) else None
        onset = (k < len(sm) and k > 0 and start is not None and cur == sm[k - 1]
                 and est[k]["db"] - est[k - 1]["db"] > ONSET_DB)
        if start is not None and (cur != sm[start] or onset):
            if k - start >= MIN_FRAMES:
                m = sm[start]
                notes.append({"start": round(est[start]["t"], 3), "end": round(est[k - 1]["t"] + hop, 3),
                              "midi": m, "name": note_name(m)})
            start = None
        if start is None and cur is not None:
            start = k
    return notes


def notes_in(notes: list[dict], start: float, end: float, relative: bool = True) -> list[dict]:
    """tool_1 select: notes whose centre lies in [start, end], optionally shifted to start at 0."""
    out = []
    for n in notes:
        c = (n["start"] + n["end"]) / 2
        if start <= c <= end:
            off = start if relative else 0.0
            out.append({**n, "start": round(max(n["start"], start) - off, 3),
                        "end": round(min(n["end"], end) - off, 3)})
    return out
