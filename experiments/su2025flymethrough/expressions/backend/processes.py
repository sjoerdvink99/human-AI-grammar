"""The design's processes, wired to the pipeline steps. Each function runs as a background job."""
from __future__ import annotations

import json
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

import numpy as np

from . import store
from .pipeline.depth import depth_image, estimate_depth
from .pipeline.frames import extract_frames
from .pipeline.geometry import Camera, Heightfield
from .pipeline.locate import align_depth, extract_boxes, intersect_with_mesh, lift_mask
from .pipeline.reconstruct import reconstruct
from .pipeline.segment import propagate, segment_from_points

MODEL_WORKERS = 4


# ------------------------------------------------------------------ process 1
def process1_reconstruct(progress, pid: str):
    s = store.load(pid)
    d = store.project_dir(pid)
    st = s["settings"]
    with store.edit(pid) as s:
        s["reconstruction"] = {"status": "running"}
    try:
        progress("tool_1 extract", 0.0, "extracting frames")
        frames = extract_frames(d / s["drone_video"]["file"], d / "frames", int(st.get("n_frames", 24)))
        with store.edit(pid) as s:
            s["video_frames"] = frames
        progress("tool_1 extract", 0.02, f"{len(frames)} frames extracted")
        r = reconstruct(frames, d, float(st.get("focal_factor", 0.8)), float(st.get("altitude_m", 60)), progress)
    except Exception as e:
        with store.edit(pid) as s:
            s["reconstruction"] = {"status": "error", "error": str(e)}
        raise
    with store.edit(pid) as s:
        s["camera_poses"] = r["camera_poses"]
        s["mesh"] = r["mesh"]
        s["reconstruction"] = {"status": "done", "n_points": r["n_points"], "unregistered": r["unregistered"],
                               "registered": sum(p["registered"] for p in r["camera_poses"])}
    return {"registered": s["reconstruction"]["registered"], "frames": len(frames)}


# ------------------------------------------------------------- processes 2/3
def segment_annotation(progress, pid: str, aid: int):
    """[model_1 extract]: annotation_points_n -> masks_n. Each call is a new round; rounds are kept."""
    s = store.load(pid)
    a = next(x for x in s["annotations"] if x["id"] == aid)
    if not any(p["positive"] for p in a["points"]):
        raise ValueError("add at least one include point")
    d = store.project_dir(pid)
    frame = s["video_frames"][a["frame"]]
    rnd = len(a["rounds"]) + 1
    progress("model_1 extract", 0.1, f"segmenting object #{aid} ({a['type']}), round {rnd}")
    res = segment_from_points(d / frame["file"], a["points"], a["type"], d / "prompts", f"seg_{aid}_r{rnd}")
    with store.edit(pid) as s:
        a = next(x for x in s["annotations"] if x["id"] == aid)
        a["rounds"].append({"round": rnd, "points_version": a["points_version"], "points": a["points"],
                            "created": time.time(), **res})
        a["current_round"] = rnd if res["polygon"] else a.get("current_round")
        a["confirmed"] = False
    return res


