"""tool_1: Python audio-processing and analysis server (FastAPI)."""
from __future__ import annotations

import threading
import time
import uuid
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import models, store
from .audio import extract_audio, read_wav
from .evaluate import assign_stages, evaluate_attempt
from .matching import find_similar
from .notes import notes_in, pitches_to_notes
from .pitch import estimate_pitch
from .pipeline import generate_tutorial, new_steps

app = FastAPI(title="System X — guitar tutorial server")
MEDIA = {"video", "audio.wav", "voice.wav", "instrument.wav"}


def _get(tid: str) -> dict:
    try:
        return store.load(tid)
    except KeyError:
        raise HTTPException(404, "tutorial not found")


def _region(t: dict, rid: str) -> dict:
    for r in t.get("regions", []):
        if r["id"] == rid:
            return r
    raise HTTPException(404, "region not found")


@app.get("/api/config")
def config():
    return {"provider": models.PROVIDER, "fallback": models.FALLBACK}


@app.get("/api/tutorials")
def list_tutorials():
    out = []
    for tid in store.all_ids():
        t = store.load(tid)
        out.append({k: t.get(k) for k in ("id", "title", "status", "created", "duration")})
    return out


# ---------------------------------------------------------------- process 1
@app.post("/api/tutorials")
def create_tutorial(video: UploadFile = File(...), title: str = Form("")):
    """learner chooses an existing guitar lesson video (video_1) -> starts process 1."""
    tid = uuid.uuid4().hex[:12]
    d = store.tdir(tid)
    d.mkdir(parents=True)
    ext = Path(video.filename or "video.mp4").suffix.lower() or ".mp4"
    vf = f"video{ext}"
    with open(d / vf, "wb") as f:
        while chunk := video.file.read(1 << 20):
            f.write(chunk)
    t = {"id": tid, "title": title or Path(video.filename or "Lesson").stem, "created": time.time(),
         "status": "processing", "video_file": vf, "steps": new_steps(), "regions": [],
         "reference_notes": [], "attempts": [], "region_stages": {}}
    store.save(t)
    threading.Thread(target=generate_tutorial, args=(tid,), daemon=True).start()
    return {"id": tid}


@app.get("/api/tutorials/{tid}")
def get_tutorial(tid: str):
    t = _get(tid)
    t.pop("separation_labels", None)
    return t


@app.get("/api/tutorials/{tid}/media/{name}")
def media(tid: str, name: str):
    t = _get(tid)
    if name not in MEDIA:
        raise HTTPException(404)
    path = store.tdir(tid) / (t["video_file"] if name == "video" else name)
    if not path.exists():
        raise HTTPException(404)
    return FileResponse(path)


@app.get("/api/tutorials/{tid}/attempts/{aid}/recording")
def recording(tid: str, aid: str):
    t = _get(tid)
    a = next((a for a in t["attempts"] if a["id"] == aid), None)
    if not a:
        raise HTTPException(404)
    return FileResponse(store.tdir(tid) / a["recording_file"])


# ---------------------------------------------------------------- process 2
class RegionIn(BaseModel):
    id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,40}$")
    start: float = Field(ge=0)
    end: float = Field(gt=0)
    label: str = ""
    origin: str = "user"


class RegionsIn(BaseModel):
    regions: list[RegionIn]


@app.put("/api/tutorials/{tid}/regions")
def put_regions(tid: str, body: RegionsIn):
    """[human modify] tutorial_1 + regions_1 -> tutorial_2 + regions_2 (reference_notes unchanged)."""
    def fn(t):
        dur = t.get("duration") or 1e9
        regs = []
        for r in sorted(body.regions, key=lambda r: r.start):
            s, e = max(0.0, min(r.start, dur)), max(0.0, min(r.end, dur))
            if e - s >= 0.2:
                regs.append({"id": r.id, "start": round(s, 2), "end": round(e, 2),
                             "label": r.label or f"Region {len(regs) + 1}", "origin": r.origin})
        t["regions"] = regs
        t["regions_version"] = t.get("regions_version", 1) + 1
        t["region_stages"] = assign_stages(regs, t["attempts"])
    t = store.update(tid, fn)
    return {"regions": t["regions"], "region_stages": t["region_stages"],
            "regions_version": t["regions_version"]}


