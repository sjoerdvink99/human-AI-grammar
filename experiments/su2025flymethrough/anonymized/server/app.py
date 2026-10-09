"""FastAPI backend. Each project is a folder under data/ with a state.json.

Process 1  POST /api/projects, /api/projects/demo  -> tool_1 extract, tool_2 execute (job)
Process 2/3 PUT  /annotations (r5 r6 r7 r9), POST /segment -> model_1 extract (r8)
Process 4  POST /lift -> model_1 propagate, model_2 translate, tool_3 translate/execute/extract (job)
Process 5  runs in the browser (web/viewer.js) from GET /objects and GET /cloud
"""
from __future__ import annotations

import json
import os
import shutil
import threading
import time
import traceback
import uuid
from concurrent.futures import ThreadPoolExecutor, as_completed

import cv2
import numpy as np
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import geometry
import models
import sfm
from demo import render_demo
from llm import ModelError

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
CONCURRENCY = int(os.environ.get("MODEL_CONCURRENCY", "6"))
os.makedirs(DATA, exist_ok=True)

app = FastAPI(title="System X")
_locks: dict[str, threading.Lock] = {}


# ---------------------------------------------------------------- storage
def pdir(pid):
    d = os.path.join(DATA, pid)
    if not os.path.isdir(d):
        raise HTTPException(404, "no such project")
    return d


def lock(pid):
    return _locks.setdefault(pid, threading.Lock())


def load(pid, name="state"):
    p = os.path.join(pdir(pid), f"{name}.json")
    if not os.path.exists(p):
        return None
    with open(p) as f:
        return json.load(f)


def save(pid, obj, name="state"):
    p = os.path.join(pdir(pid), f"{name}.json")
    tmp = p + ".tmp"
    with open(tmp, "w") as f:
        json.dump(obj, f)
    os.replace(tmp, p)


def update(pid, **kw):
    with lock(pid):
        st = load(pid)
        st.update(kw)
        save(pid, st)
        return st


def set_job(pid, name, status, progress=0.0, message="", error=None):
    update(pid, job={"name": name, "status": status, "progress": round(progress, 3),
                     "message": message, "error": error, "t": time.time()})


def new_state(name):
    return {
        "name": name, "created": time.time(), "frames": [], "job": None,
        "n_points": 0, "n_registered": 0, "unregistered": [],
        # process 2/3 (human-owned) state
        "keyframes": [],        # r5
        "labels": [],           # r6  [{name, color}]
        "prompts": {},          # r7  {"frame:label": {pos, neg, box}}
        "key_masks": {},        # r8  {"frame:label": {polygon, confidence, issues, version, history}}
        "seeds": [],            # r9  ["frame:label"]
        # process 4 outputs
        "frame_masks": {},      # r10 {"frame:label": polygon}
        "lift_frames": [],
        "boxes": {},            # r14
    }


# ---------------------------------------------------------------- process 1
def tool_1_extract_frames(video_path, out_dir, max_frames=24, width=640):
    """r1 video -> r2 frames (evenly sampled, resized)."""
    cap = cv2.VideoCapture(video_path)
    frames = []
    while True:
        ok, f = cap.read()
        if not ok:
            break
        frames.append(f)
    cap.release()
    if len(frames) < 3:
        raise RuntimeError("could not read at least 3 frames from the video")
    idx = np.linspace(0, len(frames) - 1, min(max_frames, len(frames))).round().astype(int)
    os.makedirs(out_dir, exist_ok=True)
    names, imgs = [], []
    for k, i in enumerate(idx):
        f = frames[i]
        if f.shape[1] != width:
            f = cv2.resize(f, (width, int(round(f.shape[0] * width / f.shape[1]))), interpolation=cv2.INTER_AREA)
        name = f"{k:03d}.jpg"
        cv2.imwrite(os.path.join(out_dir, name), f, [cv2.IMWRITE_JPEG_QUALITY, 92])
        names.append(name)
        imgs.append(f)
    return names, imgs


