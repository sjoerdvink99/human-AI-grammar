"""Compare located facilities of a demo project with the synthetic ground truth.

    .venv/bin/python scripts/eval_demo.py <project id>

The reconstruction frame is aligned to the ground-truth frame with a similarity transform fitted on
camera centres (Umeyama), then each bounding box is matched to the nearest ground-truth facility.
"""
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent


def umeyama(src, dst):
    ms, md = src.mean(0), dst.mean(0)
    a, b = src - ms, dst - md
    U, S, Vt = np.linalg.svd(b.T @ a / len(src))
    D = np.eye(3)
    if np.linalg.det(U @ Vt) < 0:
        D[2, 2] = -1
    R = U @ D @ Vt
    s = np.trace(np.diag(S) @ D) / (a ** 2).sum(1).mean()
    return s, R, md - s * R @ ms


def main(pid):
    st = json.loads((ROOT / "data/projects" / pid / "state.json").read_text())
    gt = json.loads((ROOT / "samples/demo_ground_truth.json").read_text())
    cams = gt["camera_positions"]
    src, dst = [], []
    for f, p in zip(st["video_frames"], st["camera_poses"]):
        if p["registered"]:
            src.append(p["center"])
            dst.append(cams[f["source_frame"]])
    s, R, t = umeyama(np.array(src), np.array(dst))
    err = np.linalg.norm((s * (R @ np.array(src).T)).T + t - np.array(dst), axis=1)
    print(f"camera alignment: scale {s:.3f} (1.0 = metric scale from altitude was exact), residual {err.mean():.2f} m")
    G = gt["facilities"]
    for b in st["locate"]["bounding_boxes"]:
        c = s * R @ np.array(b["center"]) + t
        d = [np.linalg.norm(c[:2] - np.array(g["center"][:2])) for g in G]
        g = G[int(np.argmin(d))]
        size = np.array(b["size"]) * s
        print(f"{b['id']} {b['type']:<14} -> nearest GT {g['type']:<14} centre error {min(d):5.1f} m | "
              f"size {size.round(1).tolist()} vs GT {g['size']}")


if __name__ == "__main__":
    main(sys.argv[1])
