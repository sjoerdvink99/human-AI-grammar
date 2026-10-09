"""Render a synthetic indoor "drone flight" video for testing the pipeline.

A textured room (8 x 6 x 3 m) with a few facility-like objects is ray-cast
along a smooth camera path and encoded with the ffmpeg bundled by imageio-ffmpeg.

    .venv/bin/python scripts/make_test_video.py samples/test_flight.mp4
"""
import subprocess
import sys

import imageio_ffmpeg
import numpy as np

W, H, FPS, SECONDS = 640, 360, 12, 30
FOCAL = 0.9 * W

# axis-aligned boxes: (min, max, base colour, name)
OBJECTS = [
    (np.array([7.6, 2.0, 0.0]), np.array([8.0, 2.4, 1.0]), np.array([0.85, 0.1, 0.1]), "extinguisher"),
    (np.array([3.0, 5.9, 2.2]), np.array([4.0, 6.0, 2.6]), np.array([0.1, 0.75, 0.2]), "exit sign"),
    (np.array([1.0, 0.0, 0.0]), np.array([2.0, 0.6, 1.1]), np.array([0.15, 0.3, 0.85]), "cabinet"),
    (np.array([5.0, 3.0, 0.0]), np.array([6.2, 3.8, 0.75]), np.array([0.6, 0.4, 0.2]), "table"),
]
ROOM_MIN, ROOM_MAX = np.array([0.0, 0.0, 0.0]), np.array([8.0, 6.0, 3.0])

rng = np.random.default_rng(7)
FREQS = rng.uniform(1.5, 9.0, size=(24, 3)) * rng.choice([-1, 1], size=(24, 3))
PHASES = rng.uniform(0, 2 * np.pi, size=24)


def texture(p):
    """Deterministic, feature-rich procedural texture from world positions (N,3)."""
    v = np.zeros(len(p))
    for f, ph in zip(FREQS, PHASES):
        v += np.sin(p @ f + ph)
    v = v / np.sqrt(len(FREQS))
    cells = np.floor(p * 4.0).astype(np.int64)
    h = (cells[:, 0] * 73856093) ^ (cells[:, 1] * 19349663) ^ (cells[:, 2] * 83492791)
    speck = ((h % 1000) / 1000.0) - 0.5
    return 0.5 + 0.18 * v + 0.25 * speck


def intersect_box(o, d, bmin, bmax, inside):
    inv = 1.0 / np.where(np.abs(d) < 1e-9, 1e-9, d)
    t1 = (bmin - o) * inv
    t2 = (bmax - o) * inv
    tmin = np.minimum(t1, t2).max(axis=1)
    tmax = np.maximum(t1, t2).min(axis=1)
    if inside:
        return np.where(tmax > 0, tmax, np.inf)
    hit = (tmax >= np.maximum(tmin, 0)) & (tmin > 1e-4)
    return np.where(hit, tmin, np.inf)


def render(cam_pos, yaw, pitch):
    ys, xs = np.mgrid[0:H, 0:W]
    x = (xs + 0.5 - W / 2) / FOCAL
    y = (ys + 0.5 - H / 2) / FOCAL
    # camera frame: forward = yaw dir, right, down
    fwd = np.array([np.cos(yaw) * np.cos(pitch), np.sin(yaw) * np.cos(pitch), np.sin(pitch)])
    right = np.array([np.sin(yaw), -np.cos(yaw), 0.0])
    down = np.cross(fwd, right)
    d = fwd[None] + x.reshape(-1, 1) * right[None] + y.reshape(-1, 1) * down[None]
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    o = np.broadcast_to(cam_pos, d.shape)
    t = intersect_box(o, d, ROOM_MIN, ROOM_MAX, inside=True)
    col = np.tile(np.array([0.82, 0.8, 0.75]), (len(d), 1))
    obj_id = np.full(len(d), -1)
    for i, (bmin, bmax, _, _) in enumerate(OBJECTS):
        ti = intersect_box(o, d, bmin, bmax, inside=False)
        closer = ti < t
        t = np.where(closer, ti, t)
        obj_id = np.where(closer, i, obj_id)
    p = o + d * t[:, None]
    tex = texture(p)
    for i, (_, _, c, _) in enumerate(OBJECTS):
        m = obj_id == i
        col[m] = c
    floor = (obj_id < 0) & (p[:, 2] < 1e-3 + 0.0001)
    col[floor] = np.array([0.55, 0.5, 0.45])
    shade = np.clip(tex, 0.05, 1.0)[:, None]
    obj_mask = obj_id >= 0
    shade[obj_mask] = 0.75 + 0.35 * (shade[obj_mask] - 0.5)
    img = np.clip(col * shade * (1.0 / (1.0 + 0.04 * t[:, None])), 0, 1)
    return (img.reshape(H, W, 3) * 255).astype(np.uint8)


def main(out):
    n = FPS * SECONDS
    ff = imageio_ffmpeg.get_ffmpeg_exe()
    proc = subprocess.Popen(
        [ff, "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
         "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", out],
        stdin=subprocess.PIPE, stderr=subprocess.DEVNULL)
    for k in range(n):
        s = k / (n - 1)
        a = 2 * np.pi * s * 0.9
        cam = np.array([4.0 + 2.2 * np.cos(a), 3.0 + 1.6 * np.sin(a), 1.4 + 0.2 * np.sin(3 * a)])
        yaw = a + np.pi * 0.5 + 0.9  # look roughly outward-forward, sweeping the walls
        frame = render(cam, yaw, -0.12)
        proc.stdin.write(frame.tobytes())
    proc.stdin.close()
    proc.wait()
    print("wrote", out)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "samples/test_flight.mp4")