def run_process_1(pid, video_path, max_frames):
    try:
        set_job(pid, "reconstruct", "running", 0.05, "extracting frames")
        names, imgs = tool_1_extract_frames(video_path, os.path.join(pdir(pid), "frames"), max_frames)
        update(pid, frames=names)
        set_job(pid, "reconstruct", "running", 0.15, "structure from motion")
        cams, cloud = sfm.tool_2_reconstruct(
            imgs, progress=lambda m, p: set_job(pid, "reconstruct", "running", 0.15 + 0.85 * p, m))
        save(pid, cams, "cameras")   # r3
        save(pid, cloud, "cloud")    # r4
        update(pid, n_points=len(cloud["points"]), n_registered=len(cams["poses"]),
               unregistered=cams["unregistered"])
        set_job(pid, "reconstruct", "done", 1.0,
                f"{len(cams['poses'])}/{len(names)} frames registered, {len(cloud['points'])} points")
    except Exception as e:  # noqa: BLE001
        traceback.print_exc()
        set_job(pid, "reconstruct", "error", 0, "", str(e))


def _create(name):
    pid = uuid.uuid4().hex[:8]
    os.makedirs(os.path.join(DATA, pid))
    save(pid, new_state(name))
    return pid


@app.post("/api/projects")
async def create_project(file: UploadFile = File(...), max_frames: int = 24):
    pid = _create(file.filename or "video")
    vp = os.path.join(pdir(pid), "video" + os.path.splitext(file.filename or ".mp4")[1])
    with open(vp, "wb") as f:
        shutil.copyfileobj(file.file, f)
    threading.Thread(target=run_process_1, args=(pid, vp, max_frames), daemon=True).start()
    return {"id": pid}


@app.post("/api/projects/demo")
def create_demo(max_frames: int = 24):
    pid = _create("demo scene (synthetic)")
    vp = render_demo(os.path.join(pdir(pid), "video.mp4"))
    threading.Thread(target=run_process_1, args=(pid, vp, max_frames), daemon=True).start()
    return {"id": pid}


@app.get("/api/projects")
def list_projects():
    out = []
    for pid in sorted(os.listdir(DATA)):
        st = load(pid) if os.path.isdir(os.path.join(DATA, pid)) else None
        if st:
            out.append({"id": pid, "name": st["name"], "created": st["created"],
                        "n_frames": len(st["frames"]), "n_objects": len(st.get("boxes", {}))})
    return sorted(out, key=lambda p: -p["created"])


@app.get("/api/projects/{pid}")
def get_project(pid: str):
    st = load(pid)
    cams = load(pid, "cameras")
    st["cameras"] = {"width": cams["width"], "height": cams["height"],
                     "registered": sorted(int(k) for k in cams["poses"])} if cams else None
    return st


@app.get("/api/projects/{pid}/frames/{name}")
def get_frame(pid: str, name: str):
    p = os.path.join(pdir(pid), "frames", os.path.basename(name))
    if not os.path.exists(p):
        raise HTTPException(404)
    return FileResponse(p, media_type="image/jpeg")


@app.get("/api/projects/{pid}/cloud")
def get_cloud(pid: str):
    """r4 for the viewer (points + colours only)."""
    c = load(pid, "cloud")
    if not c:
        raise HTTPException(404, "not reconstructed yet")
    return {"points": c["points"], "colors": c["colors"]}


# ---------------------------------------------------------------- process 2 / 3
class Annotations(BaseModel):
    keyframes: list[int] | None = None
    labels: list[dict] | None = None
    prompts: dict | None = None
    seeds: list[str] | None = None


