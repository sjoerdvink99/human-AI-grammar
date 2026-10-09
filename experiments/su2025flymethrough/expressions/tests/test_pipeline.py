"""Offline tests for the deterministic (tool) steps. Model steps are not called here."""
import json
from pathlib import Path

import numpy as np
import pytest

from backend.pipeline.geometry import Camera, Heightfield
from backend.pipeline.locate import extract_boxes, intersect_with_mesh
from backend.pipeline.segment import validate_mask

ROOT = Path(__file__).resolve().parent.parent


def flat_with_block():
    h = np.zeros((101, 101), np.float32)
    h[40:60, 40:60] = 10.0  # 20 x 20 m block, 10 m tall, cell = 1 m, origin (-50, -50)
    return Heightfield((-50, -50), 1.0, h)


def nadir_camera(z=100.0):
    K = np.array([[500, 0, 320], [0, 500, 240], [0, 0, 1.0]])
    R = np.diag([1.0, -1.0, -1.0])  # looking straight down
    t = -R @ np.array([0, 0, z])
    return Camera(K, R, t, 640, 480)


def test_ray_hits_block_top_and_ground():
    hf, cam = flat_with_block(), nadir_camera()
    dirs, _ = cam.rays(np.array([[320.0, 240.0], [120.0, 100.0]]))
    t = hf.intersect(cam.center, dirs)
    assert t[0] == pytest.approx(90.0, abs=0.2)  # roof at z = 10
    hit = cam.center + dirs[1] * t[1]
    assert hit[2] == pytest.approx(0.0, abs=0.2)


def test_projection_roundtrip():
    cam = nadir_camera()
    X = np.array([[5.0, -3.0, 2.0]])
    uv, z = cam.project(X)
    d, _ = cam.rays(uv)
    back = cam.center + d[0] * np.linalg.norm(X[0] - cam.center)
    assert np.allclose(back, X[0], atol=1e-6)


def test_mask_validation_enforces_points():
    square = [[10, 10], [100, 10], [100, 100], [10, 100]]
    poly, warn = validate_mask(square, [{"x": 50, "y": 50, "positive": True}], 640, 480)
    assert poly is not None and warn == []
    _, warn = validate_mask(square, [{"x": 300, "y": 300, "positive": True}], 640, 480)
    assert any("outside" in w for w in warn)
    _, warn = validate_mask(square, [{"x": 50, "y": 50, "positive": False}], 640, 480)
    assert any("inside" in w for w in warn)
    poly, _ = validate_mask([[0, 0], [1, 1], [2, 0]], [], 640, 480)
    assert poly is None


def test_intersection_and_boxes_recover_block():
    hf, cam = flat_with_block(), nadir_camera()
    us, vs = np.meshgrid(np.linspace(225, 415, 30), np.linspace(145, 335, 30))  # pixels over the block roof
    dirs, _ = cam.rays(np.c_[us.ravel(), vs.ravel()])
    cloud = {"dirs": dirs, "dist": np.full(len(dirs), 90.0)}
    inter = intersect_with_mesh(cloud, cam, hf)
    assert inter["n_agree"] == len(dirs)
    pts = inter["points"]
    boxes = extract_boxes({1: {"type": "tank", "points": pts, "frames": [0]},
                           2: {"type": "tank", "points": pts + [0.5, 0, 0], "frames": [1]}})
    assert len(boxes) == 1 and boxes[0]["object_ids"] == [1, 2]  # same facility merged
    cx, cy, _ = boxes[0]["center"]
    assert abs(cx) < 1.5 and abs(cy) < 1.5


@pytest.mark.skipif(not (ROOT / "samples/demo_drone.mp4").exists(), reason="demo video not generated")
def test_reconstruct_demo(tmp_path):
    from backend.pipeline.frames import extract_frames
    from backend.pipeline.reconstruct import reconstruct
    frames = extract_frames(ROOT / "samples/demo_drone.mp4", tmp_path / "frames", 12)
    r = reconstruct(frames, tmp_path, 0.8, 60.0, lambda *a: None)
    assert sum(p["registered"] for p in r["camera_poses"]) >= 10
    gt = json.loads((ROOT / "samples/demo_ground_truth.json").read_text())
    alt = np.median([p["center"][2] for p in r["camera_poses"] if p["registered"]])
    assert alt == pytest.approx(60.0, rel=0.1)
    assert (tmp_path / "recon/mesh.json").exists() and gt["facilities"]
