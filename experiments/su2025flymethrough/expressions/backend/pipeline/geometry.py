"""Shared geometry: camera model and the heightfield mesh (mesh_1)."""
from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np


@dataclass
class Camera:
    K: np.ndarray
    R: np.ndarray
    t: np.ndarray
    width: int
    height: int

    @classmethod
    def from_pose(cls, pose: dict) -> "Camera":
        return cls(np.array(pose["K"], float), np.array(pose["R"], float), np.array(pose["t"], float),
                   pose["width"], pose["height"])

    @property
    def center(self) -> np.ndarray:
        return -self.R.T @ self.t

    def project(self, X: np.ndarray):
        """World points (N,3) -> pixels (N,2), camera depth (N,)."""
        Xc = X @ self.R.T + self.t
        z = Xc[:, 2]
        uv = (Xc @ self.K.T)[:, :2] / np.where(np.abs(z) < 1e-9, 1e-9, z)[:, None]
        return uv, z

    def rays(self, uv: np.ndarray) -> np.ndarray:
        """Pixels (N,2) -> unit world ray directions (N,3)."""
        h = np.c_[uv, np.ones(len(uv))]
        d = (np.linalg.inv(self.K) @ h.T).T  # camera frame, z = 1
        w = d @ self.R  # R^T d
        return w / np.linalg.norm(w, axis=1, keepdims=True), d[:, 2] / np.linalg.norm(d, axis=1)


class Heightfield:
    """2.5D triangle mesh on a regular XY grid; NaN = no surface."""

    def __init__(self, origin, cell, heights):
        self.x0, self.y0 = float(origin[0]), float(origin[1])
        self.cell = float(cell)
        self.h = np.asarray(heights, np.float32)
        self.ny, self.nx = self.h.shape

    @classmethod
    def load(cls, path: Path) -> "Heightfield":
        m = json.loads(Path(path).read_text())
        h = np.array([[np.nan if v is None else v for v in row] for row in m["heights"]], np.float32)
        return cls(m["origin"], m["cell"], h)

    def sample(self, x, y):
        """Bilinear height; NaN outside or where any corner is empty."""
        fx = (np.asarray(x) - self.x0) / self.cell
        fy = (np.asarray(y) - self.y0) / self.cell
        inside = (fx >= 0) & (fy >= 0) & (fx <= self.nx - 1) & (fy <= self.ny - 1)
        ix = np.clip(np.floor(fx).astype(int), 0, self.nx - 2)
        iy = np.clip(np.floor(fy).astype(int), 0, self.ny - 2)
        ax, ay = np.clip(fx - ix, 0, 1), np.clip(fy - iy, 0, 1)
        h = self.h
        v = (h[iy, ix] * (1 - ax) * (1 - ay) + h[iy, ix + 1] * ax * (1 - ay)
             + h[iy + 1, ix] * (1 - ax) * ay + h[iy + 1, ix + 1] * ax * ay)
        return np.where(inside, v, np.nan)

    def intersect(self, origin: np.ndarray, dirs: np.ndarray, t_max: float | None = None) -> np.ndarray:
        """First hit distance along each ray (NaN = miss). Ray marching + bisection."""
        n = len(dirs)
        if t_max is None:
            t_max = 3 * max(self.nx, self.ny) * self.cell + 4 * abs(origin[2])
        step = self.cell * 0.5
        hmax = float(np.nanmax(self.h))
        hmin = float(np.nanmin(self.h))
        dz = dirs[:, 2]
        # start each ray where it descends to the highest surface point
        t = np.where(dz < -1e-6, np.maximum(0.0, (origin[2] - hmax) / np.maximum(-dz, 1e-6) - step), 0.0)
        hit = np.full(n, np.nan)
        alive = np.ones(n, bool)
        while alive.any():
            idx = np.flatnonzero(alive)
            t[idx] += step
            p = origin + dirs[idx] * t[idx, None]
            hz = self.sample(p[:, 0], p[:, 1])
            below = np.nan_to_num(p[:, 2] - hz, nan=1.0) <= 0
            hit[idx[below]] = t[idx[below]]
            done = below | (t[idx] > t_max) | (p[:, 2] < hmin - 1)
            alive[idx[done]] = False
        ok = ~np.isnan(hit)
        lo, hi = hit[ok] - step, hit[ok]
        d = dirs[ok]
        for _ in range(8):
            mid = (lo + hi) / 2
            p = origin + d * mid[:, None]
            hz = self.sample(p[:, 0], p[:, 1])
            below = np.nan_to_num(p[:, 2] - hz, nan=1.0) <= 0
            hi = np.where(below, mid, hi)
            lo = np.where(below, lo, mid)
        hit[ok] = hi
        return hit
