"""Process 1 tools: tool_1 (frame extraction) and tool_2 (photogrammetry)."""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path
from typing import Callable

import imageio_ffmpeg
import numpy as np
from scipy.spatial import Delaunay

FPS = 2  # sampling rate given by the design

Progress = Callable[[str, float], None]


# ---------------------------------------------------------------- tool_1 extract

def extract_frames(video: Path, frames_dir: Path, max_width: int = 1280) -> list[dict]:
    """[tool_1 extract]: drone_video -> video_frames (JPEG at 2 FPS)."""
    shutil.rmtree(frames_dir, ignore_errors=True)
    frames_dir.mkdir(parents=True)
    ff = imageio_ffmpeg.get_ffmpeg_exe()
    vf = f"fps={FPS},scale='min({max_width},iw)':-2"
    subprocess.run(
        [ff, "-loglevel", "error", "-y", "-i", str(video), "-vf", vf, "-q:v", "2",
         str(frames_dir / "frame_%05d.jpg")],
        check=True, capture_output=True,
    )
    files = sorted(frames_dir.glob("frame_*.jpg"))
    if len(files) < 3:
        raise RuntimeError(f"only {len(files)} frames extracted; is the video long enough?")
    out = []
    for i, f in enumerate(files):
        target = frames_dir / f"{i:05d}.jpg"
        f.rename(target)
        out.append({"index": i, "file": target.name, "time": round(i / FPS, 2)})
    return out


# ---------------------------------------------------------------- tool_2 execute

def run_photogrammetry(frames_dir: Path, work: Path, progress: Progress) -> dict:
    """[tool_2 execute]: video_frames -> camera_poses + mesh (+ sparse points used later)."""
    import pycolmap

    shutil.rmtree(work, ignore_errors=True)
    (work / "sparse").mkdir(parents=True)
    db = work / "database.db"

    progress("extracting SIFT features", 0.1)
    eo = pycolmap.FeatureExtractionOptions()
    eo.sift.peak_threshold = 0.002
    eo.max_image_size = 1600
    pycolmap.extract_features(db, frames_dir, camera_mode=pycolmap.CameraMode.SINGLE, extraction_options=eo)

    n = len(list(frames_dir.glob("*.jpg")))
    progress("matching features", 0.3)
    if n <= 150:
        pycolmap.match_exhaustive(db)
    else:
        so = pycolmap.SequentialPairingOptions()
        so.overlap = 20
        so.loop_detection = False
        pycolmap.match_sequential(db, pairing_options=so)

    progress("incremental mapping (structure from motion)", 0.5)
    po = pycolmap.IncrementalPipelineOptions()
    po.mapper.abs_pose_min_num_inliers = 15
    po.mapper.abs_pose_min_inlier_ratio = 0.15
    po.mapper.init_min_tri_angle = 8
    recs = pycolmap.incremental_mapping(db, frames_dir, work / "sparse", options=po)
    if not recs:
        raise RuntimeError("photogrammetry could not register the frames (too little texture or motion?)")
    rec = max(recs.values(), key=lambda r: r.num_reg_images())

    progress("aligning and meshing", 0.85)
    return _export(rec, n)


