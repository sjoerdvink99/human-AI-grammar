"""FastAPI backend for System X. Run: .venv/bin/uvicorn backend.app:app --port 8000"""
from __future__ import annotations

import json
import shutil
import threading
import traceback
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import store
from .localize import cluster_and_box, depth_scale, raycast_mesh, segmentation_cloud
from .model import ModelError
from .models import estimate_depth, propagate_mask, segment_object
from .reconstruct import extract_frames, run_photogrammetry, save_reconstruction

app = FastAPI(title="System X")

PRESET_TYPES = [
    "door", "elevator", "stairs", "fire extinguisher", "exit sign", "restroom",
    "information desk", "vending machine", "trash bin", "bench", "water fountain", "ramp",
]
PROPAGATE_BATCH = 4
PROPAGATE_MAX = 16


# ---------------------------------------------------------------- jobs

def _set_job(pid: str, **kw):
    def f(s):
        job = s.get("job") or {}
        job.update(kw)
        s["job"] = job
    store.update(pid, f)


def _start(pid: str, kind: str, target):
    s = store.load(pid)
    if s.get("job") and s["job"].get("running"):
        raise HTTPException(409, f"a {s['job']['kind']} job is already running")
    _set_job(pid, kind=kind, running=True, message="starting", progress=0.0, error=None)

    def run():
        try:
            target(pid, lambda m, p: _set_job(pid, message=m, progress=p))
            _set_job(pid, running=False, message="done", progress=1.0)
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            _set_job(pid, running=False, error=str(e), message="failed")

    threading.Thread(target=run, daemon=True).start()


# ---------------------------------------------------------------- process 1

def _reconstruct(pid: str, progress):
    d = store.pdir(pid)
    s = store.load(pid)
    progress("[tool_1 extract] sampling frames at 2 FPS", 0.02)
    frames = extract_frames(d / s["drone_video"], d / "frames")
    store.update(pid, lambda st: st.update(video_frames=frames))
    result = run_photogrammetry(d / "frames", d / "colmap", lambda m, p: progress(f"[tool_2 execute] {m}", p))
    save_reconstruction(result, d)
    shutil.rmtree(d / "colmap" / "sparse", ignore_errors=True)

    def f(st):
        st["camera_poses"] = result["camera_poses"]
        st["reconstruction"] = {
            "registered": result["registered"], "total_frames": result["total_frames"],
            "mesh_faces": int(len(result["mesh"]["faces"])), "points": int(len(result["points"])),
        }
    store.update(pid, f)


@app.post("/api/projects")
def create_project(video: UploadFile = File(...), name: str = Form("")):
    s = store.new_project(name or video.filename or "untitled")
    ext = Path(video.filename or "video.mp4").suffix or ".mp4"
    dest = store.pdir(s["id"]) / f"drone_video{ext}"
    with dest.open("wb") as fh:
        shutil.copyfileobj(video.file, fh)
    store.update(s["id"], lambda st: st.update(drone_video=dest.name))
    _start(s["id"], "reconstruct", _reconstruct)
    return store.load(s["id"])


@app.post("/api/projects/sample")
def create_sample():
    src = store.ROOT / "samples" / "test_flight.mp4"
    if not src.exists():
        raise HTTPException(404, "run scripts/make_test_video.py first")
    s = store.new_project("synthetic test flight")
    shutil.copy(src, store.pdir(s["id"]) / "drone_video.mp4")
    store.update(s["id"], lambda st: st.update(drone_video="drone_video.mp4"))
    _start(s["id"], "reconstruct", _reconstruct)
    return store.load(s["id"])


@app.get("/api/projects")
def list_projects():
    return store.list_projects()


@app.get("/api/projects/{pid}")
def get_project(pid: str):
    try:
        return store.load(pid)
    except FileNotFoundError:
        raise HTTPException(404, "no such project")


@app.get("/api/presets")
def presets():
    return PRESET_TYPES


@app.get("/api/projects/{pid}/video")
def get_video(pid: str):
    s = store.load(pid)
    return FileResponse(store.pdir(pid) / s["drone_video"])


@app.get("/api/projects/{pid}/frames/{name}")
def get_frame(pid: str, name: str):
    p = store.pdir(pid) / "frames" / Path(name).name
    if not p.exists():
        raise HTTPException(404)
    return FileResponse(p, headers={"Cache-Control": "max-age=86400"})


@app.get("/api/projects/{pid}/mesh")
def get_mesh(pid: str):
    p = store.pdir(pid) / "mesh.json"
    if not p.exists():
        raise HTTPException(404, "no mesh yet")
    return Response(p.read_text(), media_type="application/json")


@app.get("/api/projects/{pid}/depth/{idx}")
def get_depth(pid: str, idx: int):
    """depth_maps produced by model_2 in P4 (coarse grid, metres)."""
    p = store.pdir(pid) / "depth" / f"{idx:05d}.json"
    if not p.exists():
        raise HTTPException(404, "no depth for this frame")
    return Response(p.read_text(), media_type="application/json")


