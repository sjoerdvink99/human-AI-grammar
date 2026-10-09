"""Render a synthetic drone fly-around video of an industrial site.

The scene is a heightfield (ground, storage tanks, warehouses, a solar array, trees) rendered by
ray marching from an orbiting camera. Ground-truth facilities are written next to the video so the
pipeline's bounding boxes can be checked.

    .venv/bin/python scripts/make_demo_video.py  ->  samples/demo_drone.mp4
"""
import json
import sys
from pathlib import Path

import cv2
import numpy as np

RES = 0.25           # metres per heightfield cell
SIZE = 240.0         # metres, scene spans [-120, 120]
N = int(SIZE / RES)
W, H = 640, 360
FOCAL = 0.8 * W
FRAMES = 40
rng = np.random.default_rng(7)


def noise(n, octaves=5, seed=0):
    r = np.random.default_rng(seed)
    out = np.zeros((n, n), np.float32)
    for o in range(octaves):
        s = max(2, n // (2 ** (o + 3)))
        small = r.random((s, s)).astype(np.float32)
        out += cv2.resize(small, (n, n), interpolation=cv2.INTER_CUBIC) / (2 ** o)
    out -= out.min()
    return out / out.max()


def world_to_idx(x, y):
    return ((y + SIZE / 2) / RES).astype(int), ((x + SIZE / 2) / RES).astype(int)


def build_scene():
    hf = np.zeros((N, N), np.float32)
    n1, n2, n3 = noise(N, seed=1), noise(N, seed=2), noise(N, 7, seed=3)
    fine = rng.random((N, N)).astype(np.float32)
    col = np.zeros((N, N, 3), np.float32)
    # ground: mixed grass / dirt with fine speckle (texture for feature matching)
    grass = np.array([70, 125, 80], np.float32)  # BGR
    dirt = np.array([95, 130, 150], np.float32)
    m = (n1 > 0.5)[..., None]
    col[:] = np.where(m, dirt, grass) * (0.65 + 0.35 * n3[..., None]) * (0.8 + 0.4 * fine[..., None])
    hf += 1.5 * n2  # gentle terrain
    ys, xs = np.mgrid[0:N, 0:N]
    X = xs * RES - SIZE / 2
    Y = ys * RES - SIZE / 2
    # roads
    road = (np.abs(Y - 5) < 4) | (np.abs(X + 20) < 4)
    col[road] = np.array([110, 110, 112], np.float32) * (0.85 + 0.3 * fine[road, None])
    dash = (np.abs(Y - 5) < 0.3) & ((X % 8) < 4)
    col[dash] = (230, 230, 230)
    base = hf.copy()
    gt = []

    def ground_at(x, y):
        i, j = world_to_idx(np.array(x), np.array(y))
        return float(base[i, j])

    # storage tanks
    for (cx, cy, r, h) in [(30, 40, 8, 12), (55, 40, 8, 12), (42, 65, 6, 10)]:
        d = np.hypot(X - cx, Y - cy)
        inside = d < r
        g = ground_at(cx, cy)
        hf[inside] = g + h
        c = np.array([215, 215, 210], np.float32)
        ring = (np.abs(d - r * 0.6) < 0.3) | (np.abs(d - r * 0.3) < 0.3)
        col[inside] = c * (0.85 + 0.2 * fine[inside, None])
        col[inside & ring] = (150, 150, 150)
        gt.append({"type": "storage tank", "center": [cx, cy, g + h / 2], "size": [2 * r, 2 * r, h], "yaw": 0})
    # warehouses
    for (cx, cy, sx, sy, h, roof) in [(-60, 40, 32, 18, 8, (120, 90, 60)), (-55, -40, 26, 16, 7, (60, 80, 150))]:
        inside = (np.abs(X - cx) < sx / 2) & (np.abs(Y - cy) < sy / 2)
        g = ground_at(cx, cy)
        hf[inside] = g + h
        stripes = ((X % 2.0) < 1.0)
        col[inside] = np.array(roof, np.float32) * (0.85 + 0.25 * stripes[inside, None]) * (0.9 + 0.2 * fine[inside, None])
        gt.append({"type": "warehouse", "center": [cx, cy, g + h / 2], "size": [sx, sy, h], "yaw": 0})
    # solar array: rows of panels
    sx0, sy0, sw, sh = 40, -50, 40, 28
    g = ground_at(sx0, sy0)
    for k in range(6):
        ry = sy0 - sh / 2 + 2 + k * 4.6
        inside = (np.abs(X - sx0) < sw / 2) & (Y > ry) & (Y < ry + 2.8)
        hf[inside] = g + 1.6
        cells = ((X % 1.6) < 0.1) | (((Y - ry) % 1.0) < 0.08)
        col[inside] = (110, 45, 25)
        col[inside & cells] = (180, 170, 160)
    gt.append({"type": "solar array", "center": [sx0, sy0, g + 0.8], "size": [sw, sh, 1.6], "yaw": 0})
    # trees
    for _ in range(40):
        tx, ty = rng.uniform(-110, 110, 2)
        if any(abs(tx - o["center"][0]) < o["size"][0] / 2 + 6 and abs(ty - o["center"][1]) < o["size"][1] / 2 + 6 for o in gt):
            continue
        r = rng.uniform(2, 4)
        d = np.hypot(X - tx, Y - ty)
        inside = d < r
        hf[inside] = np.maximum(hf[inside], base[inside] + 5 * np.sqrt(1 - (d[inside] / r) ** 2))
        col[inside] = np.array([40, 95, 45], np.float32) * (0.6 + 0.7 * fine[inside, None])
    # lighting baked in as Lambert shading from height gradient
    gy, gx = np.gradient(hf, RES)
    nrm = np.dstack([-gx, -gy, np.ones_like(hf)])
    nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
    light = np.array([0.4, 0.3, 0.86]); light /= np.linalg.norm(light)
    shade = np.clip(nrm @ light, 0.25, 1.0)
    wall = np.hypot(gx, gy) > 2
    return hf, np.clip(col, 0, 255), shade, wall, gt


def render(hf, col, shade, wall, cam_pos, target):
    fwd = target - cam_pos; fwd /= np.linalg.norm(fwd)
    right = np.cross(fwd, [0, 0, 1.0]); right /= np.linalg.norm(right)
    up = np.cross(right, fwd)
    u, v = np.meshgrid(np.arange(W) + 0.5, np.arange(H) + 0.5)
    dirs = (fwd[None, None] * FOCAL + right[None, None] * (u - W / 2)[..., None] - up[None, None] * (v - H / 2)[..., None])
    dirs = dirs.reshape(-1, 3)
    dirs /= np.linalg.norm(dirs, axis=1, keepdims=True)
    n = dirs.shape[0]
    t = np.full(n, 0.0)
    hit = np.zeros(n, bool)
    t_hit = np.full(n, np.nan)
    step = 0.6
    for _ in range(700):
        alive = ~hit
        if not alive.any():
            break
        p = cam_pos + dirs[alive] * t[alive, None]
        i = np.clip(((p[:, 1] + SIZE / 2) / RES).astype(int), 0, N - 1)
        j = np.clip(((p[:, 0] + SIZE / 2) / RES).astype(int), 0, N - 1)
        below = p[:, 2] <= hf[i, j]
        idx = np.flatnonzero(alive)
        hit[idx[below]] = True
        t_hit[idx[below]] = t[idx[below]]
        t[alive] += step
    lo = np.where(hit, t_hit - step, 0)
    hi = np.where(hit, t_hit, 0)
    for _ in range(6):
        mid = (lo + hi) / 2
        p = cam_pos + dirs * mid[:, None]
        i = np.clip(((p[:, 1] + SIZE / 2) / RES).astype(int), 0, N - 1)
        j = np.clip(((p[:, 0] + SIZE / 2) / RES).astype(int), 0, N - 1)
        below = p[:, 2] <= hf[i, j]
        hi = np.where(below, mid, hi)
        lo = np.where(below, lo, mid)
    p = cam_pos + dirs * hi[:, None]
    i = np.clip(((p[:, 1] + SIZE / 2) / RES).astype(int), 0, N - 1)
    j = np.clip(((p[:, 0] + SIZE / 2) / RES).astype(int), 0, N - 1)
    c = col[i, j] * shade[i, j, None]
    w = wall[i, j]
    c[w] *= (0.75 + 0.25 * np.sin(p[w, 2] * 4))[:, None]
    sky = np.array([235, 205, 170], np.float32)
    c[~hit] = sky
    return np.clip(c.reshape(H, W, 3), 0, 255).astype(np.uint8)


def main(out="samples/demo_drone.mp4"):
    hf, col, shade, wall, gt = build_scene()
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    vw = cv2.VideoWriter(str(out), cv2.VideoWriter_fourcc(*"mp4v"), 8, (W, H))
    poses = []
    for k in range(FRAMES):
        a = np.deg2rad(-150 + 120 * k / (FRAMES - 1))
        cam = np.array([95 * np.cos(a), 95 * np.sin(a), 60.0])
        target = np.array([0.0, 0.0, 0.0])
        img = render(hf, col, shade, wall, cam, target)
        vw.write(img)
        poses.append(cam.tolist())
        print(f"frame {k + 1}/{FRAMES}", file=sys.stderr)
    vw.release()
    (out.parent / "demo_ground_truth.json").write_text(json.dumps(
        {"focal_px": FOCAL, "width": W, "height": H, "altitude_m": 60, "facilities": gt, "camera_positions": poses}, indent=1))
    print(out)


if __name__ == "__main__":
    main(*sys.argv[1:])