# ------------------------------------------------------------------ process 4
def process4_locate(progress, pid: str, max_frames: int):
    s = store.load(pid)
    d = store.project_dir(pid)
    out_dir = d / "locate"
    out_dir.mkdir(exist_ok=True)
    poses = {p["index"]: p for p in s["camera_poses"]}
    frames = s["video_frames"]

    # [human select] confirmed_masks_1
    confirmed = []
    for a in s["annotations"]:
        if a.get("confirmed") and a.get("current_round"):
            r = a["rounds"][a["current_round"] - 1]
            if r.get("polygon"):
                confirmed.append({"id": a["id"], "type": a["type"], "frame": a["frame"], "polygon": r["polygon"]})
    if not confirmed:
        raise ValueError("confirm at least one mask first")
    ref_frames = sorted({c["frame"] for c in confirmed})
    references = [{"frame": f, "frame_path": d / frames[f]["file"],
                   "objects": [c for c in confirmed if c["frame"] == f]} for f in ref_frames]

    # propagated masks start with the confirmed ones in their own frames
    prop: dict[int, dict[int, list]] = {f: {} for f in range(len(frames))}
    for c in confirmed:
        prop[c["frame"]][c["id"]] = c["polygon"]
    candidates = [f["index"] for f in frames if poses[f["index"]]["registered"] and f["index"] not in ref_frames]
    if len(candidates) > max_frames:
        candidates = [candidates[round(i * (len(candidates) - 1) / max(1, max_frames - 1))] for i in range(max_frames)]
    errors = []

    # [model_1 extract]~ propagation
    progress("model_1 extract", 0.02, f"propagating {len(confirmed)} masks to {len(candidates)} frames")
    done = 0
    with ThreadPoolExecutor(MODEL_WORKERS) as ex:
        futs = {ex.submit(propagate, references, d / frames[f]["file"], d / "prompts", f"prop_f{f}"): f for f in candidates}
        for fut in as_completed(futs):
            f = futs[fut]
            done += 1
            try:
                r = fut.result()
                for oid, m in r["masks"].items():
                    prop[f][oid] = m["polygon"]
                msg = f"frame {f}: {len(r['masks'])} objects found"
            except Exception as e:  # keep going; report per frame
                errors.append(f"propagation frame {f}: {e}")
                msg = f"frame {f}: failed ({e})"
            progress("model_1 extract", 0.02 + 0.38 * done / max(1, len(candidates)), msg)
    mask_frames = [f for f in sorted(prop) if prop[f] and poses[f]["registered"]]

    # [model_2 translate]~ depth maps
    depth = {}
    done = 0
    progress("model_2 translate", 0.4, f"estimating depth for {len(mask_frames)} frames")
    with ThreadPoolExecutor(MODEL_WORKERS) as ex:
        futs = {ex.submit(estimate_depth, d / frames[f]["file"], d / "prompts", f"depth_f{f}"): f for f in mask_frames}
        for fut in as_completed(futs):
            f = futs[fut]
            done += 1
            try:
                depth[f] = fut.result()
                depth_image(depth[f]["grid"], frames[f]["width"], frames[f]["height"], out_dir / f"depth_{f:03d}.png")
                msg = f"frame {f}: {depth[f]['rows']}x{depth[f]['cols']} depth grid"
            except Exception as e:
                errors.append(f"depth frame {f}: {e}")
                msg = f"frame {f}: failed ({e})"
            progress("model_2 translate", 0.4 + 0.4 * done / max(1, len(mask_frames)), msg)

    # tool_3: translate -> execute -> extract
    hf = Heightfield.load(d / s["mesh"]["file"])
    rng = np.random.default_rng(0)
    per_object: dict[int, dict] = {}
    types = {c["id"]: c["type"] for c in confirmed}
    clouds_viz, inter_viz, frame_out, stats = [], [], [], []
    usable = [f for f in mask_frames if f in depth]
    for k, f in enumerate(usable):
        cam = Camera.from_pose(poses[f])
        al = align_depth(depth[f]["grid"], cam, hf)
        frame_out.append({"index": f, "masks": {str(o): p for o, p in prop[f].items()},
                          "depth_png": f"locate/depth_{f:03d}.png", "depth_grid": depth[f]["grid"], "alignment": al,
                          "reference": f in ref_frames})
        for oid, poly in prop[f].items():
            cloud = lift_mask(poly, depth[f]["grid"], al, cam, rng)                  # tool_3 translate
            inter = intersect_with_mesh(cloud, cam, hf)                              # tool_3 execute
            o = per_object.setdefault(oid, {"type": types[oid], "points": np.zeros((0, 3)), "frames": []})
            o["points"] = np.vstack([o["points"], inter["points"]])
            o["frames"].append(f)
            sub = rng.permutation(len(cloud["points"]))[:300]
            clouds_viz.append({"object_id": oid, "frame": f, "xyz": np.round(cloud["points"][sub], 2).ravel().tolist()})
            sub = rng.permutation(len(inter["points"]))[:300]
            inter_viz.append({"object_id": oid, "frame": f, "xyz": np.round(inter["points"][sub], 2).ravel().tolist()})
            stats.append({"object_id": oid, "frame": f, **{k2: v for k2, v in inter.items() if k2 != "points"}})
        progress("tool_3", 0.8 + 0.15 * (k + 1) / max(1, len(usable)), f"frame {f}: lifted {len(prop[f])} masks")
    progress("tool_3 extract", 0.96, "fitting bounding boxes")
    boxes = extract_boxes(per_object)                                                # tool_3 extract
    (out_dir / "segmentation_clouds.json").write_text(json.dumps(clouds_viz))
    (out_dir / "intersection_points.json").write_text(json.dumps(inter_viz))
    result = {"created": time.time(), "confirmed": [c["id"] for c in confirmed], "reference_frames": ref_frames,
              "frames": frame_out, "bounding_boxes": boxes, "stats": stats, "errors": errors,
              "clouds_file": "locate/segmentation_clouds.json", "intersections_file": "locate/intersection_points.json"}
    with store.edit(pid) as s:
        s["locate"] = result
    progress("done", 1.0, f"{len(boxes)} facilities located")
    return {"facilities": len(boxes), "errors": errors}
