"""Process 1, [tool_1 extract]: drone_video_1 -> video_frames_1*."""
from __future__ import annotations

from pathlib import Path

import cv2


def extract_frames(video_path: Path, out_dir: Path, n_frames: int = 24, max_width: int = 960) -> list[dict]:
    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        raise ValueError("could not open video")
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    if total <= 0:  # some containers do not report a count: read everything once
        total = 0
        while cap.read()[0]:
            total += 1
        cap.release()
        cap = cv2.VideoCapture(str(video_path))
    if total < 2:
        raise ValueError("video has fewer than two frames")
    n = min(n_frames, total)
    wanted = sorted({round(i * (total - 1) / max(1, n - 1)) for i in range(n)})
    out_dir.mkdir(parents=True, exist_ok=True)
    frames = []
    idx, k = 0, 0
    while k < len(wanted):
        ok, img = cap.read()
        if not ok:
            break
        if idx == wanted[k]:
            h, w = img.shape[:2]
            if w > max_width:
                img = cv2.resize(img, (max_width, round(h * max_width / w)), interpolation=cv2.INTER_AREA)
            h, w = img.shape[:2]
            name = f"frame_{len(frames):03d}.jpg"
            cv2.imwrite(str(out_dir / name), img, [cv2.IMWRITE_JPEG_QUALITY, 92])
            frames.append({"index": len(frames), "source_frame": idx, "time": round(idx / fps, 3),
                           "file": f"frames/{name}", "width": w, "height": h})
            k += 1
        idx += 1
    cap.release()
    if len(frames) < 2:
        raise ValueError("could not decode enough frames")
    return frames
