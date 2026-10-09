"""Generate a synthetic H&E-like scan for demos and tests.

Pink stroma, scattered purple round nuclei with denser clusters, and a few
dark, irregular "mitotic-like" figures (clumped chromatin, bar or cross shapes).
This is not real tissue; it only exercises the pipeline end to end.

Usage: python scripts/make_sample.py [out.png] [width] [height] [seed]
"""
import math
import random
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


def make_sample(width=2400, height=1600, seed=7):
    rng = random.Random(seed)
    base = np.zeros((height, width, 3), dtype=np.float32)
    base[..., 0] = 236
    base[..., 1] = 196
    base[..., 2] = 214
    noise = np.random.default_rng(seed).normal(0, 9, (height // 8, width // 8, 1))
    noise = np.array(Image.fromarray(noise[..., 0].astype(np.float32)).resize((width, height), Image.BICUBIC))
    base += noise[..., None]
    img = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8))
    draw = ImageDraw.Draw(img)

    # Stroma fibres
    for _ in range(140):
        x, y = rng.uniform(0, width), rng.uniform(0, height)
        a = rng.uniform(0, math.pi)
        length = rng.uniform(80, 260)
        draw.line([(x, y), (x + math.cos(a) * length, y + math.sin(a) * length)],
                  fill=(222, 150, 182), width=rng.randint(2, 5))

    # Dense tumour clusters (hot spots) and sparse background
    clusters = [(rng.uniform(0.15, 0.85) * width, rng.uniform(0.15, 0.85) * height,
                 rng.uniform(140, 300)) for _ in range(5)]
    nuclei = []
    for cx, cy, r in clusters:
        for _ in range(int(r * 1.6)):
            d = abs(rng.gauss(0, r / 2))
            a = rng.uniform(0, 2 * math.pi)
            nuclei.append((cx + math.cos(a) * d, cy + math.sin(a) * d))
    for _ in range(900):
        nuclei.append((rng.uniform(0, width), rng.uniform(0, height)))

    for x, y in nuclei:
        rx, ry = rng.uniform(7, 12), rng.uniform(6, 10)
        shade = rng.randint(0, 40)
        draw.ellipse([x - rx, y - ry, x + rx, y + ry],
                     fill=(120 + shade, 80 + shade, 165 + shade // 2),
                     outline=(95, 60, 140))

    # Mitotic-like figures: very dark, clumped, mostly inside clusters
    for i in range(16):
        cx, cy, r = clusters[i % len(clusters)] if i < 13 else (rng.uniform(0, width), rng.uniform(0, height), 300)
        x = cx + rng.gauss(0, r / 2.5)
        y = cy + rng.gauss(0, r / 2.5)
        kind = rng.choice(["bar", "cross", "clump"])
        col = (45, 20, 75)
        if kind == "bar":
            a = rng.uniform(0, math.pi)
            dx, dy = math.cos(a) * 13, math.sin(a) * 13
            draw.line([(x - dx, y - dy), (x + dx, y + dy)], fill=col, width=7)
        elif kind == "cross":
            draw.line([(x - 11, y), (x + 11, y)], fill=col, width=6)
            draw.line([(x, y - 11), (x, y + 11)], fill=col, width=6)
        else:
            for _ in range(7):
                ox, oy = rng.gauss(0, 5), rng.gauss(0, 5)
                draw.ellipse([x + ox - 4, y + oy - 4, x + ox + 4, y + oy + 4], fill=col)

    return img.filter(ImageFilter.GaussianBlur(0.8))


if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else "samples/sample_scan.png"
    w = int(sys.argv[2]) if len(sys.argv) > 2 else 2400
    h = int(sys.argv[3]) if len(sys.argv) > 3 else 1600
    seed = int(sys.argv[4]) if len(sys.argv) > 4 else 7
    make_sample(w, h, seed).save(out)
    print(out)
