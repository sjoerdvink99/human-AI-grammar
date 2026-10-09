"""Generate a synthetic multi-label 'chest radiograph' dataset for demoing System X.

Findings: nodule, effusion, cardiomegaly, consolidation.
A spurious bright corner marker co-occurs with 'effusion' in most images, so a CNN
can learn a shortcut — which the physician can correct with polygon guidance.

Usage: python scripts/make_sample_data.py [out_dir] [n_images]
"""
import csv
import random
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

LABELS = ["nodule", "effusion", "cardiomegaly", "consolidation"]
S = 160


def make_image(rng: random.Random, finding: dict) -> Image.Image:
    img = Image.new("L", (S, S), 10)
    d = ImageDraw.Draw(img)
    # body
    d.ellipse([12, 8, S - 12, S + 30], fill=95)
    # lungs (dark)
    jitter = lambda: rng.randint(-4, 4)
    left = [28 + jitter(), 22 + jitter(), 74 + jitter(), 132 + jitter()]
    right = [86 + jitter(), 22 + jitter(), 132 + jitter(), 132 + jitter()]
    d.ellipse(left, fill=35)
    d.ellipse(right, fill=35)
    # spine / mediastinum
    d.rectangle([74, 10, 86, S], fill=125)
    # heart
    hr = 18 if not finding["cardiomegaly"] else 29
    cx, cy = 84 + jitter(), 104 + jitter()
    d.ellipse([cx - hr - 6, cy - hr, cx + hr, cy + hr], fill=135)
    # ribs
    for y in range(30, 130, 14):
        d.arc([20, y - 10, 80, y + 18], 200, 340, fill=70, width=2)
        d.arc([80, y - 10, 140, y + 18], 200, 340, fill=70, width=2)
    if finding["nodule"]:
        box = left if rng.random() < 0.5 else right
        x = rng.randint(box[0] + 10, box[2] - 10)
        y = rng.randint(box[1] + 15, box[3] - 30)
        r = rng.randint(4, 7)
        d.ellipse([x - r, y - r, x + r, y + r], fill=170)
    if finding["effusion"]:
        box = left if rng.random() < 0.5 else right
        h = rng.randint(18, 30)
        d.chord([box[0], box[3] - 2 * h, box[2], box[3] + 4], 0, 180, fill=120)
    if finding["consolidation"]:
        box = left if rng.random() < 0.5 else right
        cx2 = (box[0] + box[2]) // 2 + jitter()
        cy2 = rng.randint(box[1] + 25, box[3] - 40)
        for _ in range(25):
            x = cx2 + rng.randint(-16, 16)
            y = cy2 + rng.randint(-16, 16)
            r = rng.randint(2, 5)
            d.ellipse([x - r, y - r, x + r, y + r], fill=rng.randint(85, 115))
    # spurious marker: strongly associated with effusion (e.g. a portable-device tag)
    if (finding["effusion"] and rng.random() < 0.85) or (not finding["effusion"] and rng.random() < 0.08):
        d.rectangle([6, 6, 22, 22], fill=240)
        d.text((10, 8), "P", fill=20)
    img = img.filter(ImageFilter.GaussianBlur(1.2))
    arr = np.asarray(img).astype(np.float32)
    arr += np.random.default_rng(rng.randint(0, 10**9)).normal(0, 6, arr.shape)
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).convert("RGB")


def main():
    out = Path(sys.argv[1] if len(sys.argv) > 1 else "sample_data")
    n = int(sys.argv[2]) if len(sys.argv) > 2 else 600
    rng = random.Random(7)
    (out / "images").mkdir(parents=True, exist_ok=True)
    rows = []
    for i in range(n):
        f = {
            "nodule": rng.random() < 0.3,
            "effusion": rng.random() < 0.3,
            "cardiomegaly": rng.random() < 0.25,
        }
        # consolidation co-occurs with effusion more often
        f["consolidation"] = rng.random() < (0.45 if f["effusion"] else 0.15)
        name = f"cxr_{i:04d}.png"
        make_image(rng, f).save(out / "images" / name)
        rows.append([name] + [int(f[l]) for l in LABELS])
    with open(out / "labels.csv", "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["image"] + LABELS)
        w.writerows(rows)
    print(f"wrote {n} images to {out}")


if __name__ == "__main__":
    main()