# ---------------------------------------------------------------- process 2 + 3

class FramesBody(BaseModel):
    frames: list[int]


@app.put("/api/projects/{pid}/selected_frames")
def put_selected(pid: str, body: FramesBody):
    """[human select] P2: choose frames to annotate."""
    n = len(store.load(pid)["video_frames"])
    frames = sorted({f for f in body.frames if 0 <= f < n})
    return store.update(pid, lambda s: s.update(selected_frames=frames))


class Point(BaseModel):
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    positive: bool = True


class NewAnnotation(BaseModel):
    frame: int
    object_type: str = Field(min_length=1, max_length=80)
    description: str = ""
    points: list[Point]


def _frame_path(pid: str, s: dict, idx: int) -> Path:
    return store.pdir(pid) / "frames" / s["video_frames"][idx]["file"]


@app.post("/api/projects/{pid}/annotations")
def create_annotation(pid: str, body: NewAnnotation):
    """[human specify] + [human select] + [model_1 extract] (P2)."""
    s = store.load(pid)
    if body.frame not in s["selected_frames"]:
        raise HTTPException(400, "annotate only selected frames")
    pts = [p.model_dump() for p in body.points]
    try:
        seg = segment_object(_frame_path(pid, s, body.frame), pts, store.pdir(pid) / "tmp",
                             object_type=body.object_type.strip())
    except ModelError as e:
        raise HTTPException(502, str(e))
    ann = {
        "id": uuid.uuid4().hex[:8],
        "frame": body.frame,
        "object_type": body.object_type.strip(),
        "description": body.description.strip(),
        "points_history": [pts],
        "masks_history": [seg["polygon"]],
        "mask": seg["polygon"],
        "object_seen": seg["object_seen"],
        "confirmed": False,
        "propagated": [],
    }
    store.update(pid, lambda st: st["annotations"].append(ann))
    return ann


class RefineBody(BaseModel):
    points: list[Point]


def _ann(s: dict, aid: str) -> dict:
    for a in s["annotations"]:
        if a["id"] == aid:
            return a
    raise HTTPException(404, "no such annotation")


@app.post("/api/projects/{pid}/annotations/{aid}/refine")
def refine_annotation(pid: str, aid: str, body: RefineBody):
    """[human modify] -> [model_1 extract] (P3 loop). Earlier rounds are kept for revert."""
    s = store.load(pid)
    a = _ann(s, aid)
    pts = [p.model_dump() for p in body.points]
    try:
        seg = segment_object(_frame_path(pid, s, a["frame"]), pts, store.pdir(pid) / "tmp")
    except ModelError as e:
        raise HTTPException(502, str(e))

    def f(st):
        b = _ann(st, aid)
        b["points_history"].append(pts)
        b["masks_history"].append(seg["polygon"])
        b["mask"] = seg["polygon"]
        b["confirmed"] = False
        b["propagated"] = []
    return _ann(store.update(pid, f), aid)


class PatchBody(BaseModel):
    object_type: str | None = None
    description: str | None = None
    confirmed: bool | None = None
    revert_to: int | None = None


@app.patch("/api/projects/{pid}/annotations/{aid}")
def patch_annotation(pid: str, aid: str, body: PatchBody):
    """Edit type/description, confirm (P4 [human select]) or revert to an earlier round."""
    def f(st):
        a = _ann(st, aid)
        if body.object_type is not None and body.object_type.strip():
            a["object_type"] = body.object_type.strip()
        if body.description is not None:
            a["description"] = body.description.strip()
        if body.revert_to is not None:
            k = body.revert_to
            if not 0 <= k < len(a["masks_history"]):
                raise HTTPException(400, "bad round")
            a["points_history"].append(a["points_history"][k])
            a["masks_history"].append(a["masks_history"][k])
            a["mask"] = a["masks_history"][k]
            a["confirmed"] = False
            a["propagated"] = []
        if body.confirmed is not None:
            a["confirmed"] = body.confirmed
    return _ann(store.update(pid, f), aid)


@app.delete("/api/projects/{pid}/annotations/{aid}")
def delete_annotation(pid: str, aid: str):
    def f(st):
        st["annotations"] = [a for a in st["annotations"] if a["id"] != aid]
        st["bounding_boxes"] = [b for b in st["bounding_boxes"] if b["annotation_id"] != aid]
    store.update(pid, f)
    return {"ok": True}


# ---------------------------------------------------------------- process 4

def _depth_for(pid: str, s: dict, idx: int) -> np.ndarray:
    p = store.pdir(pid) / "depth" / f"{idx:05d}.json"
    if p.exists():
        return np.asarray(json.loads(p.read_text()))
    grid = estimate_depth(_frame_path(pid, s, idx))
    p.parent.mkdir(exist_ok=True)
    p.write_text(json.dumps(grid.tolist()))
    return grid


