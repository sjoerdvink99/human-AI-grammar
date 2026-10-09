"""Create a sample damaged image and its damage mask in web/sample/.

The clean image is procedural (sky gradient, hills, sun, textured ground); damage is a set of
scratches and blotches painted in near-white, like cracks in an old print.
Usage: python scripts/make_sample.py
"""
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web", "sample")


def clean_image(w=384, h=288, seed=3):
    rng = np.random.default_rng(seed)
    y = np.linspace(0, 1, h)[:, None]
    x = np.linspace(0, 1, w)[None, :]
    sky = np.stack([0.45 + 0.4 * y, 0.6 + 0.3 * y, 0.9 - 0.1 * y], -1) * np.ones((h, w, 1))
    img = sky.copy()
    # sun
    d = np.sqrt((x - 0.75) ** 2 + ((y - 0.25) * h / w) ** 2)
    img[d < 0.07] = [1.0, 0.85, 0.45]
    # hills
    for k, (amp, base, col) in enumerate([(0.08, 0.55, (0.35, 0.5, 0.35)), (0.06, 0.68, (0.25, 0.42, 0.22))]):
        ridge = base + amp * np.sin(x * (6 + 3 * k) + k)
        img[y > ridge] = col
    # textured ground with stripes (field rows)
    ground = y > 0.8
    tex = 0.06 * rng.standard_normal((h, w)) + 0.05 * np.sin(x * 120 + y * 40)
    field = np.stack([0.55 + tex, 0.45 + tex, 0.25 + tex * 0.5], -1)
    img = np.where(ground[..., None], field, img)
    # a tree
    im = Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8))
    dr = ImageDraw.Draw(im)
    dr.rectangle([88, 150, 98, 215], fill=(80, 55, 35))
    dr.ellipse([55, 95, 132, 168], fill=(40, 90, 40))
    return im.filter(ImageFilter.GaussianBlur(0.6))


def damage(im, seed=7):
    w, h = im.size
    rng = np.random.default_rng(seed)
    mask = Image.new("L", (w, h), 0)
    md = ImageDraw.Draw(mask)
    for _ in range(9):  # scratches
        pts = [(rng.uniform(0, w), rng.uniform(0, h))]
        for _ in range(4):
            px, py = pts[-1]
            pts.append((px + rng.uniform(-60, 60), py + rng.uniform(-40, 40)))
        md.line(pts, fill=255, width=int(rng.integers(2, 6)), joint="curve")
    for _ in range(4):  # blotches
        cx, cy, r = rng.uniform(30, w - 30), rng.uniform(30, h - 30), rng.uniform(6, 16)
        md.ellipse([cx - r, cy - r * 0.8, cx + r, cy + r * 0.8], fill=255)
    arr = np.asarray(im).copy()
    m = np.asarray(mask) > 127
    arr[m] = [240, 236, 225]
    return Image.fromarray(arr), mask


def main():
    os.makedirs(OUT, exist_ok=True)
    clean = clean_image()
    damaged, mask = damage(clean)
    clean.save(os.path.join(OUT, "original.png"))
    damaged.save(os.path.join(OUT, "damaged.png"))
    mask.save(os.path.join(OUT, "mask.png"))
    print("wrote", OUT, file=sys.stderr)


if __name__ == "__main__":
    main()
