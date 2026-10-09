"""Tests for the deterministic tool_1 steps (no model calls)."""
import numpy as np

from server.evaluate import assign_stages, evaluate_attempt
from server.matching import find_similar
from server.notes import notes_in, pitches_to_notes
from server.pitch import yin
from server.segmentation import detect_regions


def _notes(midis, t0=0.0, d=0.5):
    return [{"start": t0 + i * d, "end": t0 + (i + 1) * d, "midi": m, "name": str(m)} for i, m in enumerate(midis)]


def test_yin_finds_pitch():
    sr = 22050
    t = np.arange(2048) / sr
    x = np.sin(2 * np.pi * 196 * t) + 0.5 * np.sin(2 * np.pi * 392 * t)
    f0, ap = yin(x, sr)
    assert abs(f0 - 196) < 2 and ap < 0.2


def test_pitches_to_notes_groups_frames():
    est = [{"t": i * 0.05, "hz": 329.6 if i < 10 else 392.0 if i < 20 else 0.0, "db": -10} for i in range(25)]
    notes = pitches_to_notes(est)
    assert [n["name"] for n in notes] == ["E4", "G4"]
    assert notes[0]["start"] == 0 and abs(notes[1]["end"] - 1.0) < 1e-6


def test_notes_in_is_relative():
    out = notes_in(_notes([60, 62, 64], t0=10), 10.4, 11.2)
    assert [n["midi"] for n in out] == [62] and out[0]["start"] == 0.1


def test_regions_from_loudness():
    sr = 22050
    x = np.zeros(sr * 10, dtype=np.float32)
    x[2 * sr:5 * sr] = 0.5 * np.sin(np.arange(3 * sr) * 0.1)
    regs = detect_regions(x, sr)
    assert len(regs) == 1 and 1.7 < regs[0]["start"] < 2.1 and 4.9 < regs[0]["end"] < 5.4


def test_match_exact_and_transposed():
    A = [64, 67, 69, 71]
    notes = _notes(A, 0) + _notes(A, 10) + _notes([m + 2 for m in A], 20) + _notes([50, 51, 52, 53], 30)
    regions = [{"id": f"r{k}", "start": k * 10, "end": k * 10 + 2} for k in range(4)]
    assert [m["region_id"] for m in find_similar("r0", regions, notes, 0.7)] == ["r1"]
    assert {m["region_id"] for m in find_similar("r0", regions, notes, 0.7, transpose=True)} == {"r1", "r2"}


def test_evaluate_scores_and_errors_with_latency():
    target = _notes([64, 67, 69, 71], 0.2)
    performed = [{**n, "start": n["start"] + 0.15, "end": n["end"] + 0.15} for n in _notes([64, 67, 72, 71], 0.2)]
    r = evaluate_attempt(target, performed)
    assert r["score"] == 75.0
    assert [e["kind"] for e in r["error_intervals"]] == ["wrong"]


def test_stages_and_override():
    regions = [{"id": "a"}, {"id": "b"}]
    attempts = [{"region_id": "a", "auto_score": 90.0, "override_score": None}]
    assert assign_stages(regions, attempts) == {"a": "Polishing", "b": "New"}
    attempts[0]["override_score"] = 100
    assert assign_stages(regions, attempts)["a"] == "Aced"
