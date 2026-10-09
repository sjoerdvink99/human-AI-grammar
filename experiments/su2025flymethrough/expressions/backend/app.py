"""HTTP API + static frontend.  Run:  .venv/bin/uvicorn backend.app:app --port 8000"""
from __future__ import annotations

import shutil
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import store
from .pipeline.mapview import compose_map
from .processes import process1_reconstruct, process4_locate, segment_annotation

ROOT = store.ROOT
FRONT = ROOT / "frontend"
app = FastAPI(title="System X")


def _state(pid):
    try:
        return store.load(pid)
    except (FileNotFoundError, ValueError):
        raise HTTPException(404, "no such project")


def _annotation(s, aid):
    for a in s["annotations"]:
        if a["id"] == aid:
            return a
    raise HTTPException(404, "no such annotation")


# ---------------------------------------------------------------- process 1
@app.get("/api/projects")
def projects():
    return store.list_projects()


@app.post("/api/projects")
async def create_project(video: UploadFile | None = File(None), demo: bool = Form(False),
                         n_frames: int = Form(24), altitude_m: float = Form(60), focal_factor: float = Form(0.8)):
    settings = {"n_frames": max(4, min(80, n_frames)), "altitude_m": altitude_m, "focal_factor": focal_factor}
    if demo:
        src = ROOT / "samples" / "demo_drone.mp4"
        if not src.exists():
            raise HTTPException(400, "demo video missing: run scripts/make_demo_video.py")
        name = "Demo site (synthetic)"
    elif video is not None:
        name = Path(video.filename or "video").stem
    else:
        raise HTTPException(400, "upload a video or choose the demo")
    s = store.new_project(name, settings)
    d = store.project_dir(s["id"])
    ext = Path(video.filename).suffix.lower() if video is not None and not demo else ".mp4"
    dst = d / f"drone_video{ext or '.mp4'}"
    if demo:
        shutil.copy(src, dst)
    else:
        with dst.open("wb") as f:
            shutil.copyfileobj(video.file, f)
    with store.edit(s["id"]) as st:
        st["drone_video"] = {"file": dst.name, "name": name}
    job = store.start_job("reconstruct", s["id"], process1_reconstruct, s["id"])
    return {"project": s["id"], "job": job["id"]}


@app.get("/api/projects/{pid}")
def get_project(pid: str):
    return _state(pid)


@app.delete("/api/projects/{pid}")
def delete_project(pid: str):
    _state(pid)
    shutil.rmtree(store.project_dir(pid))
    return {"ok": True}


@app.get("/api/projects/{pid}/files/{path:path}")
def project_file(pid: str, path: str):
    d = store.project_dir(pid)
    p = (d / path).resolve()
    if d not in p.parents or not p.is_file():
        raise HTTPException(404)
    return FileResponse(p, headers={"Cache-Control": "no-cache"})


# ---------------------------------------------------------------- process 2
class FrameSelection(BaseModel):
    frames: list[int]


@app.put("/api/projects/{pid}/selected_frames")
def put_selected_frames(pid: str, body: FrameSelection):
    """[human select] video_frames_1* -> selected_frames_1*"""
    with store.edit(pid) as s:
        n = len(s["video_frames"])
        s["selected_frames"] = sorted({f for f in body.frames if 0 <= f < n})
        return s["selected_frames"]


class ObjectTypes(BaseModel):
    types: list[str]


@app.put("/api/projects/{pid}/object_types")
def put_object_types(pid: str, body: ObjectTypes):
    """[human specify] -> object_types_1*"""
    clean = []
    for t in body.types:
        t = " ".join(t.split()).strip().lower()[:40]
        if t and t not in clean:
            clean.append(t)
    with store.edit(pid) as s:
        used = {a["type"] for a in s["annotations"]}
        missing = used - set(clean)
        if missing:
            raise HTTPException(400, f"type in use by annotations: {', '.join(sorted(missing))}")
        s["object_types"] = clean
        return clean


class Point(BaseModel):
    x: float
    y: float
    positive: bool = True


class NewAnnotation(BaseModel):
    frame: int
    type: str
    points: list[Point] = []


@app.post("/api/projects/{pid}/annotations")
def new_annotation(pid: str, body: NewAnnotation):
    with store.edit(pid) as s:
        if body.frame not in s["selected_frames"]:
            raise HTTPException(400, "frame is not selected")
        if body.type not in s["object_types"]:
            raise HTTPException(400, "unknown object type")
        a = {"id": s["next_annotation_id"], "frame": body.frame, "type": body.type,
             "points": [p.model_dump() for p in body.points], "points_version": 1,
             "rounds": [], "current_round": None, "confirmed": False}
        s["next_annotation_id"] += 1
        s["annotations"].append(a)
        return a


