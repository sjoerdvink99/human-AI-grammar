"""Tests for the deterministic tool steps (tool_3 and mask helpers). Model steps are not called."""
import numpy as np

from backend.localize import cluster_and_box, depth_scale, raycast_mesh, segmentation_cloud
from backend.masks import mask_to_poly, point_in_poly, poly_area, rasterize


def pose_looking_down_z(w=200, h=100, f=100.0):
    # camera at origin looking along +Z, image x -> +X, image y -> +Y
    return {"R": np.eye(3).tolist(), "t": [0, 0, 0], "center": [0, 0, 0], "f": f, "cx": w / 2, "cy": h / 2, "w": w, "h": h}


def wall_mesh(z=4.0, half=5.0):
    v = np.array([[-half, -half, z], [half, -half, z], [half, half, z], [-half, half, z]], float)
    return v, np.array([[0, 1, 2], [0, 2, 3]])


def test_rasterize_and_back():
    poly = [[0.2, 0.2], [0.6, 0.2], [0.6, 0.7], [0.2, 0.7]]
    m = rasterize(poly, 100, 100)
    assert abs(m.mean() - 0.2) < 0.02
    back = mask_to_poly(m)
    assert abs(poly_area(back) - 0.2) < 0.02
    assert point_in_poly(0.4, 0.4, back) and not point_in_poly(0.9, 0.9, back)


def test_depth_scale_recovers_ratio():
    pose = pose_looking_down_z()
    pts = np.array([[x, y, 2.0] for x in (-1, 0, 1) for y in (-0.5, 0, 0.5)])
    uv = pts[:, :2] / 2.0 * 100 + [100, 50]
    depth = np.full((9, 16), 4.0)  # model says 4 m where SfM says 2 units -> scale 0.5
    s = depth_scale(depth, pose, pts, {"uv": uv.tolist(), "ids": list(range(len(pts)))})
    assert abs(s - 0.5) < 1e-6


def test_raycast_hits_wall_within_depth_window():
    pose = pose_looking_down_z()
    verts, faces = wall_mesh(z=4.0)
    poly = [[0.4, 0.4], [0.6, 0.4], [0.6, 0.6], [0.4, 0.6]]
    rng = np.random.default_rng(0)
    cloud = segmentation_cloud(poly, pose, np.full((9, 16), 3.6), 1.0, rng)  # depth slightly off
    hits = raycast_mesh(cloud, verts, faces)
    assert hits[:, 3].all()
    assert np.allclose(hits[:, 2], 4.0, atol=1e-6)
    # a depth estimate far from the wall: hits rejected, depth points used instead
    cloud2 = segmentation_cloud(poly, pose, np.full((9, 16), 1.0), 1.0, rng)
    hits2 = raycast_mesh(cloud2, verts, faces)
    assert not hits2[:, 3].any()


def test_cluster_and_box_oriented():
    rng = np.random.default_rng(1)
    local = rng.uniform([-1, -0.25, -0.5], [1, 0.25, 0.5], size=(2000, 3))  # 2 x 0.5 x 1 box
    yaw = 0.6
    c, s = np.cos(yaw), np.sin(yaw)
    world = np.stack([local[:, 0] * c - local[:, 2] * s, local[:, 1], local[:, 0] * s + local[:, 2] * c], 1) + [3, 1, -2]
    outliers = rng.uniform(20, 30, size=(10, 3))
    box = cluster_and_box(np.concatenate([world, outliers]))
    assert np.allclose(box["center"], [3, 1, -2], atol=0.1)
    assert np.allclose(sorted(box["size"]), [0.5, 1.0, 2.0], atol=0.12)
    assert abs(np.cos(2 * (box["yaw"] - yaw))) > 0.98
