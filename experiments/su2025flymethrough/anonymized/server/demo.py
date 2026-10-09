"""Render a synthetic orbiting video of textured boxes on a textured floor.

Used as a ready-made r1 (artifact visual) so the pipeline can be tried without a recording.
"""
from __future__ import annotations

import cv2
import numpy as np

W, H = 640, 480
F = 0.9 * W


def _texture(rng, tint, size=256):
    base = cv2.resize(rng.integers(0, 255, (12, 12), dtype=np.uint8), (size, size),
                      interpolation=cv2.INTER_CUBIC).astype(np.float32)
    fine = rng.integers(0, 255, (64, 64), dtype=np.uint8)
    fine = cv2.resize(fine, (size, size), interpolation=cv2.INTER_NEAREST).astype(np.float32)
    lum = (0.55 * base + 0.45 * fine) / 255.0
    tex = np.zeros((size, size, 3), np.float32)
    for c in range(3):
        tex[..., c] = tint[c] * (0.45 + 0.75 * lum)
    return np.clip(tex, 0, 255).astype(np.uint8)


def _box_faces(cx, cz, sx, sy, sz):
    x0, x1 = cx - sx / 2, cx + sx / 2
    z0, z1 = cz - sz / 2, cz + sz / 2
    y0, y1 = 0.0, sy  # world up is +y here
    v = lambda x, y, z: np.array([x, y, z], float)
    return [
        [v(x0, y0, z0), v(x1, y0, z0), v(x1, y1, z0), v(x0, y1, z0)],
        [v(x1, y0, z1), v(x0, y0, z1), v(x0, y1, z1), v(x1, y1, z1)],
        [v(x0, y0, z1), v(x0, y0, z0), v(x0, y1, z0), v(x0, y1, z1)],
        [v(x1, y0, z0), v(x1, y0, z1), v(x1, y1, z1), v(x1, y1, z0)],
        [v(x0, y1, z0), v(x1, y1, z0), v(x1, y1, z1), v(x0, y1, z1)],
    ]


def _look_at(eye, target):
    fwd = target - eye
    fwd /= np.linalg.norm(fwd)
    up = np.array([0, 1.0, 0])
    right = np.cross(fwd, up)
    right /= np.linalg.norm(right)
    down = np.cross(fwd, right)
    R = np.stack([right, down, fwd])  # camera axes: x right, y down, z forward
    return R, -R @ eye


def render_demo(path: str, n_frames: int = 48, seed: int = 3) -> str:
    rng = np.random.default_rng(seed)
    faces = []
    floor = [np.array(p, float) for p in ([-4, 0, -4], [4, 0, -4], [4, 0, 4], [-4, 0, 4])]
    faces.append((floor, _texture(rng, (170, 170, 160)), None))
    for (cx, cz, sx, sy, sz, tint) in [
        (-1.3, -0.6, 1.0, 1.0, 1.0, (60, 60, 220)),    # red box (BGR)
        (1.2, -0.9, 0.8, 1.6, 0.8, (220, 120, 40)),    # blue tall box
        (0.2, 1.3, 1.4, 0.6, 0.9, (40, 200, 230)),     # yellow flat box
    ]:
        tex = _texture(rng, tint)
        centre = np.array([cx, sy / 2, cz])
        for f in _box_faces(cx, cz, sx, sy, sz):
            faces.append((f, tex, centre))
    K = np.array([[F, 0, W / 2], [0, F, H / 2], [0, 0, 1]])
    writer = cv2.VideoWriter(path, cv2.VideoWriter_fourcc(*"mp4v"), 12, (W, H))
    for i in range(n_frames):
        a = -0.9 + 1.6 * i / (n_frames - 1)
        eye = np.array([7.0 * np.sin(a), 3.6, 7.0 * np.cos(a)])
        R, t = _look_at(eye, np.array([0, 0.4, 0]))
        img = np.full((H, W, 3), (235, 225, 215), np.uint8)
        drawn = []
        for pts, tex, centre in faces:
            cam = (R @ np.stack(pts).T).T + t
            if (cam[:, 2] <= 0.1).any():
                continue
            # back-face culling for box faces (floor is always visible from above)
            if centre is not None and np.dot(np.mean(pts, 0) - centre, eye - np.mean(pts, 0)) <= 0:
                drawn.append(None)
                continue
            uv = (K @ cam.T).T
            uv = uv[:, :2] / uv[:, 2:]
            drawn.append((np.linalg.norm(np.mean(pts, 0) - eye), uv, tex))
        first = drawn[0]
        rest = sorted([d for d in drawn[1:] if d], key=lambda d: -d[0])
        for d in ([first] if first else []) + rest:
            _, uv, tex = d
            s = tex.shape[0] - 1
            Hm = cv2.getPerspectiveTransform(np.float32([[0, 0], [s, 0], [s, s], [0, s]]),
                                             np.float32(uv))
            warped = cv2.warpPerspective(tex, Hm, (W, H))
            mask = np.zeros((H, W), np.uint8)
            cv2.fillConvexPoly(mask, np.int32(np.round(uv)), 255)
            img[mask > 0] = warped[mask > 0]
        writer.write(img)
    writer.release()
    return path


if __name__ == "__main__":
    import sys
    print(render_demo(sys.argv[1] if len(sys.argv) > 1 else "/tmp/demo.mp4"))