@app.put("/api/projects/{pid}/annotations")
def put_annotations(pid: str, a: Annotations):
    """Persist human-owned state: r5 keyframes, r6 labels, r7 prompts, r9 seeds."""
    kw = {k: v for k, v in a.model_dump().items() if v is not None}
    if "labels" in kw:  # r6: unique, non-empty names
        seen, labs = set(), []
        for l in kw["labels"]:
            n = str(l.get("name", "")).strip()
            if n and n.lower() not in seen and ":" not in n:
                seen.add(n.lower())
                labs.append({"name": n, "color": l.get("color", "#e6194b")})
        kw["labels"] = labs
    return update(pid, **kw)


class SegmentRequest(BaseModel):
    frame: int
    label: str


@app.post("/api/projects/{pid}/segment")
def segment(pid: str, req: SegmentRequest):
    """[model_1 extract]: r5 keyframe + r6 label + r7 prompts -> r8 key mask. Re-running after
    editing prompts is the process-3 loop; earlier versions are kept in `history`."""
    st = load(pid)
    key = f"{req.frame}:{req.label}"
    labels = {l["name"]: l["color"] for l in st["labels"]}
    if req.label not in labels:
        raise HTTPException(400, "unknown label")
    if req.frame not in st["keyframes"]:
        raise HTTPException(400, "frame is not a keyframe")
    prompt = st["prompts"].get(key)
    if not prompt or not (prompt.get("pos") or prompt.get("box")):
        raise HTTPException(400, "add at least one positive point or a box first")
    fp = os.path.join(pdir(pid), "frames", st["frames"][req.frame])
    try:
        res = models.model_1_extract(fp, os.path.join(pdir(pid), "work"), req.label, labels[req.label], prompt)
    except ModelError as e:
        raise HTTPException(502, str(e))
    with lock(pid):
        st = load(pid)
        prev = st["key_masks"].get(key)
        history = (prev.get("history", []) + [{k: prev[k] for k in ("polygon", "prompt", "version")}]) if prev else []
        st["key_masks"][key] = {**res, "prompt": prompt, "version": (prev["version"] + 1) if prev else 1,
                                "history": history[-10:]}
        save(pid, st)
    return st["key_masks"][key]


@app.post("/api/projects/{pid}/key_masks/{key}/revert")
def revert_mask(pid: str, key: str):
    """Return to the previous round of the process-3 loop."""
    with lock(pid):
        st = load(pid)
        km = st["key_masks"].get(key)
        if not km or not km.get("history"):
            raise HTTPException(400, "nothing to revert to")
        prev = km["history"].pop()
        km.update(polygon=prev["polygon"], version=prev["version"], issues=[], confidence=None)
        st["prompts"][key] = prev["prompt"]
        km["prompt"] = prev["prompt"]
        save(pid, st)
        return st


# ---------------------------------------------------------------- process 4
class LiftRequest(BaseModel):
    max_frames: int = 10