def _propagate(pid: str, s: dict, a: dict, progress) -> list[dict]:
    """[model_1 extract] P4: consecutive frames, batch by batch, until the object leaves view."""
    n = len(s["video_frames"])
    src, poly = a["frame"], a["mask"]
    out: list[dict] = []
    nxt = src + 1
    while nxt < n and len(out) < PROPAGATE_MAX:
        batch = [(i, _frame_path(pid, s, i)) for i in range(nxt, min(n, nxt + PROPAGATE_BATCH))]
        progress(f"[model_1 extract] propagating '{a['object_type']}' to frames {batch[0][0]}-{batch[-1][0]}")
        res = propagate_mask(_frame_path(pid, s, src), poly, batch, store.pdir(pid) / "tmp", a["object_type"])
        vis = [r for r in res if r["visible"]]
        out += [{"frame": r["frame"], "polygon": r["polygon"]} for r in vis]
        if len(vis) < len(batch):
            break
        src, poly = vis[-1]["frame"], vis[-1]["polygon"]
        nxt = src + 1
    return out


def _localize(pid: str, progress):
    s = store.load(pid)
    confirmed = [a for a in s["annotations"] if a["confirmed"]]
    if not confirmed:
        raise RuntimeError("no confirmed annotations")
    d = store.pdir(pid)
    geo = np.load(d / "geometry.npz")
    points, verts, faces = geo["points"], geo["mesh_vertices"], geo["mesh_faces"]
    obs = json.loads((d / "observations.json").read_text())
    poses = s["camera_poses"]
    total = len(confirmed)
    boxes, scales = [], []

    for k, a in enumerate(confirmed):
        base = k / total

        def prog(m, base=base):
            progress(m, base + 0.05 / total)

        propagated = _propagate(pid, s, a, prog)
        store.update(pid, lambda st, aid=a["id"], pr=propagated: _ann(st, aid).update(propagated=pr))
        views = [(a["frame"], a["mask"])] + [(p["frame"], p["polygon"]) for p in propagated]
        views = [(i, poly) for i, poly in views if str(i) in poses]
        if not views:
            continue
        progress(f"[model_2 translate] estimating depth for {len(views)} frames of '{a['object_type']}'",
                 base + 0.5 / total)
        with ThreadPoolExecutor(4) as ex:
            depths = dict(zip([i for i, _ in views], ex.map(lambda i: _depth_for(pid, s, i), [i for i, _ in views])))
        progress(f"[tool_3] ray casting '{a['object_type']}'", base + 0.85 / total)
        rng = np.random.default_rng(0)
        hits = []
        for i, poly in views:
            pose = poses[str(i)]
            sc = depth_scale(depths[i], pose, points, obs.get(str(i)))
            if sc is None:
                continue
            scales.append(sc)
            cloud = segmentation_cloud(poly, pose, depths[i], sc, rng)       # [tool_3 translate]
            if cloud is None:
                continue
            hits.append(raycast_mesh(cloud, verts, faces))                     # [tool_3 execute]
        if not hits:
            continue
        H = np.concatenate(hits)
        mesh_hits = H[H[:, 3] == 1, :3]
        pts = mesh_hits if len(mesh_hits) >= max(8, 0.2 * len(H)) else H[:, :3]
        box = cluster_and_box(pts)                                             # [tool_3 extract]
        if box is None:
            continue
        box.update({
            "id": a["id"], "annotation_id": a["id"], "object_type": a["object_type"],
            "description": a["description"], "frames_used": [i for i, _ in views],
            "mesh_hit_ratio": float((H[:, 3] == 1).mean()),
        })
        boxes.append(box)
        np.save(d / f"intersections_{a['id']}.npy", pts.astype(np.float32))

    metric = float(1.0 / np.median(scales)) if scales else None

    def f(st):
        keep = {b["annotation_id"]: b for b in st["bounding_boxes"]}
        for b in boxes:
            keep[b["annotation_id"]] = b
        st["bounding_boxes"] = list(keep.values())
        st["metric_scale"] = metric
    store.update(pid, f)


@app.post("/api/projects/{pid}/localize")
def localize(pid: str):
    """Start P4 for all confirmed annotations."""
    s = store.load(pid)
    if not s["camera_poses"]:
        raise HTTPException(400, "reconstruction not finished")
    if not any(a["confirmed"] for a in s["annotations"]):
        raise HTTPException(400, "confirm at least one annotation first")
    _start(pid, "localize", _localize)
    return store.load(pid)


# ---------------------------------------------------------------- static frontend

_dist = store.ROOT / "frontend" / "dist"
if _dist.exists():
    app.mount("/", StaticFiles(directory=_dist, html=True), name="ui")
