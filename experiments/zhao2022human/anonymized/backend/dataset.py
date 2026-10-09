"""Synthetic image dataset (r1 images + r2 true labels).

Shapes with varied colour, texture, background, occluders and contrast, so that a
classifier makes some mistakes and visual concepts (stripes, occluder bars, grid
backgrounds, ...) can be found in the patches.
"""
from __future__ import annotations

import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

CLASSES = ["circle", "square", "triangle"]
COLORS = {"red": (210, 50, 50), "blue": (50, 80, 210), "green": (40, 160, 70), "yellow": (230, 200, 40)}
SIZE = 128


def _texture(img: Image.Image, mask: Image.Image, kind: str, rng: random.Random):
    if kind == "solid":
        return
    from PIL import ImageChops
    pattern = Image.new("L", img.size, 0)
    pd = ImageDraw.Draw(pattern)
    if kind == "stripes":
        for x in range(-SIZE, SIZE * 2, 12):
            pd.line([(x, 0), (x + SIZE, SIZE)], fill=255, width=4)
    else:  # dots
        for y in range(4, SIZE, 12):
            for x in range(4, SIZE, 12):
                pd.ellipse([x, y, x + 5, y + 5], fill=255)
    img.paste(Image.new("RGB", img.size, (255, 255, 255)), (0, 0), ImageChops.multiply(mask, pattern))


def _background(kind: str, rng: random.Random) -> Image.Image:
    base = (235, 235, 230)
    img = Image.new("RGB", (SIZE, SIZE), base)
    d = ImageDraw.Draw(img)
    if kind == "grid":
        for v in range(0, SIZE, 16):
            d.line([(v, 0), (v, SIZE)], fill=(180, 180, 190), width=1)
            d.line([(0, v), (SIZE, v)], fill=(180, 180, 190), width=1)
    elif kind == "noise":
        for _ in range(900):
            x, y = rng.randrange(SIZE), rng.randrange(SIZE)
            c = rng.randrange(120, 230)
            d.point((x, y), fill=(c, c - 10, c - 30))
        img = img.filter(ImageFilter.GaussianBlur(0.6))
    return img


def make_image(cls: str, rng: random.Random) -> tuple[Image.Image, dict]:
    color_name = rng.choice(list(COLORS))
    texture = rng.choice(["solid", "solid", "stripes", "dots"])
    background = rng.choice(["plain", "grid", "noise"])
    # spurious correlation: triangles more often on grids
    if cls == "triangle" and rng.random() < 0.5:
        background = "grid"
    occluded = rng.random() < 0.3
    low_contrast = rng.random() < 0.2
    img = _background(background, rng)
    mask = Image.new("L", (SIZE, SIZE), 0)
    md = ImageDraw.Draw(mask)
    s = rng.randint(70, 100)
    cx, cy = rng.randint(s // 2 + 4, SIZE - s // 2 - 4), rng.randint(s // 2 + 4, SIZE - s // 2 - 4)
    box = [cx - s // 2, cy - s // 2, cx + s // 2, cy + s // 2]
    if cls == "circle":
        md.ellipse(box, fill=255)
    elif cls == "square":
        radius = rng.choice([0, 0, 6, 28])  # heavily rounded squares look circle-like
        md.rounded_rectangle(box, radius=radius, fill=255)
    else:
        md.polygon([(cx, box[1]), (box[2], box[3]), (box[0], box[3])], fill=255)
    col = COLORS[color_name]
    if low_contrast:
        col = tuple(int(c * 0.25 + 225 * 0.75) for c in col)
    img.paste(Image.new("RGB", img.size, col), (0, 0), mask)
    _texture(img, mask, texture, rng)
    if occluded:
        d = ImageDraw.Draw(img)
        if rng.random() < 0.5:
            x = rng.randint(cx - s // 3, cx + s // 6)
            d.rectangle([x, 0, x + rng.randint(18, 30), SIZE], fill=(110, 110, 110))
        else:
            y = rng.randint(cy - s // 3, cy + s // 6)
            d.rectangle([0, y, SIZE, y + rng.randint(18, 30)], fill=(110, 110, 110))
    meta = {"color": color_name, "texture": texture, "background": background,
            "occluded": occluded, "low_contrast": low_contrast}
    return img, meta


def generate(out_dir: Path, per_class: int = 12, seed: int = 7) -> list[dict]:
    rng = random.Random(seed)
    out_dir.mkdir(parents=True, exist_ok=True)
    plan = [cls for cls in CLASSES for _ in range(per_class)]
    rng.shuffle(plan)
    items = []
    for k, cls in enumerate(plan):
        img, meta = make_image(cls, rng)
        # opaque file names so the classifier cannot read the label from the path
        name = f"img_{k:03d}.png"
        img.save(out_dir / name)
        items.append({"id": name[:-4], "file": name, "true_label": cls, "meta": meta})
    return items