class Points(BaseModel):
    points: list[Point]


@app.put("/api/projects/{pid}/annotations/{aid}/points")
def put_points(pid: str, aid: int, body: Points):
    """[human select] (process 2) and [human modify] (process 3): annotation_points_n -> _n+1.
    Changing points after a mask exists makes the mask stale until the model runs again."""
    with store.edit(pid) as s:
        a = _annotation(s, aid)
        f = s["video_frames"][a["frame"]]
        pts = [p.model_dump() for p in body.points if 0 <= p.x < f["width"] and 0 <= p.y < f["height"]]
        if pts != a["points"]:
            a["points"] = pts
            if a["rounds"]:
                a["points_version"] += 1
                a["current_round"] = None
                a["confirmed"] = False
        return a


class TypeBody(BaseModel):
    type: str


@app.put("/api/projects/{pid}/annotations/{aid}/type")
def put_type(pid: str, aid: int, body: TypeBody):
    with store.edit(pid) as s:
        if body.type not in s["object_types"]:
            raise HTTPException(400, "unknown object type")
        a = _annotation(s, aid)
        a["type"] = body.type
        return a


@app.post("/api/projects/{pid}/annotations/{aid}/segment")
def segment(pid: str, aid: int):
    """[model_1 extract] annotation_points -> masks (processes 2 and 3)."""
    _annotation(_state(pid), aid)
    job = store.start_job("segment", pid, segment_annotation, pid, aid)
    return {"job": job["id"]}


class RoundBody(BaseModel):
    round: int


@app.post("/api/projects/{pid}/annotations/{aid}/revert")
def revert(pid: str, aid: int, body: RoundBody):
    """Go back to an earlier round of points + mask (process 3 keeps every round)."""
    with store.edit(pid) as s:
        a = _annotation(s, aid)
        if not 1 <= body.round <= len(a["rounds"]):
            raise HTTPException(400, "no such round")
        r = a["rounds"][body.round - 1]
        a["points"] = r["points"]
        a["current_round"] = body.round if r.get("polygon") else None
        a["confirmed"] = False
        return a


class ConfirmBody(BaseModel):
    confirmed: bool


@app.put("/api/projects/{pid}/annotations/{aid}/confirmed")
def confirm(pid: str, aid: int, body: ConfirmBody):
    """[human select] masks_1* -> confirmed_masks_1* (process 4)."""
    with store.edit(pid) as s:
        a = _annotation(s, aid)
        if body.confirmed and not a.get("current_round"):
            raise HTTPException(400, "object has no current mask")
        a["confirmed"] = body.confirmed
        return a


@app.delete("/api/projects/{pid}/annotations/{aid}")
def delete_annotation(pid: str, aid: int):
    with store.edit(pid) as s:
        _annotation(s, aid)
        s["annotations"] = [a for a in s["annotations"] if a["id"] != aid]
    return {"ok": True}


# ---------------------------------------------------------------- process 4
class LocateBody(BaseModel):
    max_frames: int = 8


@app.post("/api/projects/{pid}/locate")
def locate(pid: str, body: LocateBody):
    s = _state(pid)
    if s["reconstruction"]["status"] != "done":
        raise HTTPException(400, "reconstruction not finished")
    if any(j["project"] == pid and j["kind"] == "locate" and j["status"] == "running" for j in store.JOBS.values()):
        raise HTTPException(409, "localisation already running")
    job = store.start_job("locate", pid, process4_locate, pid, max(1, min(30, body.max_frames)))
    return {"job": job["id"]}


# ---------------------------------------------------------------- process 5
@app.get("/api/projects/{pid}/map")
def map_view(pid: str):
    """[tool_4 compose] mesh + bounding_boxes + object_types -> map_view + facility_list."""
    s = _state(pid)
    if not s.get("locate"):
        raise HTTPException(400, "no located facilities yet")
    return compose_map(s["mesh"], s["locate"]["bounding_boxes"], s["object_types"])


# ---------------------------------------------------------------- jobs
@app.get("/api/jobs")
def jobs(project: str | None = None):
    return [j for j in store.JOBS.values() if project is None or j["project"] == project]


@app.get("/api/jobs/{jid}")
def job(jid: str):
    j = store.JOBS.get(jid)
    if not j:
        raise HTTPException(404)
    return j


# ---------------------------------------------------------------- static
app.mount("/vendor/three", StaticFiles(directory=FRONT / "node_modules" / "three"), name="three")
app.mount("/", StaticFiles(directory=FRONT / "public", html=True), name="front")
