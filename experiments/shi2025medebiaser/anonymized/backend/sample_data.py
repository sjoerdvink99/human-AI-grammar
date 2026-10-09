"""Generate a small sample dataset (r1 images + r2 metadata CSV) so the app runs without uploads.

Each 128x128 image has a main shape near the centre (the label) and a distractor shape of a
different class in a corner, sometimes larger than the main shape, so the model can be misled
and region annotations matter.
"""
from __future__ import annotations

import csv
import io
import random

from PIL import Image, ImageDraw, ImageFilter

SHAPES = ["circle", "square", "triangle"]
COLORS = {"red": (215, 50, 50), "blue": (45, 90, 210), "green": (40, 160, 70), "orange": (235, 140, 30)}
BACKGROUNDS = {"light": (238, 238, 232), "grey": (170, 170, 170), "sand": (222, 205, 160)}


def _draw(d: ImageDraw.ImageDraw, shape: str, cx: float, cy: float, r: float, fill) -> None:
    if shape == "circle":
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=fill)
    elif shape == "square":
        d.rectangle([cx - r * 0.85, cy - r * 0.85, cx + r * 0.85, cy + r * 0.85], fill=fill)
    else:
        d.polygon([(cx, cy - r), (cx - r, cy + r * 0.8), (cx + r, cy + r * 0.8)], fill=fill)


def generate(n_per_class: int = 16, seed: int = 7) -> tuple[list[tuple[str, bytes]], bytes]:
    rng = random.Random(seed)
    images: list[tuple[str, bytes]] = []
    rows = []
    i = 0
    for shape in SHAPES:
        for _ in range(n_per_class):
            i += 1
            color = rng.choice(list(COLORS))
            bg = rng.choice(list(BACKGROUNDS))
            im = Image.new("RGB", (128, 128), BACKGROUNDS[bg])
            d = ImageDraw.Draw(im)
            size = rng.uniform(14, 22)
            distractor = rng.choice([s for s in SHAPES if s != shape])
            corner = rng.choice([(28, 28), (100, 28), (28, 100), (100, 100)])
            dsize = min(26.0, size * rng.uniform(0.9, 1.4))
            dcolor = rng.choice(list(COLORS))
            _draw(d, distractor, corner[0], corner[1], dsize, COLORS[dcolor])
            _draw(d, shape, 64 + rng.uniform(-8, 8), 64 + rng.uniform(-8, 8), size, COLORS[color])
            noise = Image.effect_noise((128, 128), 18).convert("RGB")
            im = Image.blend(im, noise, 0.12).filter(ImageFilter.GaussianBlur(0.6))
            name = f"img_{i:03d}.png"
            buf = io.BytesIO()
            im.save(buf, format="PNG")
            images.append((name, buf.getvalue()))
            rows.append({"filename": name, "shape": shape, "color": color, "background": bg,
                         "distractor": distractor, "size_px": round(size * 2)})
    out = io.StringIO()
    w = csv.DictWriter(out, fieldnames=list(rows[0]))
    w.writeheader()
    w.writerows(rows)
    return images, out.getvalue().encode()
