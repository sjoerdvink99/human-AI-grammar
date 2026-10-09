"""Process 1 (Generate Interactive Tutorial), run in a background thread.

video_1 -[tool_1 extract]-> audio_1 -[model_1 decompose]-> voice_track_1 + instrument_track_1
-[tool_1 extract]-> regions_1 -[model_2 extract]-> pitch_estimates_1 -[tool_1 translate]->
reference_notes_1 ; the browser (tool_2 compose) assembles tutorial_1 from these.
"""
from __future__ import annotations

import json
import time
import traceback

from . import store
from .audio import SR, extract_audio, read_wav, write_wav
from .notes import pitches_to_notes
from .pitch import estimate_pitch
from .segmentation import detect_regions
from .separation import apply_labels, label_windows

STEPS = [
    ("extract_audio", "tool_1 extract — soundtrack from video"),
    ("separate", "model_1 decompose — voice / guitar separation"),
    ("regions", "tool_1 extract — demonstration regions from loudness"),
    ("pitch", "model_2 extract — pitch estimation"),
    ("notes", "tool_1 translate — pitches to reference notes"),
]


def new_steps() -> list[dict]:
    return [{"key": k, "label": l, "state": "pending", "provider": None, "seconds": None} for k, l in STEPS]


def _step(tid: str, key: str, **kw) -> None:
    def fn(t):
        for s in t["steps"]:
            if s["key"] == key:
                s.update(kw)
    store.update(tid, fn)


def generate_tutorial(tid: str) -> None:
    d = store.tdir(tid)
    t = store.load(tid)
    current = None
    try:
        current = "extract_audio"
        _step(tid, current, state="running"); t0 = time.time()
        extract_audio(d / t["video_file"], d / "audio.wav")
        x, sr = read_wav(d / "audio.wav")
        assert sr == SR
        _step(tid, current, state="done", seconds=round(time.time() - t0, 1), provider="ffmpeg")

        current = "separate"
        _step(tid, current, state="running"); t0 = time.time()
        labels, prov, _ = label_windows(x, sr)
        voice, guitar = apply_labels(x, sr, labels)
        write_wav(d / "voice.wav", voice)
        write_wav(d / "instrument.wav", guitar)
        _step(tid, current, state="done", seconds=round(time.time() - t0, 1), provider=prov)

        current = "regions"
        _step(tid, current, state="running"); t0 = time.time()
        regions = detect_regions(guitar, sr)
        _step(tid, current, state="done", seconds=round(time.time() - t0, 1), provider="tool_1")

        current = "pitch"
        _step(tid, current, state="running"); t0 = time.time()
        est, prov = estimate_pitch(guitar, sr)
        (d / "pitch_estimates.json").write_text(json.dumps(est))
        _step(tid, current, state="done", seconds=round(time.time() - t0, 1), provider=prov)

        current = "notes"
        _step(tid, current, state="running"); t0 = time.time()
        notes = pitches_to_notes(est)
        _step(tid, current, state="done", seconds=round(time.time() - t0, 1), provider="tool_1")

        def finish(t):
            t.update(status="ready", duration=round(len(x) / sr, 2), regions=regions,
                     reference_notes=notes, separation_labels=labels,
                     region_stages={r["id"]: "New" for r in regions})
        store.update(tid, finish)
    except Exception as e:  # noqa: BLE001
        traceback.print_exc()
        if current:
            _step(tid, current, state="error")
        store.update(tid, lambda t: t.update(status="error", error=str(e)))