# ---------------------------------------------------------------- process 3
class MatchIn(BaseModel):
    query_region_id: str
    threshold: float = Field(0.7, ge=0, le=1)
    transpose: bool = False


@app.post("/api/tutorials/{tid}/match")
def match(tid: str, body: MatchIn):
    """[tool_1 match] query_region_1 + regions_1 + reference_notes_1 -> matched_regions_1."""
    t = _get(tid)
    _region(t, body.query_region_id)
    return {"query_region_id": body.query_region_id,
            "matched_regions": find_similar(body.query_region_id, t["regions"], t["reference_notes"],
                                            body.threshold, body.transpose)}


# ---------------------------------------------------------------- process 4
@app.get("/api/tutorials/{tid}/regions/{rid}/target_notes")
def target_notes(tid: str, rid: str):
    """[tool_1 select] selected_region_1 + reference_notes_1 -> target_notes_1."""
    t = _get(tid)
    r = _region(t, rid)
    return {"region": r, "target_notes": notes_in(t["reference_notes"], r["start"], r["end"])}


@app.post("/api/tutorials/{tid}/regions/{rid}/attempts")
def create_attempt(tid: str, rid: str, recording: UploadFile = File(...)):
    """recording_1 -[model_2 extract]-> detected_pitches_1 -[tool_1 translate]-> performed_notes_1
    -[tool_1 evaluate]-> score_1 + error_intervals_1 ; -[tool_1 assign]-> region_stages_1."""
    t = _get(tid)
    r = _region(t, rid)
    d = store.tdir(tid) / "attempts"
    d.mkdir(exist_ok=True)
    aid = uuid.uuid4().hex[:10]
    raw = d / f"{aid}.upload"
    with open(raw, "wb") as f:
        f.write(recording.file.read())
    wav = d / f"{aid}.wav"
    try:
        extract_audio(raw, wav)
    except RuntimeError as e:
        raise HTTPException(400, f"could not decode recording: {e}")
    finally:
        raw.unlink(missing_ok=True)
    x, sr = read_wav(wav)
    detected, provider = estimate_pitch(x, sr)
    performed = pitches_to_notes(detected)
    target = notes_in(t["reference_notes"], r["start"], r["end"])
    ev = evaluate_attempt(target, performed)
    attempt = {
        "id": aid, "region_id": rid, "created": time.time(), "recording_file": f"attempts/{aid}.wav",
        "provider": provider, "duration": round(len(x) / sr, 2),
        "detected_pitches": [p for p in detected if p["hz"] > 0],
        "target_notes": target, "performed_notes": ev["aligned_notes"], "offset": ev["offset"],
        "auto_score": ev["score"], "override_score": None, "error_intervals": ev["error_intervals"],
        "message": ev.get("message"),
    }

    def fn(t):
        t["attempts"].append(attempt)
        t["region_stages"] = assign_stages(t["regions"], t["attempts"])
    t = store.update(tid, fn)
    return {"attempt": attempt, "region_stages": t["region_stages"]}


# ---------------------------------------------------------------- process 5
class ScoreIn(BaseModel):
    score: float | None = Field(None, ge=0, le=100)


@app.put("/api/tutorials/{tid}/attempts/{aid}/score")
def override_score(tid: str, aid: str, body: ScoreIn):
    """[human modify] score_1 -> score_2 ; [tool_1 assign] region_stages_1 -> region_stages_2.
    `score: null` clears the override and restores the automatic score."""
    found = {}

    def fn(t):
        for a in t["attempts"]:
            if a["id"] == aid:
                a["override_score"] = body.score
                found["a"] = a
        t["region_stages"] = assign_stages(t["regions"], t["attempts"])
    t = store.update(tid, fn)
    if "a" not in found:
        raise HTTPException(404, "attempt not found")
    return {"attempt": found["a"], "region_stages": t["region_stages"]}


# ---------------------------------------------------------------- static web UI (tool_2)
DIST = Path(__file__).resolve().parent.parent / "web" / "dist"
if DIST.exists():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="web")
