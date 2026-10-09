"""Download a sample image collection (COCO 2017 val/train images) into data/images.

Image ids come from the Hugging Face datasets-server `first-rows` listing of
detection-datasets/coco; the files are fetched from images.cocodataset.org.
Usage: python scripts/fetch_sample.py [max_images]
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(os.environ.get("DATA_DIR", ROOT / "data")) / "images"
LISTING = "https://datasets-server.huggingface.co/first-rows?dataset=detection-datasets/coco&config=default&split={split}"
IMAGE_URL = "http://images.cocodataset.org/{folder}/{id:012d}.jpg"


def fetch(max_images: int = 200, progress=None) -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    ids: list[tuple[str, int]] = []
    for split, folder in (("val", "val2017"), ("train", "train2017")):
        try:
            rows = requests.get(LISTING.format(split=split), timeout=60).json().get("rows", [])
        except Exception:
            rows = []
        ids += [(folder, r["row"]["image_id"]) for r in rows]
    ids = ids[:max_images]
    done = 0
    for i, (folder, image_id) in enumerate(ids):
        dest = OUT / f"coco_{image_id:012d}.jpg"
        if not dest.exists():
            try:
                r = requests.get(IMAGE_URL.format(folder=folder, id=image_id), timeout=60)
                if r.ok and r.headers.get("content-type", "").startswith("image"):
                    dest.write_bytes(r.content)
            except Exception:
                pass
        if dest.exists():
            done += 1
        if progress:
            progress(i + 1, len(ids))
    return done


if __name__ == "__main__":
    n = fetch(int(sys.argv[1]) if len(sys.argv) > 1 else 200, lambda a, b: print(f"\r{a}/{b}", end=""))
    print(f"\n{n} images in {OUT}")