def _export(rec, n_frames: int) -> dict:
    # gather raw poses
    raw = {}
    for im in rec.images.values():
        if not im.has_pose:
            continue
        idx = int(Path(im.name).stem)
        cfw = im.cam_from_world()
        cam = rec.cameras[im.camera_id]
        K = cam.calibration_matrix()
        raw[idx] = {
            "R": np.asarray(cfw.rotation.matrix()), "t": np.asarray(cfw.translation),
            "f": float(K[0, 0]), "cx": float(K[0, 2]), "cy": float(K[1, 2]),
            "w": int(cam.width), "h": int(cam.height), "image": im,
        }
    # gravity alignment: average camera "up" (image -y) becomes world +Y; centre on cameras
    ups = np.array([-(p["R"].T @ np.array([0, 1.0, 0])) for p in raw.values()])
    up = ups.mean(0)
    up /= np.linalg.norm(up)
    A = _rot_to(up, np.array([0, 1.0, 0]))
    centers_raw = np.array([-(p["R"].T @ p["t"]) for p in raw.values()])
    c0 = centers_raw.mean(0)

    pid_list = list(rec.points3D.keys())
    pid_index = {pid: i for i, pid in enumerate(pid_list)}
    xyz = np.array([rec.points3D[pid].xyz for pid in pid_list]) if pid_list else np.zeros((0, 3))
    rgb = np.array([rec.points3D[pid].color for pid in pid_list]) if pid_list else np.zeros((0, 3))
    xyz_a = (xyz - c0) @ A.T

    poses, obs = {}, {}
    for idx, p in raw.items():
        R = p["R"] @ A.T
        t = p["R"] @ c0 + p["t"]
        C = -(R.T @ t)
        poses[idx] = {
            "R": R.tolist(), "t": t.tolist(), "center": C.tolist(),
            "f": p["f"], "cx": p["cx"], "cy": p["cy"], "w": p["w"], "h": p["h"],
        }
        uv, ids = [], []
        for p2 in p["image"].points2D:
            if p2.has_point3D():
                uv.append([float(p2.xy[0]), float(p2.xy[1])])
                ids.append(pid_index[p2.point3D_id])
        obs[idx] = (np.asarray(uv), np.asarray(ids, int))

    verts, faces = _mesh_from_views(xyz_a, poses, obs)
    colors = rgb[verts] / 255.0 if len(verts) else np.zeros((0, 3))
    return {
        "camera_poses": {str(k): v for k, v in sorted(poses.items())},
        "registered": len(poses),
        "total_frames": n_frames,
        "points": xyz_a,
        "point_colors": rgb,
        "observations": obs,
        "mesh": {"vertices": xyz_a[verts], "faces": faces, "colors": colors},
    }


def _rot_to(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """Rotation matrix taking unit vector a to unit vector b."""
    v = np.cross(a, b)
    c = float(np.dot(a, b))
    if np.linalg.norm(v) < 1e-9:
        return np.eye(3) if c > 0 else np.diag([1.0, -1.0, -1.0])
    vx = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + vx + vx @ vx * (1 / (1 + c))


def _mesh_from_views(xyz: np.ndarray, poses: dict, obs: dict):
    """2.5D meshing: Delaunay-triangulate each view's observed points in image space and keep
    triangles that are small in the image and have consistent depth. Union over views."""
    tris = set()
    for idx, (uv, ids) in obs.items():
        if len(ids) < 4:
            continue
        p = poses[idx]
        R, t = np.asarray(p["R"]), np.asarray(p["t"])
        z = (xyz[ids] @ R.T + t)[:, 2]
        keep = z > 1e-3
        uv, ids, z = uv[keep], ids[keep], z[keep]
        if len(ids) < 4:
            continue
        try:
            tri = Delaunay(uv)
        except Exception:
            continue
        s = tri.simplices
        e = np.stack([np.linalg.norm(uv[s[:, a]] - uv[s[:, b]], axis=1) for a, b in ((0, 1), (1, 2), (2, 0))], 1)
        zz = z[s]
        ok = (e.max(1) < 0.15 * max(p["w"], p["h"])) & (zz.max(1) / zz.min(1) < 1.25)
        for a, b, c in ids[s[ok]]:
            if a != b and b != c and a != c:
                tris.add(tuple(sorted((int(a), int(b), int(c)))))
    if not tris:
        return np.zeros(0, int), np.zeros((0, 3), int)
    faces_g = np.array(sorted(tris))
    verts, inv = np.unique(faces_g, return_inverse=True)
    return verts, inv.reshape(-1, 3)


def save_reconstruction(result: dict, out_dir: Path) -> None:
    np.savez_compressed(
        out_dir / "geometry.npz",
        points=result["points"],
        point_colors=result["point_colors"],
        mesh_vertices=result["mesh"]["vertices"],
        mesh_faces=result["mesh"]["faces"],
    )
    obs = {k: {"uv": v[0].tolist(), "ids": v[1].tolist()} for k, v in result["observations"].items()}
    (out_dir / "observations.json").write_text(json.dumps(obs))
    m = result["mesh"]
    (out_dir / "mesh.json").write_text(json.dumps({
        "vertices": np.round(m["vertices"], 4).ravel().tolist(),
        "faces": m["faces"].ravel().tolist(),
        "colors": np.round(m["colors"], 3).ravel().tolist(),
        "points": np.round(result["points"], 4).ravel().tolist(),
        "point_colors": np.round(result["point_colors"] / 255.0, 3).ravel().tolist(),
    }))