def run_process_4(pid, max_frames):
    try:
        st = load(pid)
        cams = load(pid, "cameras")
        cloud = load(pid, "cloud")
        labels = {l["name"]: l["color"] for l in st["labels"]}
        seeds = [k for k in st["seeds"] if k in st["key_masks"] and k.split(":", 1)[1] in labels]  # r9
        if not seeds:
            raise RuntimeError("select at least one key mask as a seed")
        seed_items = [{"frame": int(k.split(":")[0]), "label": k.split(":", 1)[1],
                       "polygon": st["key_masks"][k]["polygon"],
                       "frame_path": os.path.join(pdir(pid), "frames", st["frames"][int(k.split(":")[0])])}
                      for k in seeds]
        registered = sorted(int(k) for k in cams["poses"])
        pick = np.linspace(0, len(registered) - 1, min(max_frames, len(registered))).round().astype(int)
        frames = sorted(set(registered[i] for i in pick) |
                        {s["frame"] for s in seed_items if s["frame"] in registered})
        seeded_labels = sorted({s["label"] for s in seed_items})
        work = os.path.join(pdir(pid), "work")
        total = 2 * len(frames) + 3
        done = [0]

        def tick(msg):
            done[0] += 1
            set_job(pid, "lift", "running", done[0] / total, msg)

        # [model_1 extract]: r9 seeds + r2 frames -> r10 masks on every lifting frame
        set_job(pid, "lift", "running", 0.01, "propagating masks")
        frame_masks = {}

        def propagate(f):
            here = {s["label"]: s["polygon"] for s in seed_items if s["frame"] == f}
            missing = [l for l in seeded_labels if l not in here]
            res = dict(here)  # seed masks are carried forward unchanged
            if missing:
                fp = os.path.join(pdir(pid), "frames", st["frames"][f])
                out = models.model_1_propagate(fp, seed_items, labels, work)
                res.update({l: out.get(l) for l in missing})
            return f, res

        with ThreadPoolExecutor(CONCURRENCY) as ex:
            for fut in as_completed([ex.submit(propagate, f) for f in frames]):
                try:
                    f, res = fut.result()
                    for lab, poly in res.items():
                        if poly:
                            frame_masks[f"{f}:{lab}"] = poly
                except ModelError as e:
                    print("propagation failed:", e)
                tick("propagating masks")
        update(pid, frame_masks=frame_masks, lift_frames=frames)

        # [model_2 translate]: r10 masks + r2 frames -> r11 depth
        depths = {}

        def depth(f):
            masks = {k.split(":", 1)[1]: v for k, v in frame_masks.items() if int(k.split(":")[0]) == f}
            fp = os.path.join(pdir(pid), "frames", st["frames"][f])
            return f, models.model_2_translate(fp, masks, labels, work)

        with_masks = sorted({int(k.split(":")[0]) for k in frame_masks})
        total = len(frames) + len(with_masks) + 3
        with ThreadPoolExecutor(CONCURRENCY) as ex:
            for fut in as_completed([ex.submit(depth, f) for f in with_masks]):
                try:
                    f, grid = fut.result()
                    depths[str(f)] = grid
                except ModelError as e:
                    print("depth failed:", e)
                tick("estimating depth")
        save(pid, depths, "depths")  # r11

        # [tool_3 translate] r10 + r11 + r3 (+ r4 for scale) -> r12
        frame_points = geometry.tool_3_translate(frame_masks, depths, cams, cloud)
        save(pid, frame_points, "frame_points")
        tick("lifting masks to 3D")
        # [tool_3 execute] r12 + r4 -> r13
        object_clouds = geometry.tool_3_execute(frame_points, cloud)
        save(pid, object_clouds, "object_clouds")
        tick("fusing with the scene")
        # [tool_3 extract] r13 -> r14
        boxes = geometry.tool_3_extract(object_clouds)
        update(pid, boxes=boxes)
        set_job(pid, "lift", "done", 1.0, f"{len(boxes)} objects in 3D")
    except Exception as e:  # noqa: BLE001
        traceback.print_exc()
        set_job(pid, "lift", "error", 0, "", str(e))


@app.post("/api/projects/{pid}/lift")
def lift(pid: str, req: LiftRequest):
    st = load(pid)
    if st.get("job") and st["job"]["status"] == "running":
        raise HTTPException(409, "a job is already running")
    if not st["seeds"]:
        raise HTTPException(400, "select at least one key mask as a seed")
    set_job(pid, "lift", "running", 0, "starting")
    threading.Thread(target=run_process_4, args=(pid, max(2, min(req.max_frames, 24))), daemon=True).start()
    return {"ok": True}


@app.get("/api/projects/{pid}/objects")
def get_objects(pid: str):
    """r14 boxes + r13 clouds + r6 labels for process 5."""
    st = load(pid)
    clouds = load(pid, "object_clouds") or {}
    return {"labels": st["labels"], "boxes": st["boxes"],
            "clouds": {k: v["points"] for k, v in clouds.items()}}


app.mount("/", StaticFiles(directory=os.path.join(ROOT, "web"), html=True), name="web")
